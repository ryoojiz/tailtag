import { and, eq, sql } from 'drizzle-orm'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { capabilitiesFromMember, fullCapabilities } from '#/lib/permissions'
import type { ProjectRole } from '#/lib/permissions'
import type { ProjectMember } from '#/lib/types'
import { db } from '../db'
import { projectMembers } from '../db/schema'
import { user } from '../db/schema/auth'
import { requireProjectAccess } from '../auth/guards'
import { logActivity } from '../services/activity'

const roleSchema = z.enum(['admin', 'photographer', 'viewer'])
const capabilitySchema = z.object({
  canUpload: z.boolean(),
  canDeleteAny: z.boolean(),
  canTag: z.boolean(),
  canDownloadRaw: z.boolean(),
  canDownloadRaster: z.boolean(),
  canManageLinks: z.boolean(),
  canManageProject: z.boolean(),
})

function capabilitiesForRole(
  role: ProjectRole,
  capabilities: z.infer<typeof capabilitySchema>,
) {
  if (role === 'admin' || role === 'owner') return fullCapabilities()
  return capabilities
}

export const listProjectMembers = createServerFn({ method: 'GET' })
  .validator(z.object({ projectId: z.string().uuid() }))
  .handler(async ({ data }): Promise<Array<ProjectMember>> => {
    const access = await requireProjectAccess(data.projectId)

    const rows = await db
      .select({
        userId: projectMembers.userId,
        role: projectMembers.role,
        canUpload: projectMembers.canUpload,
        canDeleteAny: projectMembers.canDeleteAny,
        canTag: projectMembers.canTag,
        canDownloadRaw: projectMembers.canDownloadRaw,
        canDownloadRaster: projectMembers.canDownloadRaster,
        canManageLinks: projectMembers.canManageLinks,
        canManageProject: projectMembers.canManageProject,
        createdAt: projectMembers.createdAt,
        name: user.name,
        email: user.email,
        image: user.image,
      })
      .from(projectMembers)
      .innerJoin(user, eq(user.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, data.projectId))
      .orderBy(projectMembers.createdAt)

    return rows.map((row) => ({
      userId: row.userId,
      name: row.name,
      email: row.email,
      image: row.image,
      role: row.role,
      capabilities:
        row.role === 'owner'
          ? fullCapabilities()
          : capabilitiesFromMember({
              role: row.role,
              canUpload: row.canUpload,
              canDeleteAny: row.canDeleteAny,
              canTag: row.canTag,
              canDownloadRaw: row.canDownloadRaw,
              canDownloadRaster: row.canDownloadRaster,
              canManageLinks: row.canManageLinks,
              canManageProject: row.canManageProject,
            }),
      isOwner: row.userId === access.project.ownerId,
      createdAt: row.createdAt.toISOString(),
    }))
  })

export const addProjectMember = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      email: z.string().trim().email(),
      role: roleSchema,
      capabilities: capabilitySchema,
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    const targetUser = (
      await db
        .select({ id: user.id, name: user.name, email: user.email })
        .from(user)
        .where(sql`lower(${user.email}) = lower(${data.email})`)
        .limit(1)
    ).at(0)

    if (!targetUser) throw new Error('USER_NOT_FOUND')
    if (targetUser.id === access.project.ownerId)
      throw new Error('ALREADY_OWNER')

    const capabilities = capabilitiesForRole(data.role, data.capabilities)

    await db
      .insert(projectMembers)
      .values({
        projectId: data.projectId,
        userId: targetUser.id,
        role: data.role,
        ...capabilities,
        invitedBy: access.user.id,
      })
      .onConflictDoUpdate({
        target: [projectMembers.projectId, projectMembers.userId],
        set: {
          role: data.role,
          ...capabilities,
          invitedBy: access.user.id,
        },
      })

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'member.added',
      targetType: 'user',
      targetId: targetUser.id,
      metadata: { email: targetUser.email, role: data.role },
    })

    return { ok: true, userId: targetUser.id }
  })

export const updateProjectMember = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      userId: z.string().min(1),
      role: roleSchema,
      capabilities: capabilitySchema,
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    if (data.userId === access.project.ownerId)
      throw new Error('CANNOT_EDIT_OWNER')

    const existing = (
      await db
        .select({ userId: projectMembers.userId })
        .from(projectMembers)
        .where(
          and(
            eq(projectMembers.projectId, data.projectId),
            eq(projectMembers.userId, data.userId),
          ),
        )
        .limit(1)
    ).at(0)

    if (!existing) throw new Error('MEMBER_NOT_FOUND')

    const capabilities = capabilitiesForRole(data.role, data.capabilities)

    await db
      .update(projectMembers)
      .set({ role: data.role, ...capabilities })
      .where(
        and(
          eq(projectMembers.projectId, data.projectId),
          eq(projectMembers.userId, data.userId),
        ),
      )

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'member.updated',
      targetType: 'user',
      targetId: data.userId,
      metadata: { role: data.role, capabilities },
    })

    return { ok: true }
  })

export const removeProjectMember = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      userId: z.string().min(1),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    if (data.userId === access.project.ownerId)
      throw new Error('CANNOT_REMOVE_OWNER')

    await db
      .delete(projectMembers)
      .where(
        and(
          eq(projectMembers.projectId, data.projectId),
          eq(projectMembers.userId, data.userId),
        ),
      )

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'member.removed',
      targetType: 'user',
      targetId: data.userId,
    })

    return { ok: true }
  })
