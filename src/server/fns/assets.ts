import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lte,
} from 'drizzle-orm'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { assetSearchSchema, CULL_STATUSES } from '#/lib/search'
import type { AssetListItem } from '#/lib/types'
import { db } from '../db'
import { assetFiles, assets, uploads } from '../db/schema/assets'
import { annotations, favorites } from '../db/schema/collaboration'
import { cameras, projects, sheets } from '../db/schema/projects'
import { user } from '../db/schema/auth'
import { requireProjectAccess } from '../auth/guards'
import { logActivity } from '../services/activity'
import { enqueueIngest, ensureQueue } from '#/server/queue'
import { getSignedReadProxyUrl, storage } from '../storage'

export const listAssets = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      search: assetSearchSchema,
    }),
  )
  .handler(async ({ data }): Promise<Array<AssetListItem>> => {
    const access = await requireProjectAccess(data.projectId)
    const search = data.search

    const conditions = [
      eq(assets.projectId, data.projectId),
      isNull(assets.deletedAt),
    ]

    if (search.sheet !== 'all') {
      conditions.push(eq(assets.sheetId, search.sheet))
    }

    if (search.from) {
      conditions.push(
        gte(assets.capturedAt, new Date(`${search.from}T00:00:00.000Z`)),
      )
    }

    if (search.to) {
      conditions.push(
        lte(assets.capturedAt, new Date(`${search.to}T23:59:59.999Z`)),
      )
    }

    if (search.rating?.length) {
      conditions.push(inArray(assets.rating, search.rating))
    }

    if (search.status?.length) {
      conditions.push(inArray(assets.cullStatus, search.status))
    }

    if (search.photographer?.length) {
      conditions.push(inArray(assets.photographerUserId, search.photographer))
    }

    if (search.camera?.length) {
      conditions.push(inArray(assets.cameraId, search.camera))
    }

    if (search.bundle === 'raw_raster') {
      conditions.push(eq(assets.hasRaw, true))
      conditions.push(eq(assets.hasRaster, true))
    } else if (search.bundle === 'raster') {
      conditions.push(eq(assets.hasRaster, true))
    } else if (search.bundle === 'raw') {
      conditions.push(eq(assets.hasRaw, true))
    } else if (search.bundle === 'edited') {
      conditions.push(eq(assets.hasEdited, true))
    }

    if (search.annotations) {
      conditions.push(
        exists(
          db
            .select({ id: annotations.id })
            .from(annotations)
            .where(
              and(
                eq(annotations.assetId, assets.id),
                eq(annotations.resolved, false),
              ),
            ),
        ),
      )
    }

    if (search.favorites) {
      conditions.push(
        exists(
          db
            .select({ id: favorites.id })
            .from(favorites)
            .where(
              and(
                eq(favorites.assetId, assets.id),
                eq(favorites.userId, access.user.id),
              ),
            ),
        ),
      )
    }

    const orderBy =
      search.sort === 'name'
        ? asc(assets.displayName)
        : search.sort === 'rating'
          ? desc(assets.rating)
          : asc(assets.capturedAt)

    const rows = await db
      .select({
        id: assets.id,
        sheetId: assets.sheetId,
        sheetName: sheets.name,
        displayName: assets.displayName,
        baseName: assets.baseName,
        capturedAt: assets.capturedAt,
        cameraId: assets.cameraId,
        cameraLabel: cameras.label,
        make: assets.make,
        model: assets.model,
        serialNumber: assets.serialNumber,
        lens: assets.lens,
        iso: assets.iso,
        aperture: assets.aperture,
        shutterSpeed: assets.shutterSpeed,
        focalLength: assets.focalLength,
        width: assets.width,
        height: assets.height,
        rating: assets.rating,
        cullStatus: assets.cullStatus,
        photographerUserId: assets.photographerUserId,
        photographerName: user.name,
        photographerImage: user.image,
        hasRaw: assets.hasRaw,
        hasRaster: assets.hasRaster,
        hasEdited: assets.hasEdited,
        processingState: assets.processingState,
      })
      .from(assets)
      .innerJoin(sheets, eq(sheets.id, assets.sheetId))
      .leftJoin(cameras, eq(cameras.id, assets.cameraId))
      .leftJoin(user, eq(user.id, assets.photographerUserId))
      .where(and(...conditions))
      .orderBy(orderBy, asc(assets.displayName))

    if (rows.length === 0) return []

    const fileRows = await db
      .select({
        assetId: assetFiles.assetId,
        kind: assetFiles.kind,
        s3Key: assetFiles.s3Key,
      })
      .from(assetFiles)
      .where(
        inArray(
          assetFiles.assetId,
          rows.map((row) => row.id),
        ),
      )

    const filesByAsset = new Map<
      string,
      Array<{ kind: (typeof fileRows)[number]['kind']; s3Key: string }>
    >()
    for (const file of fileRows) {
      const list = filesByAsset.get(file.assetId) ?? []
      list.push({ kind: file.kind, s3Key: file.s3Key })
      filesByAsset.set(file.assetId, list)
    }

    return Promise.all(
      rows.map(async (row) => {
        const files = filesByAsset.get(row.id) ?? []
        const thumb = files.find((file) => file.kind === 'thumb')
        const preview =
          files.find((file) => file.kind === 'preview') ??
          files.find((file) => file.kind === 'web')

        const [thumbUrl, previewUrl] = await Promise.all([
          thumb
            ? Promise.resolve(getSignedReadProxyUrl(thumb.s3Key))
            : Promise.resolve(null),
          preview
            ? Promise.resolve(getSignedReadProxyUrl(preview.s3Key))
            : Promise.resolve(null),
        ])

        return {
          id: row.id,
          sheetId: row.sheetId,
          sheetName: row.sheetName,
          displayName: row.displayName,
          baseName: row.baseName,
          capturedAt: row.capturedAt?.toISOString() ?? null,
          cameraId: row.cameraId,
          cameraLabel: row.cameraLabel,
          make: row.make,
          model: row.model,
          serialNumber: row.serialNumber,
          lens: row.lens,
          iso: row.iso,
          aperture: row.aperture,
          shutterSpeed: row.shutterSpeed,
          focalLength: row.focalLength,
          width: row.width,
          height: row.height,
          rating: row.rating,
          cullStatus: row.cullStatus,
          photographerUserId: row.photographerUserId,
          photographerName: row.photographerName,
          photographerImage: row.photographerImage,
          hasRaw: row.hasRaw,
          hasRaster: row.hasRaster,
          hasEdited: row.hasEdited,
          processingState: row.processingState,
          thumbUrl: thumbUrl ?? previewUrl,
          previewUrl: previewUrl ?? thumbUrl,
          fileCount: files.length,
        }
      }),
    )
  })

const cullStatusSchema = z.enum(CULL_STATUSES)

export const setAssetCull = createServerFn({ method: 'POST' })
  .validator(
    z
      .object({
        projectId: z.string().uuid(),
        assetIds: z.array(z.string().uuid()).min(1).max(1000),
        rating: z.number().int().min(0).max(5).optional(),
        cullStatus: cullStatusSchema.optional(),
      })
      .refine(
        (value) => value.rating !== undefined || value.cullStatus !== undefined,
        { message: 'Nothing to update' },
      ),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canTag')
    const now = new Date()

    await db
      .update(assets)
      .set({
        ...(data.rating !== undefined ? { rating: data.rating } : {}),
        ...(data.cullStatus !== undefined
          ? { cullStatus: data.cullStatus }
          : {}),
        statusBy: access.user.id,
        statusAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(assets.projectId, data.projectId),
          inArray(assets.id, data.assetIds),
          isNull(assets.deletedAt),
        ),
      )

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'asset.cull_updated',
      targetType: 'asset',
      targetId: data.assetIds.length === 1 ? data.assetIds[0] : null,
      metadata: {
        assetIds: data.assetIds,
        rating: data.rating,
        cullStatus: data.cullStatus,
      },
    })

    return { ok: true }
  })

export const moveAssetsToSheet = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      assetIds: z.array(z.string().uuid()).min(1).max(1000),
      sheetId: z.string().uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )
    const targetSheet = (
      await db
        .select({ id: sheets.id, name: sheets.name })
        .from(sheets)
        .where(
          and(
            eq(sheets.id, data.sheetId),
            eq(sheets.projectId, data.projectId),
          ),
        )
        .limit(1)
    ).at(0)

    if (!targetSheet) throw new Error('SHEET_NOT_FOUND')

    const assetIds = Array.from(new Set(data.assetIds))
    const moved = await db.transaction(async (tx) => {
      const existingAssets = await tx
        .select({ id: assets.id })
        .from(assets)
        .where(
          and(
            eq(assets.projectId, data.projectId),
            inArray(assets.id, assetIds),
            isNull(assets.deletedAt),
          ),
        )

      if (existingAssets.length !== assetIds.length) {
        throw new Error('ASSET_NOT_FOUND')
      }

      await tx
        .update(assets)
        .set({ sheetId: targetSheet.id, updatedAt: new Date() })
        .where(
          and(
            eq(assets.projectId, data.projectId),
            inArray(assets.id, assetIds),
            isNull(assets.deletedAt),
          ),
        )
      await tx
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, data.projectId))

      return existingAssets.length
    })

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'asset.sheet_assigned',
      targetType: moved === 1 ? 'asset' : 'project',
      targetId: moved === 1 ? assetIds[0] : data.projectId,
      metadata: { assetIds, sheetId: targetSheet.id },
    })

    return { moved, sheetName: targetSheet.name }
  })

export const deleteAssets = createServerFn({ method: 'POST' })
  .validator(
    z
      .object({
        projectId: z.string().uuid(),
        assetIds: z.array(z.string().uuid()).min(1).max(1000).optional(),
        deleteTagged: z.boolean().optional(),
      })
      .refine(
        (value) => Boolean(value.deleteTagged) !== Boolean(value.assetIds),
        { message: 'Choose assets or delete tagged assets' },
      ),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canDeleteAny')
    const deletedAt = new Date()
    const deletedRows = await db
      .update(assets)
      .set({
        deletedAt,
        deletedBy: access.user.id,
        updatedAt: deletedAt,
      })
      .where(
        and(
          eq(assets.projectId, data.projectId),
          isNull(assets.deletedAt),
          data.deleteTagged
            ? eq(assets.cullStatus, 'delete')
            : inArray(assets.id, data.assetIds ?? []),
        ),
      )
      .returning({ id: assets.id })

    if (deletedRows.length > 0) {
      await logActivity({
        projectId: data.projectId,
        actorUserId: access.user.id,
        action: 'asset.deleted',
        targetType: deletedRows.length === 1 ? 'asset' : 'project',
        targetId: deletedRows.length === 1 ? deletedRows[0].id : null,
        metadata: { count: deletedRows.length },
      })
    }

    return { deleted: deletedRows.length }
  })

export const getUploadStatus = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      assetIds: z.array(z.string().uuid()).min(1).max(200),
    }),
  )
  .handler(async ({ data }) => {
    await requireProjectAccess(data.projectId)
    const rows = await db
      .select({
        id: assets.id,
        processingState: assets.processingState,
      })
      .from(assets)
      .where(
        and(
          eq(assets.projectId, data.projectId),
          inArray(assets.id, data.assetIds),
          isNull(assets.deletedAt),
        ),
      )

    return rows.map((row) => ({
      assetId: row.id,
      processingState: row.processingState,
    }))
  })

export const retryAsset = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      assetId: z.string().uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(data.projectId, 'canUpload')

    const asset = (
      await db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.id, data.assetId),
            eq(assets.projectId, data.projectId),
            isNull(assets.deletedAt),
          ),
        )
        .limit(1)
    ).at(0)

    if (!asset) throw new Error('ASSET_NOT_FOUND')

    const files = await db
      .select({
        id: assetFiles.id,
        kind: assetFiles.kind,
        s3Key: assetFiles.s3Key,
        originalFilename: assetFiles.originalFilename,
        mimeType: assetFiles.mimeType,
        sizeBytes: assetFiles.sizeBytes,
      })
      .from(assetFiles)
      .where(eq(assetFiles.assetId, asset.id))

    const originals = files.filter(
      (file) => file.kind !== 'thumb' && file.kind !== 'preview',
    )
    const stagedFiles =
      originals.length > 0
        ? originals.map((file) => ({
            key: file.s3Key,
            filename: file.originalFilename,
            relativePath: file.originalFilename,
            mimeType: file.mimeType,
            size: file.sizeBytes,
          }))
        : await Promise.all(
            (
              await db
                .select({
                  key: uploads.s3Key,
                  filename: uploads.filename,
                  relativePath: uploads.relativePath,
                })
                .from(uploads)
                .where(
                  and(
                    eq(uploads.assetId, asset.id),
                    inArray(uploads.status, ['processing', 'failed']),
                  ),
                )
            ).map(async (file) => ({
              ...file,
              mimeType: null,
              size: (await storage.headObject(file.key))?.size ?? 0,
            })),
          )
    if (stagedFiles.length === 0) throw new Error('ASSET_HAS_NO_FILES')

    // Drop stale derived objects so a retry regenerates them from the originals
    // instead of assuming the existing thumbnails are still valid.
    await Promise.all(
      files
        .filter((file) => file.kind === 'thumb' || file.kind === 'preview')
        .map(async (file) => {
          await db.delete(assetFiles).where(eq(assetFiles.id, file.id))
          await storage.deleteObject(file.s3Key).catch((error) => {
            console.warn(
              'Failed to delete stale derived object:',
              file.s3Key,
              error,
            )
          })
        }),
    )

    await db
      .update(assets)
      .set({ processingState: 'processing', updatedAt: new Date() })
      .where(eq(assets.id, asset.id))
    await db
      .update(uploads)
      .set({ status: 'processing', error: null, updatedAt: new Date() })
      .where(
        and(
          eq(uploads.assetId, asset.id),
          inArray(uploads.status, ['processing', 'failed']),
        ),
      )

    await ensureQueue()
    const jobId = await enqueueIngest({
      projectId: data.projectId,
      sheetId: asset.sheetId,
      actorUserId: access.user.id,
      assetId: asset.id,
      bundleKey: asset.bundleKey,
      reprocess: true,
      files: stagedFiles.map((file) => ({
        ...file,
        relativePath: file.relativePath ?? file.filename,
      })),
    })
    if (!jobId) throw new Error('QUEUE_SEND_FAILED')

    return { assetId: asset.id }
  })
