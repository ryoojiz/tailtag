import { createServerFn } from '@tanstack/react-start'
import { and, count, eq, inArray, isNull, ne } from 'drizzle-orm'
import { z } from 'zod'
import { assetSearchSchema } from '#/lib/search'
import type { SharedGalleryResult, ShareLinkSummary } from '#/lib/types'
import { db } from '../db'
import { assets } from '../db/schema/assets'
import { annotations, favorites, shareLinks } from '../db/schema/collaboration'
import { sheets } from '../db/schema/projects'
import { requireProjectAccess } from '../auth/guards'
import { env } from '../env'
import { logActivity } from '../services/activity'
import {
  generateShareToken,
  hashPasscode,
  loadGalleryAssets,
  resolveShare,
} from '../services/share'

const accessModeSchema = z.enum(['login_required', 'guest', 'pin'])

const createSchema = z
  .object({
    projectId: z.string().uuid(),
    label: z.string().trim().min(1).max(120),
    allowedSheetIds: z.array(z.string().uuid()).max(100).optional(),
    accessMode: accessModeSchema.default('guest'),
    passcode: z
      .string()
      .trim()
      .min(8, 'Passcode must be at least 8 characters')
      .max(128, 'Passcode must be 128 characters or fewer')
      .optional(),
    allowDownload: z.boolean().default(true),
    allowFavorites: z.boolean().default(true),
    allowAnnotations: z.boolean().default(false),
    expiresInDays: z.number().int().min(0).max(365).optional(),
  })
  .refine((value) => value.accessMode !== 'pin' || Boolean(value.passcode), {
    message: 'A passcode is required for passcode-protected links',
    path: ['passcode'],
  })

export const listShareLinks = createServerFn({ method: 'GET' })
  .validator(z.object({ projectId: z.string().uuid() }))
  .handler(async ({ data }): Promise<Array<ShareLinkSummary>> => {
    await requireProjectAccess(data.projectId, 'canManageLinks')

    const [rows, sheetRows] = await Promise.all([
      db
        .select({
          id: shareLinks.id,
          label: shareLinks.label,
          tokenPrefix: shareLinks.tokenPrefix,
          accessMode: shareLinks.accessMode,
          allowDownload: shareLinks.allowDownload,
          allowFavorites: shareLinks.allowFavorites,
          allowAnnotations: shareLinks.allowAnnotations,
          pinHash: shareLinks.pinHash,
          allowedSheetIds: shareLinks.allowedSheetIds,
          expiresAt: shareLinks.expiresAt,
          revokedAt: shareLinks.revokedAt,
          createdAt: shareLinks.createdAt,
        })
        .from(shareLinks)
        .where(eq(shareLinks.projectId, data.projectId))
        .orderBy(shareLinks.createdAt),
      db
        .select({ id: sheets.id, name: sheets.name })
        .from(sheets)
        .where(eq(sheets.projectId, data.projectId)),
    ])

    const counts = await db
      .select({
        sheetId: assets.sheetId,
        total: count(),
      })
      .from(assets)
      .where(
        and(
          eq(assets.projectId, data.projectId),
          isNull(assets.deletedAt),
          ne(assets.cullStatus, 'delete'),
        ),
      )
      .groupBy(assets.sheetId)

    const bySheet = new Map(counts.map((row) => [row.sheetId, row.total]))
    const total = counts.reduce((sum, row) => sum + row.total, 0)

    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      tokenPrefix: row.tokenPrefix,
      accessMode: row.accessMode,
      allowDownload: row.allowDownload,
      allowFavorites: row.allowFavorites,
      allowAnnotations: row.allowAnnotations,
      hasPin: Boolean(row.pinHash),
      allowedSheetIds: row.allowedSheetIds?.length ? row.allowedSheetIds : null,
      sheetNames: row.allowedSheetIds?.length
        ? row.allowedSheetIds
            .map((id) => sheetRows.find((sheet) => sheet.id === id)?.name)
            .filter((name): name is string => Boolean(name))
        : [],
      expiresAt: row.expiresAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      assetCount: row.allowedSheetIds?.length
        ? row.allowedSheetIds.reduce(
            (sum, sheetId) => sum + (bySheet.get(sheetId) ?? 0),
            0,
          )
        : total,
    }))
  })

export const createShareLink = createServerFn({ method: 'POST' })
  .validator(createSchema)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canManageLinks')
    const { token, tokenHash, tokenPrefix } = generateShareToken()

    const allowedSheetIds = Array.from(new Set(data.allowedSheetIds ?? []))
    if (allowedSheetIds.length > 0) {
      const validSheets = await db
        .select({ id: sheets.id })
        .from(sheets)
        .where(
          and(
            eq(sheets.projectId, data.projectId),
            inArray(sheets.id, allowedSheetIds),
          ),
        )
      if (validSheets.length !== allowedSheetIds.length) {
        throw new Error('SHEET_NOT_FOUND')
      }
    }

    const expiresAt =
      data.expiresInDays && data.expiresInDays > 0
        ? new Date(Date.now() + data.expiresInDays * 24 * 60 * 60 * 1000)
        : null

    const created = (
      await db
        .insert(shareLinks)
        .values({
          projectId: data.projectId,
          allowedSheetIds: allowedSheetIds.length ? allowedSheetIds : null,
          label: data.label,
          tokenHash,
          tokenPrefix,
          accessMode: data.accessMode,
          pinHash:
            data.accessMode === 'pin' && data.passcode
              ? hashPasscode(data.passcode)
              : null,
          allowDownload: data.allowDownload,
          allowFavorites: data.allowFavorites,
          allowAnnotations: data.allowAnnotations,
          expiresAt,
          createdBy: access.user.id,
        })
        .returning({ id: shareLinks.id })
    ).at(0)

    if (!created) throw new Error('SHARE_LINK_NOT_CREATED')

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'share.created',
      targetType: 'share_link',
      targetId: created.id,
      metadata: {
        label: data.label,
        allowedSheetIds: allowedSheetIds.length ? allowedSheetIds : null,
        accessMode: data.accessMode,
        allowDownload: data.allowDownload,
        allowFavorites: data.allowFavorites,
        allowAnnotations: data.allowAnnotations,
      },
    })

    return {
      id: created.id,
      url: `${env.APP_URL}/share/${token}`,
    }
  })

export const updateShareLinkScope = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      linkId: z.string().uuid(),
      allowedSheetIds: z.array(z.string().uuid()).max(100).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canManageLinks')
    const allowedSheetIds = Array.from(new Set(data.allowedSheetIds ?? []))
    if (allowedSheetIds.length > 0) {
      const validSheets = await db
        .select({ id: sheets.id })
        .from(sheets)
        .where(
          and(
            eq(sheets.projectId, data.projectId),
            inArray(sheets.id, allowedSheetIds),
          ),
        )
      if (validSheets.length !== allowedSheetIds.length) {
        throw new Error('SHEET_NOT_FOUND')
      }
    }

    const updated = (
      await db
        .update(shareLinks)
        .set({
          allowedSheetIds: allowedSheetIds.length ? allowedSheetIds : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(shareLinks.id, data.linkId),
            eq(shareLinks.projectId, data.projectId),
          ),
        )
        .returning({ id: shareLinks.id })
    ).at(0)
    if (!updated) throw new Error('SHARE_LINK_NOT_FOUND')

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'share.scope_updated',
      targetType: 'share_link',
      targetId: data.linkId,
      metadata: {
        allowedSheetIds: allowedSheetIds.length ? allowedSheetIds : null,
      },
    })
    return { ok: true }
  })

export const rotateShareLink = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      linkId: z.string().uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canManageLinks')
    const { token, tokenHash, tokenPrefix } = generateShareToken()

    const updated = (
      await db
        .update(shareLinks)
        .set({ tokenHash, tokenPrefix, revokedAt: null, updatedAt: new Date() })
        .where(
          and(
            eq(shareLinks.id, data.linkId),
            eq(shareLinks.projectId, data.projectId),
          ),
        )
        .returning({ id: shareLinks.id })
    ).at(0)

    if (!updated) throw new Error('SHARE_LINK_NOT_FOUND')

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'share.rotated',
      targetType: 'share_link',
      targetId: data.linkId,
    })

    return { url: `${env.APP_URL}/share/${token}` }
  })

export const revokeShareLink = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      linkId: z.string().uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canManageLinks')

    await db
      .update(shareLinks)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(shareLinks.id, data.linkId),
          eq(shareLinks.projectId, data.projectId),
        ),
      )

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'share.revoked',
      targetType: 'share_link',
      targetId: data.linkId,
    })

    return { ok: true }
  })

export const getSharedGallery = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      token: z.string().min(10),
      passcode: z.string().optional(),
      guestToken: z.string().min(16).max(128),
      search: assetSearchSchema,
    }),
  )
  .handler(async ({ data }): Promise<SharedGalleryResult> => {
    const resolution = await resolveShare(data.token, data.passcode)

    if (resolution.status !== 'ok') {
      return { status: resolution.status }
    }

    const { share } = resolution
    if (
      data.search.sheet !== 'all' &&
      !share.sheets.some((sheet) => sheet.id === data.search.sheet)
    ) {
      return { status: 'scope_denied' }
    }
    if (data.search.favorites && !share.link.allowFavorites) {
      return { status: 'permission_denied' }
    }
    if (data.search.annotations && !share.link.allowAnnotations) {
      return { status: 'permission_denied' }
    }
    const gallery = await loadGalleryAssets(share, data.search, data.guestToken)

    return {
      status: 'ok',
      label: share.link.label,
      projectName: share.project.name,
      projectBannerUrl: share.project.bannerUrl,
      allowDownload: share.link.allowDownload,
      allowFavorites: share.link.allowFavorites,
      allowAnnotations: share.link.allowAnnotations,
      allTabVisible:
        !share.link.allowedSheetIds?.length || gallery.sheets.length !== 1,
      sheets: gallery.sheets,
      allCount: gallery.allCount,
      members: gallery.members,
      cameras: gallery.cameras,
      assets: gallery.assets,
    }
  })

export const addSharedAnnotation = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      token: z.string().min(10),
      passcode: z.string().optional(),
      guestToken: z.string().min(16).max(128),
      assetId: z.string().uuid(),
      xPct: z.number().min(0).max(100),
      yPct: z.number().min(0).max(100),
    }),
  )
  .handler(async ({ data }) => {
    const resolution = await resolveShare(data.token, data.passcode)
    if (resolution.status !== 'ok') {
      throw new Error(`SHARE_${resolution.status.toUpperCase()}`)
    }
    const { share } = resolution
    if (!share.link.allowAnnotations) {
      throw new Error('ANNOTATIONS_DISABLED')
    }

    const asset = (
      await db
        .select({ id: assets.id })
        .from(assets)
        .where(
          and(
            eq(assets.id, data.assetId),
            eq(assets.projectId, share.project.id),
            inArray(
              assets.sheetId,
              share.sheets.map((sheet) => sheet.id),
            ),
            isNull(assets.deletedAt),
            ne(assets.cullStatus, 'delete'),
          ),
        )
        .limit(1)
    ).at(0)
    if (!asset) throw new Error('ASSET_NOT_SHARED')

    const annotation = (
      await db
        .insert(annotations)
        .values({
          assetId: asset.id,
          shareLinkId: share.link.id,
          xPct: data.xPct,
          yPct: data.yPct,
          guestToken: data.guestToken,
        })
        .returning({
          id: annotations.id,
          xPct: annotations.xPct,
          yPct: annotations.yPct,
        })
    ).at(0)
    if (!annotation) throw new Error('ANNOTATION_NOT_CREATED')

    return { assetId: asset.id, annotation }
  })

export const setSharedFavorite = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      token: z.string().min(10),
      passcode: z.string().optional(),
      guestToken: z.string().min(16).max(128),
      assetId: z.string().uuid(),
      favorite: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const resolution = await resolveShare(data.token, data.passcode)
    if (resolution.status !== 'ok') {
      throw new Error(`SHARE_${resolution.status.toUpperCase()}`)
    }
    const { share } = resolution
    if (!share.link.allowFavorites) throw new Error('FAVORITES_DISABLED')

    const asset = (
      await db
        .select({ id: assets.id })
        .from(assets)
        .where(
          and(
            eq(assets.id, data.assetId),
            eq(assets.projectId, share.project.id),
            inArray(
              assets.sheetId,
              share.sheets.map((sheet) => sheet.id),
            ),
            isNull(assets.deletedAt),
            ne(assets.cullStatus, 'delete'),
          ),
        )
        .limit(1)
    ).at(0)
    if (!asset) throw new Error('ASSET_NOT_SHARED')

    if (data.favorite) {
      await db
        .insert(favorites)
        .values({ assetId: asset.id, guestToken: data.guestToken })
        .onConflictDoNothing()
    } else {
      await db
        .delete(favorites)
        .where(
          and(
            eq(favorites.assetId, asset.id),
            eq(favorites.guestToken, data.guestToken),
          ),
        )
    }

    return { assetId: asset.id, favorite: data.favorite }
  })
