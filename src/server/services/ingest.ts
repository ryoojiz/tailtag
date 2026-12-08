import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import type { Job } from 'pg-boss'
import { and, eq, isNull } from 'drizzle-orm'
import { safeFileName, storageKeys } from '#/lib/storage-keys'
import { baseNameFor, bundleKeyFor, kindForFilename } from '#/lib/files'
import type { IngestJobData } from '#/server/queue/client'
import { INGEST_RETRY_LIMIT as RETRY_LIMIT } from '#/server/queue/client'
import type { UploadSummary } from '#/lib/types'
import { db } from '../db'
import { assetFiles, assets, uploads } from '../db/schema/assets'
import { cameras, sheets } from '../db/schema/projects'
import { logActivity } from './activity'
import { storage } from '../storage'

export type IngestFile = {
  buffer: Buffer
  filename: string
  relativePath: string
  mimeType: string | null
}

/** A file already streamed to object storage by the upload endpoint. */
export type StoredIngestFile = {
  key: string
  filename: string
  relativePath: string
  mimeType: string | null
  size: number
}

type PreparedFile = {
  filename: string
  relativePath: string
  mimeType: string | null
  kind: 'raw' | 'raster' | 'edited'
  tempPath: string
  size: number
}

type ExifData = Record<string, unknown>

type PreparedInput = {
  projectId: string
  sheetId?: string
  actorUserId: string
  prepared: Array<PreparedFile>
  rejected: Array<{ file: string; message: string }>
}

type TempSource = {
  path: string
  cleanup: () => Promise<void>
}

const MAGICK_TIMEOUT_MS = 30_000
const BINARY_MAX_BUFFER = 256 * 1024 * 1024

export async function ingestFiles(input: {
  projectId: string
  sheetId?: string
  actorUserId: string
  files: Array<IngestFile>
}): Promise<UploadSummary> {
  if (input.files.length === 0) throw new Error('NO_FILES')

  const tempDir = await mkdtemp(join(tmpdir(), 'tailtag-ingest-'))
  const prepared: Array<PreparedFile> = []
  const rejected: Array<{ file: string; message: string }> = []

  try {
    for (const [index, file] of input.files.entries()) {
      const kind = kindForFilename(file.filename)
      if (!kind) {
        rejected.push({
          file: file.relativePath,
          message: 'Unsupported file type',
        })
        continue
      }
      const tempPath = join(tempDir, `${index}-${safeFileName(file.filename)}`)
      await writeFile(tempPath, file.buffer)
      prepared.push({
        filename: file.filename,
        relativePath: file.relativePath,
        mimeType: file.mimeType,
        kind,
        tempPath,
        size: file.buffer.byteLength,
      })
    }

    return await ingestPrepared({
      projectId: input.projectId,
      sheetId: input.sheetId,
      actorUserId: input.actorUserId,
      prepared,
      rejected,
    })
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

async function ingestPrepared(input: PreparedInput): Promise<UploadSummary> {
  const sheet = await resolveSheet(input.projectId, input.sheetId)
  const cameraRows = await db
    .select()
    .from(cameras)
    .where(eq(cameras.projectId, input.projectId))

  const summary: UploadSummary = {
    created: 0,
    updated: 0,
    failed: 0,
    errors: [],
  }

  for (const error of input.rejected) {
    summary.failed += 1
    summary.errors.push(error)
  }

  const groups = new Map<string, Array<PreparedFile>>()
  for (const file of input.prepared) {
    const key = bundleKeyFor(file.filename, file.relativePath)
    const group = groups.get(key) ?? []
    group.push(file)
    groups.set(key, group)
  }

  for (const [bundleKey, group] of groups) {
    try {
      const result = await ingestBundle({
        projectId: input.projectId,
        sheetId: sheet.id,
        actorUserId: input.actorUserId,
        bundleKey,
        group,
        cameraRows,
      })
      summary.created += result.created
      summary.updated += result.updated
    } catch (error) {
      summary.failed += group.length
      const message =
        error instanceof Error ? error.message : 'Upload processing failed'
      for (const file of group) {
        summary.errors.push({ file: file.relativePath, message })
      }
    }
  }

  if (summary.created + summary.updated > 0) {
    await logActivity({
      projectId: input.projectId,
      actorUserId: input.actorUserId,
      action: 'asset.uploaded',
      targetType: 'project',
      targetId: input.projectId,
      metadata: {
        sheetId: sheet.id,
        created: summary.created,
        updated: summary.updated,
        failed: summary.failed,
      },
    })
  }

  return summary
}

export async function resolveSheet(projectId: string, sheetId?: string) {
  const sheet = (
    await db
      .select({ id: sheets.id })
      .from(sheets)
      .where(
        sheetId
          ? and(eq(sheets.projectId, projectId), eq(sheets.id, sheetId))
          : and(eq(sheets.projectId, projectId), eq(sheets.isSystem, true)),
      )
      .limit(1)
  ).at(0)

  if (!sheet) throw new Error('SHEET_NOT_FOUND')
  return sheet
}

/**
 * Worker entry point for a single `ingest-asset-bundle` job. The job owns the
 * staging objects for new uploads, so they are removed once the assets have
 * been copied into their permanent originals keys. Retries leave staging in
 * place; the final attempt records the failure on the upload rows.
 */
export async function processIngestJob(job: Job<IngestJobData>) {
  const data = job.data
  const finalAttempt = job.retryCount >= RETRY_LIMIT
  const tempDir = await mkdtemp(join(tmpdir(), 'tailtag-ingest-'))

  try {
    const cameraRows = await db
      .select()
      .from(cameras)
      .where(eq(cameras.projectId, data.projectId))

    const group: Array<PreparedFile> = []
    for (const [index, file] of data.files.entries()) {
      const kind = kindForFilename(file.filename)
      if (!kind) throw new Error(`Unsupported file type: ${file.filename}`)

      const tempPath = join(tempDir, `${index}-${safeFileName(file.filename)}`)
      const pipelineSource = await storage.getObjectStream(file.key)
      await pipeline(pipelineSource, createWriteStream(tempPath))
      const info = await stat(tempPath)
      group.push({
        filename: file.filename,
        relativePath: file.relativePath,
        mimeType: file.mimeType,
        kind,
        tempPath,
        size: info.size,
      })
    }

    await ingestBundle({
      projectId: data.projectId,
      sheetId: data.sheetId,
      actorUserId: data.actorUserId,
      bundleKey: data.bundleKey,
      assetId: data.assetId,
      group,
      cameraRows,
      markFailed: finalAttempt,
    })

    if (!data.reprocess) {
      await Promise.allSettled(
        data.files.map((file) => storage.deleteObject(file.key)),
      )
      await syncUploadRows(data, 'completed', null)
    }
  } catch (error) {
    if (finalAttempt) {
      // Covers failures before ingestBundle runs (e.g. a staging object that
      // disappeared) as well as ingest failures, so a permanently failing job
      // never leaves the asset stuck in "processing".
      await db
        .update(assets)
        .set({ processingState: 'failed', updatedAt: new Date() })
        .where(eq(assets.id, data.assetId))
      if (!data.reprocess) {
        await syncUploadRows(
          data,
          'failed',
          error instanceof Error ? error.message : 'Processing failed',
        )
      }
    }
    throw error
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

async function syncUploadRows(
  data: IngestJobData,
  status: 'completed' | 'failed',
  error: string | null,
) {
  const storedFiles = await db
    .select({
      originalFilename: assetFiles.originalFilename,
      s3Key: assetFiles.s3Key,
    })
    .from(assetFiles)
    .where(eq(assetFiles.assetId, data.assetId))

  const keyByFilename = new Map(
    storedFiles.map((file) => [file.originalFilename, file.s3Key]),
  )

  await Promise.all(
    data.files.map(async (file) => {
      const s3Key = keyByFilename.get(file.filename)
      if (!s3Key) return
      await db
        .update(uploads)
        .set({ status, s3Key, error, updatedAt: new Date() })
        .where(
          and(eq(uploads.assetId, data.assetId), eq(uploads.s3Key, file.key)),
        )
    }),
  )
}

async function ingestBundle(input: {
  projectId: string
  sheetId: string
  actorUserId: string
  bundleKey: string
  assetId?: string
  markFailed?: boolean
  group: Array<PreparedFile>
  cameraRows: Array<typeof cameras.$inferSelect>
}) {
  const existing = input.assetId
    ? (
        await db
          .select()
          .from(assets)
          .where(and(eq(assets.id, input.assetId), isNull(assets.deletedAt)))
          .limit(1)
      ).at(0)
    : (
        await db
          .select()
          .from(assets)
          .where(
            and(
              eq(assets.projectId, input.projectId),
              eq(assets.sheetId, input.sheetId),
              eq(assets.bundleKey, input.bundleKey),
              isNull(assets.deletedAt),
            ),
          )
          .limit(1)
      ).at(0)

  if (input.assetId && !existing) throw new Error('ASSET_NOT_FOUND')

  const assetId = input.assetId ?? existing?.id ?? randomUUID()

  if (!existing && !input.assetId) {
    await db.insert(assets).values({
      id: assetId,
      projectId: input.projectId,
      sheetId: input.sheetId,
      bundleKey: input.bundleKey,
      baseName: baseNameFor(input.group[0].filename),
      displayName: baseNameFor(input.group[0].filename),
      processingState: 'processing',
      createdBy: input.actorUserId,
    })
  }

  try {
    let hasRaw = false
    let hasRaster = false
    let hasEdited = false

    const existingFiles = existing
      ? await db
          .select()
          .from(assetFiles)
          .where(eq(assetFiles.assetId, assetId))
      : []
    const existingChecksums = new Set(
      existingFiles
        .map((file) => file.checksum)
        .filter((checksum): checksum is string => Boolean(checksum)),
    )
    const existingKinds = new Set(existingFiles.map((file) => file.kind))

    for (const file of input.group) {
      hasRaw ||= file.kind === 'raw'
      hasRaster ||= file.kind === 'raster' || file.kind === 'edited'
      hasEdited ||= file.kind === 'edited'

      const checksum = await hashFile(file.tempPath)
      if (existingChecksums.has(checksum)) continue

      const fileId = randomUUID()
      const key = storageKeys.assetFile(
        input.projectId,
        assetId,
        file.kind,
        fileId,
        file.filename,
      )
      const mimeType = mimeTypeFor(file.filename, file.mimeType)

      await storage.putObject(
        key,
        createReadStream(file.tempPath),
        mimeType,
        file.size,
      )
      await db.insert(assetFiles).values({
        id: fileId,
        assetId,
        kind: file.kind,
        s3Key: key,
        originalFilename: file.filename,
        mimeType,
        sizeBytes: file.size,
        checksum,
        uploadedBy: input.actorUserId,
      })
      // Async intake owns the upload audit rows; the synchronous path creates
      // them here alongside the original object.
      if (!input.assetId) {
        await db.insert(uploads).values({
          projectId: input.projectId,
          sheetId: input.sheetId,
          assetId,
          filename: file.filename,
          relativePath: file.relativePath,
          kindGuess: file.kind,
          s3Key: key,
          status: 'completed',
          createdBy: input.actorUserId,
        })
      }

      existingChecksums.add(checksum)
    }

    const metadataFile =
      input.group.find((file) => file.kind === 'raster') ??
      input.group.find((file) => file.kind === 'edited') ??
      input.group[0]
    const exif = await readExif(metadataFile.tempPath)
    const exifDate = parseExifDate(
      stringValue(exif.DateTimeOriginal) ?? stringValue(exif.CreateDate),
      stringValue(exif.OffsetTimeOriginal),
    )
    const width =
      numberValue(exif.ImageWidth) ??
      (await imageDimensions(metadataFile.tempPath))?.width
    const height =
      numberValue(exif.ImageHeight) ??
      (await imageDimensions(metadataFile.tempPath))?.height
    const make = stringValue(exif.Make)
    const model = stringValue(exif.Model)
    const serialNumber = stringValue(exif.SerialNumber)
    const camera =
      input.cameraRows.find(
        (row) => serialNumber && row.serialNumber === serialNumber,
      ) ??
      input.cameraRows.find(
        (row) =>
          make &&
          model &&
          row.make?.toLowerCase() === make.toLowerCase() &&
          row.model?.toLowerCase() === model.toLowerCase(),
      )

    const capturedAtRaw = exifDate
    const capturedAt =
      exifDate && camera
        ? new Date(exifDate.getTime() + camera.clockOffsetSeconds * 1000)
        : exifDate

    await db
      .update(assets)
      .set({
        displayName: baseNameFor(metadataFile.filename),
        baseName: baseNameFor(metadataFile.filename),
        capturedAt,
        capturedAtRaw,
        cameraId: camera?.id ?? null,
        make,
        model,
        serialNumber,
        lens: stringValue(exif.LensModel),
        iso: numberValue(exif.ISO),
        aperture: formatAperture(numberValue(exif.FNumber)),
        shutterSpeed: formatShutter(numberValue(exif.ExposureTime)),
        focalLength: formatFocalLength(numberValue(exif.FocalLength)),
        width: width ?? null,
        height: height ?? null,
        photographerUserId: camera?.linkedUserId ?? input.actorUserId,
        hasRaw: existing?.hasRaw || hasRaw,
        hasRaster: existing?.hasRaster || hasRaster,
        hasEdited: existing?.hasEdited || hasEdited,
        exif,
        updatedAt: new Date(),
      })
      .where(eq(assets.id, assetId))

    const sourceFile =
      input.group.find((file) => file.kind === 'raster') ??
      input.group.find((file) => file.kind === 'edited') ??
      input.group[0]

    const needThumb = !existingKinds.has('thumb')
    const needPreview = !existingKinds.has('preview')

    if (needThumb || needPreview) {
      await storeDerived({
        projectId: input.projectId,
        assetId,
        actorUserId: input.actorUserId,
        sourcePath: sourceFile.tempPath,
        thumb: needThumb ? 640 : undefined,
        preview: needPreview ? 1600 : undefined,
      })
    }

    // Only reachable after the derived objects are durably in storage.
    await db
      .update(assets)
      .set({ processingState: 'ready', updatedAt: new Date() })
      .where(eq(assets.id, assetId))

    return { created: existing ? 0 : 1, updated: existing ? 1 : 0 }
  } catch (error) {
    if (input.markFailed !== false) {
      await db
        .update(assets)
        .set({ processingState: 'failed', updatedAt: new Date() })
        .where(eq(assets.id, assetId))
    }
    throw error
  }
}

/**
 * Generates the requested derived sizes concurrently from a single prepared
 * source. RAW files are decoded through their embedded JPEG preview (or dcraw)
 * because the host ImageMagick build has no LibRaw delegate. The source is
 * prepared once and both writes share it, so a bundle never runs two
 * extractions.
 */
async function storeDerived(input: {
  projectId: string
  assetId: string
  actorUserId: string
  sourcePath: string
  thumb?: number
  preview?: number
}): Promise<void> {
  const source = await prepareRasterSource(input.sourcePath)

  try {
    await Promise.all([
      input.thumb !== undefined
        ? writeDerived(input, source.path, 'thumb', input.thumb, 78)
        : Promise.resolve(),
      input.preview !== undefined
        ? writeDerived(input, source.path, 'preview', input.preview, 84)
        : Promise.resolve(),
    ])
  } finally {
    await source.cleanup()
  }
}

async function writeDerived(
  input: {
    projectId: string
    assetId: string
    actorUserId: string
  },
  sourcePath: string,
  kind: 'thumb' | 'preview',
  size: number,
  quality: number,
): Promise<void> {
  const outputPath = `${sourcePath}.${kind}.webp`

  await run(
    'magick',
    [
      sourcePath,
      '-auto-orient',
      '-resize',
      `${size}x${size}>`,
      '-colorspace',
      'sRGB',
      '-strip',
      '-quality',
      String(quality),
      outputPath,
    ],
    { timeout: MAGICK_TIMEOUT_MS },
  )

  const buffer = await readFile(outputPath)
  const fileName = kind === 'thumb' ? 'thumb.webp' : 'preview.webp'
  const key = storageKeys.derived(input.projectId, input.assetId, fileName)

  await storage.putObject(key, buffer, 'image/webp')
  await db.insert(assetFiles).values({
    assetId: input.assetId,
    kind,
    s3Key: key,
    originalFilename: fileName,
    mimeType: 'image/webp',
    sizeBytes: buffer.byteLength,
    uploadedBy: input.actorUserId,
  })
}

async function prepareRasterSource(sourcePath: string): Promise<TempSource> {
  const extension = sourcePath.split('.').pop()?.toLowerCase() ?? ''
  if (kindForFilename(`source.${extension}`) !== 'raw') {
    return { path: sourcePath, cleanup: async () => {} }
  }

  const embedded = await extractEmbeddedJpeg(sourcePath)
  if (embedded) return embedded

  const dcraw = await extractWithDcraw(sourcePath)
  if (dcraw) return dcraw

  throw new Error(`UNSUPPORTED_RAW_SOURCE:${extension}`)
}

async function extractEmbeddedJpeg(
  rawPath: string,
): Promise<TempSource | null> {
  for (const tag of ['-PreviewImage', '-JpgFromRaw']) {
    const buffer = await runBuffer('exiftool', ['-b', tag, rawPath], {
      maxBuffer: BINARY_MAX_BUFFER,
      timeout: MAGICK_TIMEOUT_MS,
    }).catch((error) => {
      console.warn(
        `exiftool ${tag} failed for ${rawPath}:`,
        error instanceof Error ? error.message : error,
      )
      return Buffer.alloc(0)
    })

    if (buffer.length > 1024 && looksLikeImage(buffer)) {
      const tempPath = `${rawPath}.embedded.jpg`
      await writeFile(tempPath, buffer)
      return {
        path: tempPath,
        cleanup: async () => rm(tempPath, { force: true }),
      }
    }
  }

  return null
}

async function extractWithDcraw(rawPath: string): Promise<TempSource | null> {
  const buffer = await runBuffer('dcraw', ['-c', '-w', rawPath], {
    maxBuffer: BINARY_MAX_BUFFER,
    timeout: MAGICK_TIMEOUT_MS,
  }).catch((error) => {
    console.warn(
      `dcraw failed for ${rawPath}:`,
      error instanceof Error ? error.message : error,
    )
    return Buffer.alloc(0)
  })

  if (buffer.length > 1024 && looksLikeTiff(buffer)) {
    const tempPath = `${rawPath}.dcraw.tif`
    await writeFile(tempPath, buffer)
    return {
      path: tempPath,
      cleanup: async () => rm(tempPath, { force: true }),
    }
  }

  return null
}

function looksLikeImage(buffer: Buffer) {
  if (buffer.length < 12) return false
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return true
  if (
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return true
  }
  if (buffer.subarray(0, 3).toString() === 'GIF') return true
  if (
    buffer.subarray(0, 4).toString() === 'RIFF' &&
    buffer.subarray(8, 12).toString() === 'WEBP'
  ) {
    return true
  }
  if (buffer[0] === 0x49 && buffer[1] === 0x49) return true
  if (buffer[0] === 0x4d && buffer[1] === 0x4d) return true
  if (buffer.subarray(4, 8).toString() === 'ftyp') return true
  return false
}

function looksLikeTiff(buffer: Buffer) {
  if (buffer.length < 8) return false
  return (
    (buffer[0] === 0x49 && buffer[1] === 0x49) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d)
  )
}

function readExif(path: string): Promise<ExifData> {
  return run(
    'exiftool',
    [
      '-j',
      '-n',
      '-DateTimeOriginal',
      '-CreateDate',
      '-OffsetTimeOriginal',
      '-Make',
      '-Model',
      '-SerialNumber',
      '-LensModel',
      '-ISO',
      '-FNumber',
      '-ExposureTime',
      '-FocalLength',
      '-ImageWidth',
      '-ImageHeight',
      path,
    ],
    { maxBuffer: 16 * 1024 * 1024, timeout: 30_000 },
  )
    .then(({ stdout }) => {
      const parsed = JSON.parse(stdout) as Array<ExifData>
      const exif = parsed[0] ?? {}
      delete exif.SourceFile
      return exif
    })
    .catch((error) => {
      console.warn(
        'Failed to read EXIF:',
        error instanceof Error ? error.message : error,
      )
      return {}
    })
}

async function imageDimensions(path: string) {
  try {
    const { stdout } = await run(
      'magick',
      ['identify', '-format', '%w %h', path],
      {
        timeout: MAGICK_TIMEOUT_MS,
      },
    )
    const [width, height] = stdout.trim().split(/\s+/).map(Number)
    if (!width || !height) return null
    return { width, height }
  } catch {
    return null
  }
}

async function hashFile(path: string) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

function run(
  command: string,
  args: Array<string>,
  options?: { maxBuffer?: number; timeout?: number },
) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    execFile(
      command,
      args,
      { encoding: 'utf8', windowsHide: true, ...options },
      (error, stdout, stderr) => {
        if (error) {
          const suffix = stderr.trim() ? `: ${stderr.trim()}` : ''
          reject(new Error(`${command} failed${suffix}`))
          return
        }
        resolve({ stdout, stderr })
      },
    )
  })
}

function runBuffer(
  command: string,
  args: Array<string>,
  options?: { maxBuffer?: number; timeout?: number },
) {
  return new Promise<Buffer>((resolve, reject) => {
    execFile(
      command,
      args,
      { encoding: 'buffer', windowsHide: true, ...options },
      (error, stdout, stderr) => {
        if (error) {
          const suffix = stderr.toString().trim()
            ? `: ${stderr.toString().trim()}`
            : ''
          reject(new Error(`${command} failed${suffix}`))
          return
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout))
      },
    )
  })
}

function mimeTypeFor(filename: string, provided: string | null) {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  if (['jpg', 'jpeg'].includes(extension)) return 'image/jpeg'
  if (extension === 'png') return 'image/png'
  if (extension === 'webp') return 'image/webp'
  if (['tif', 'tiff'].includes(extension)) return 'image/tiff'
  if (['heic', 'heif'].includes(extension)) return 'image/heic'
  if (extension === 'avif') return 'image/avif'
  return provided || 'application/octet-stream'
}

function stringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function numberValue(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function parseExifDate(value: string | null, offset: string | null) {
  if (!value) return null
  const match =
    /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/.exec(
      value,
    )
  if (!match) return null

  const [, year, month, day, hour, minute, second, fraction] = match
  const milliseconds = fraction
    ? Number(fraction.padEnd(3, '0').slice(0, 3))
    : 0
  const timezone = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : 'Z'
  const date = new Date(
    `${year}-${month}-${day}T${hour}:${minute}:${second}.${String(milliseconds).padStart(3, '0')}${timezone}`,
  )
  return Number.isNaN(date.getTime()) ? null : date
}

function formatAperture(value: number | null) {
  return value ? `f/${Number(value.toFixed(1))}` : null
}

function formatShutter(value: number | null) {
  if (!value) return null
  if (value >= 1) return `${Number(value.toFixed(1))}s`
  return `1/${Math.round(1 / value)}`
}

function formatFocalLength(value: number | null) {
  return value ? `${Number(value.toFixed(1))} mm` : null
}
