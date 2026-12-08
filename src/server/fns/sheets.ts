import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { db } from '../db'
import { assets } from '../db/schema/assets'
import { projects, sheets } from '../db/schema/projects'
import { requireProjectAccess } from '../auth/guards'
import { logActivity } from '../services/activity'

const sheetName = z.string().trim().min(1, 'Sheet name is required').max(60)
const accentColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #f97316')
  .nullable()

const RESERVED_SHEET_NAMES = new Set(['all', 'unfiled'])

async function assertNameAvailable(
  projectId: string,
  name: string,
  exceptSheetId?: string,
) {
  if (RESERVED_SHEET_NAMES.has(name.toLowerCase())) {
    throw new Error('RESERVED_SHEET_NAME')
  }

  const rows = await db
    .select({ id: sheets.id, name: sheets.name })
    .from(sheets)
    .where(eq(sheets.projectId, projectId))

  const collision = rows.find(
    (row) =>
      row.id !== exceptSheetId && row.name.toLowerCase() === name.toLowerCase(),
  )

  if (collision) {
    throw new Error('SHEET_NAME_TAKEN')
  }
}

export const createSheet = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      name: sheetName,
      accentColor: accentColor.optional(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )
    await assertNameAvailable(data.projectId, data.name)

    const lastSheet = (
      await db
        .select({ sortOrder: sheets.sortOrder })
        .from(sheets)
        .where(
          and(eq(sheets.projectId, data.projectId), eq(sheets.isSystem, false)),
        )
        .orderBy(desc(sheets.sortOrder))
        .limit(1)
    ).at(0)

    const [created] = await db
      .insert(sheets)
      .values({
        projectId: data.projectId,
        name: data.name,
        accentColor: data.accentColor ?? null,
        sortOrder: (lastSheet?.sortOrder ?? 0) + 1000,
        createdBy: access.user.id,
      })
      .returning()

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'sheet.created',
      targetType: 'sheet',
      targetId: created.id,
      metadata: { name: created.name },
    })

    return { id: created.id, name: created.name }
  })

export const updateSheet = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      sheetId: z.string().uuid(),
      name: sheetName.optional(),
      accentColor: accentColor.optional(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    const sheet = (
      await db
        .select()
        .from(sheets)
        .where(
          and(
            eq(sheets.id, data.sheetId),
            eq(sheets.projectId, data.projectId),
          ),
        )
        .limit(1)
    ).at(0)

    if (!sheet || sheet.isSystem) throw new Error('SHEET_NOT_FOUND')

    if (data.name !== undefined && data.name !== sheet.name) {
      await assertNameAvailable(data.projectId, data.name, data.sheetId)
    }

    await db
      .update(sheets)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.accentColor !== undefined
          ? { accentColor: data.accentColor }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(sheets.id, data.sheetId))

    await db
      .update(projects)
      .set({ updatedAt: new Date() })
      .where(eq(projects.id, data.projectId))

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'sheet.updated',
      targetType: 'sheet',
      targetId: data.sheetId,
      metadata: { name: data.name, accentColor: data.accentColor },
    })

    return { ok: true }
  })

export const reorderSheets = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      orderedIds: z.array(z.string().uuid()).min(1),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    const existing = await db
      .select({ id: sheets.id })
      .from(sheets)
      .where(
        and(
          eq(sheets.projectId, data.projectId),
          eq(sheets.isSystem, false),
          inArray(sheets.id, data.orderedIds),
        ),
      )

    if (existing.length !== data.orderedIds.length) {
      throw new Error('SHEET_ORDER_INVALID')
    }

    await db.transaction(async (tx) => {
      await Promise.all(
        data.orderedIds.map((sheetId, index) =>
          tx
            .update(sheets)
            .set({ sortOrder: index * 1000, updatedAt: new Date() })
            .where(eq(sheets.id, sheetId)),
        ),
      )
      await tx
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, data.projectId))
    })

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'sheet.reordered',
      targetType: 'project',
      targetId: data.projectId,
      metadata: { orderedIds: data.orderedIds },
    })

    return { ok: true }
  })

export const deleteSheet = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      sheetId: z.string().uuid(),
      confirmName: z.string().min(1),
      assetAction: z.enum(['move', 'delete']),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    const sheet = (
      await db
        .select()
        .from(sheets)
        .where(
          and(
            eq(sheets.id, data.sheetId),
            eq(sheets.projectId, data.projectId),
          ),
        )
        .limit(1)
    ).at(0)

    if (!sheet || sheet.isSystem) throw new Error('SHEET_NOT_FOUND')
    if (data.confirmName !== sheet.name)
      throw new Error('CONFIRMATION_MISMATCH')

    const unfiled = (
      await db
        .select({ id: sheets.id })
        .from(sheets)
        .where(
          and(eq(sheets.projectId, data.projectId), eq(sheets.isSystem, true)),
        )
        .limit(1)
    ).at(0)

    if (!unfiled) throw new Error('SYSTEM_SHEET_MISSING')

    await db.transaction(async (tx) => {
      if (data.assetAction === 'delete') {
        await tx
          .update(assets)
          .set({
            deletedAt: new Date(),
            deletedBy: access.user.id,
            sheetId: unfiled.id,
            updatedAt: new Date(),
          })
          .where(
            and(eq(assets.sheetId, data.sheetId), isNull(assets.deletedAt)),
          )
      } else {
        await tx
          .update(assets)
          .set({ sheetId: unfiled.id, updatedAt: new Date() })
          .where(eq(assets.sheetId, data.sheetId))
      }

      await tx.delete(sheets).where(eq(sheets.id, data.sheetId))
      await tx
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, data.projectId))
    })

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'sheet.deleted',
      targetType: 'sheet',
      targetId: data.sheetId,
      metadata: { name: sheet.name, assetAction: data.assetAction },
    })

    return { ok: true }
  })
