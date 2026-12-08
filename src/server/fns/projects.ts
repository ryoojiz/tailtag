import { and, count, desc, eq, inArray, isNull, or } from 'drizzle-orm'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { ProjectDetail, ProjectSummary } from '#/lib/types'
import { db } from '../db'
import type { ProjectSettings } from '../db/schema/projects'
import { projectMembers, projects, sheets } from '../db/schema'
import { assets } from '../db/schema/assets'
import { requireProjectAccess, requireSessionUser } from '../auth/guards'
import { logActivity } from '../services/activity'
import { storage } from '../storage'

// R2 presignatures expire (7 days max); banners are re-signed on every read.
const BANNER_URL_TTL_SECONDS = 60 * 60 * 6

async function resolveBannerUrl(settings: ProjectSettings) {
  const key =
    typeof settings.bannerKey === 'string' && settings.bannerKey.length > 0
      ? settings.bannerKey
      : null
  return key ? storage.getSignedReadUrl(key, BANNER_URL_TTL_SECONDS) : null
}

const projectName = z
  .string()
  .trim()
  .min(1, 'Project name is required')
  .max(120)

export const listProjects = createServerFn({ method: 'GET' }).handler(
  async (): Promise<Array<ProjectSummary>> => {
    const user = await requireSessionUser()

    const memberships = await db
      .select({
        projectId: projectMembers.projectId,
        role: projectMembers.role,
      })
      .from(projectMembers)
      .where(eq(projectMembers.userId, user.id))

    const memberRoleByProject = new Map(
      memberships.map(
        (membership) => [membership.projectId, membership.role] as const,
      ),
    )
    const memberProjectIds = memberships.map(
      (membership) => membership.projectId,
    )

    const rows = await db
      .select()
      .from(projects)
      .where(
        memberProjectIds.length > 0
          ? or(
              eq(projects.ownerId, user.id),
              inArray(projects.id, memberProjectIds),
            )
          : eq(projects.ownerId, user.id),
      )
      .orderBy(desc(projects.updatedAt))

    if (rows.length === 0) return []

    const projectIds = rows.map((row) => row.id)

    const [sheetCountRows, assetCountRows] = await Promise.all([
      db
        .select({ projectId: sheets.projectId, value: count() })
        .from(sheets)
        .where(
          and(
            inArray(sheets.projectId, projectIds),
            eq(sheets.isSystem, false),
          ),
        )
        .groupBy(sheets.projectId),
      db
        .select({ projectId: assets.projectId, value: count() })
        .from(assets)
        .where(
          and(inArray(assets.projectId, projectIds), isNull(assets.deletedAt)),
        )
        .groupBy(assets.projectId),
    ])

    const sheetCountByProject = new Map(
      sheetCountRows.map((row) => [row.projectId, Number(row.value)] as const),
    )
    const assetCountByProject = new Map(
      assetCountRows.map((row) => [row.projectId, Number(row.value)] as const),
    )

    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        role:
          row.ownerId === user.id
            ? 'owner'
            : (memberRoleByProject.get(row.id) ?? 'viewer'),
        assetCount: assetCountByProject.get(row.id) ?? 0,
        sheetCount: sheetCountByProject.get(row.id) ?? 0,
        bannerUrl: await resolveBannerUrl(row.settings),
      })),
    )
  },
)

export const createProject = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      name: projectName,
      description: z.string().trim().max(2000).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireSessionUser()

    const project = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(projects)
        .values({
          name: data.name,
          description: data.description || null,
          ownerId: user.id,
        })
        .returning()

      await tx.insert(projectMembers).values({
        projectId: created.id,
        userId: user.id,
        role: 'owner',
        canUpload: true,
        canDeleteAny: true,
        canTag: true,
        canDownloadRaw: true,
        canDownloadRaster: true,
        canManageLinks: true,
        canManageProject: true,
      })

      await tx.insert(sheets).values({
        projectId: created.id,
        name: 'Unfiled',
        sortOrder: -1,
        isSystem: true,
        createdBy: user.id,
      })

      return created
    })

    await logActivity({
      projectId: project.id,
      actorUserId: user.id,
      action: 'project.created',
      targetType: 'project',
      targetId: project.id,
      metadata: { name: project.name },
    })

    return { id: project.id, name: project.name }
  })

export const getProject = createServerFn({ method: 'GET' })
  .validator(z.object({ projectId: z.string().uuid() }))
  .handler(async ({ data }): Promise<ProjectDetail> => {
    const access = await requireProjectAccess(data.projectId)

    const [sheetRows, assetCountRows] = await Promise.all([
      db
        .select()
        .from(sheets)
        .where(
          and(eq(sheets.projectId, data.projectId), eq(sheets.isSystem, false)),
        )
        .orderBy(sheets.sortOrder, sheets.createdAt),
      db
        .select({ sheetId: assets.sheetId, value: count() })
        .from(assets)
        .where(
          and(eq(assets.projectId, data.projectId), isNull(assets.deletedAt)),
        )
        .groupBy(assets.sheetId),
    ])

    const countBySheet = new Map(
      assetCountRows.map((row) => [row.sheetId, Number(row.value)] as const),
    )

    const systemSheet = (
      await db
        .select({ id: sheets.id })
        .from(sheets)
        .where(
          and(eq(sheets.projectId, data.projectId), eq(sheets.isSystem, true)),
        )
        .limit(1)
    ).at(0)

    const allCount = assetCountRows.reduce(
      (total, row) => total + Number(row.value),
      0,
    )

    return {
      project: {
        id: access.project.id,
        name: access.project.name,
        description: access.project.description,
        createdAt: access.project.createdAt.toISOString(),
        updatedAt: access.project.updatedAt.toISOString(),
        bannerUrl: await resolveBannerUrl(access.project.settings),
      },
      role: access.role,
      isOwner: access.isOwner,
      capabilities: access.capabilities,
      sheets: sheetRows.map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        accentColor: sheet.accentColor,
        sortOrder: sheet.sortOrder,
        isSystem: sheet.isSystem,
        count: countBySheet.get(sheet.id) ?? 0,
      })),
      counts: {
        all: allCount,
        unfiled: systemSheet ? (countBySheet.get(systemSheet.id) ?? 0) : 0,
      },
    }
  })

export const updateProject = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      name: projectName.optional(),
      description: z.string().trim().max(2000).nullable().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    await db
      .update(projects)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined
          ? { description: data.description || null }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, data.projectId))

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'project.updated',
      targetType: 'project',
      targetId: data.projectId,
    })

    return { ok: true }
  })

export const deleteProject = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      confirmName: z.string().trim().min(1),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId)

    if (!access.isOwner) {
      throw new Error('FORBIDDEN: only the project owner can delete a project')
    }

    if (data.confirmName !== access.project.name) {
      throw new Error('CONFIRMATION_MISMATCH')
    }

    await db.delete(projects).where(eq(projects.id, data.projectId))
    return { ok: true }
  })
