import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '#/server/db'
import { assetFiles, assets, uploads } from '#/server/db/schema/assets'
import { baseNameFor, bundleKeyFor, kindForFilename } from '#/lib/files'
import type { StoredIngestFile } from '#/server/services/ingest'
import { resolveSheet } from '#/server/services/ingest'
import { enqueueIngest, ensureQueue } from '#/server/queue'

export type AcceptedAsset = {
  id: string
  bundleKey: string
  displayName: string
  processingState: 'uploading' | 'processing' | 'ready' | 'failed'
}

/**
 * Turn already-staged objects into durable asset stubs and queue one job per
 * bundle. This returns as soon as the work is enqueued; the worker owns EXIF,
 * original storage and derived generation.
 */
export async function ingestStagedUploads(input: {
  projectId: string
  sheetId?: string
  actorUserId: string
  files: Array<StoredIngestFile>
}): Promise<{
  status: 'accepted'
  accepted: Array<AcceptedAsset>
  jobs: number
}> {
  const sheet = await resolveSheet(input.projectId, input.sheetId)

  const groups = new Map<string, Array<StoredIngestFile>>()
  for (const file of input.files) {
    const key = bundleKeyFor(file.filename, file.relativePath)
    const group = groups.get(key) ?? []
    group.push(file)
    groups.set(key, group)
  }

  await ensureQueue()

  const accepted: Array<AcceptedAsset> = []
  let jobs = 0

  for (const [bundleKey, group] of groups) {
    const primary =
      group.find((file) => kindForFilename(file.filename) === 'raster') ??
      group.find((file) => kindForFilename(file.filename) === 'edited') ??
      group[0]
    const displayName = baseNameFor(primary.filename)
    const existing = await findAsset(input.projectId, sheet.id, bundleKey)

    if (existing) {
      if (
        await enqueueIfWorkNeeded({
          projectId: input.projectId,
          sheetId: sheet.id,
          actorUserId: input.actorUserId,
          asset: existing,
          group,
        })
      ) {
        jobs += 1
      }
      accepted.push({
        id: existing.id,
        bundleKey,
        displayName: existing.displayName,
        processingState: existing.processingState,
      })
      continue
    }

    const assetId = randomUUID()
    try {
      await db.insert(assets).values({
        id: assetId,
        projectId: input.projectId,
        sheetId: sheet.id,
        bundleKey,
        baseName: baseNameFor(primary.filename),
        displayName,
        processingState: 'processing',
        createdBy: input.actorUserId,
      })
    } catch (error) {
      // Lost a race with a concurrent finalize for the same bundle.
      const raced = await findAsset(input.projectId, sheet.id, bundleKey)
      if (!raced) throw error
      if (
        await enqueueIfWorkNeeded({
          projectId: input.projectId,
          sheetId: sheet.id,
          actorUserId: input.actorUserId,
          asset: raced,
          group,
        })
      ) {
        jobs += 1
      }
      accepted.push({
        id: raced.id,
        bundleKey,
        displayName: raced.displayName,
        processingState: raced.processingState,
      })
      continue
    }

    try {
      await db.insert(uploads).values(
        group.map((file) => ({
          projectId: input.projectId,
          sheetId: sheet.id,
          assetId,
          filename: file.filename,
          relativePath: file.relativePath,
          kindGuess: kindForFilename(file.filename)!,
          s3Key: file.key,
          status: 'processing' as const,
          createdBy: input.actorUserId,
        })),
      )

      const jobId = await enqueueIngest({
        projectId: input.projectId,
        sheetId: sheet.id,
        actorUserId: input.actorUserId,
        assetId,
        bundleKey,
        reprocess: false,
        files: group.map(toJobFile),
      })
      if (!jobId) throw new Error('QUEUE_SEND_FAILED')
      jobs += 1
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not queue upload'
      await db
        .update(assets)
        .set({ processingState: 'failed', updatedAt: new Date() })
        .where(eq(assets.id, assetId))
      await db
        .update(uploads)
        .set({ status: 'failed', error: message, updatedAt: new Date() })
        .where(
          and(
            eq(uploads.assetId, assetId),
            inArray(
              uploads.s3Key,
              group.map((file) => file.key),
            ),
          ),
        )
      throw error
    }

    accepted.push({
      id: assetId,
      bundleKey,
      displayName,
      processingState: 'processing',
    })
  }

  return { status: 'accepted', accepted, jobs }
}

async function enqueueIfWorkNeeded(input: {
  projectId: string
  sheetId: string
  actorUserId: string
  asset: typeof assets.$inferSelect
  group: Array<StoredIngestFile>
}): Promise<boolean> {
  const stored = await db
    .select({ originalFilename: assetFiles.originalFilename })
    .from(assetFiles)
    .where(eq(assetFiles.assetId, input.asset.id))

  const haveAllFiles = input.group.every((file) =>
    stored.some((row) => row.originalFilename === file.filename),
  )

  if (haveAllFiles && input.asset.processingState === 'ready') return false
  // Another job is already processing this asset; let it finish rather than
  // racing two workers on the same derived objects.
  if (haveAllFiles && input.asset.processingState === 'processing') return false

  const jobId = await enqueueIngest({
    projectId: input.projectId,
    sheetId: input.sheetId,
    actorUserId: input.actorUserId,
    assetId: input.asset.id,
    bundleKey: input.asset.bundleKey,
    reprocess: false,
    files: input.group.map(toJobFile),
  })
  if (!jobId) throw new Error('QUEUE_SEND_FAILED')
  return true
}

async function findAsset(
  projectId: string,
  sheetId: string,
  bundleKey: string,
) {
  const asset = (
    await db
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.projectId, projectId),
          eq(assets.sheetId, sheetId),
          eq(assets.bundleKey, bundleKey),
          isNull(assets.deletedAt),
        ),
      )
      .limit(1)
  ).at(0)
  return asset ?? null
}

function toJobFile(file: StoredIngestFile) {
  return {
    key: file.key,
    filename: file.filename,
    relativePath: file.relativePath,
    mimeType: file.mimeType,
    size: file.size,
  }
}
