import {
  createHash,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lte,
  ne,
} from 'drizzle-orm'
import type { AssetSearch } from '#/lib/search'
import type { SharedGalleryAsset, SheetSummary } from '#/lib/types'
import { env } from '../env'
import { db } from '../db'
import { assetFiles, assets } from '../db/schema/assets'
import { annotations, favorites, shareLinks } from '../db/schema/collaboration'
import { cameras, projects, sheets } from '../db/schema/projects'
import { user } from '../db/schema/auth'
import { getSignedReadProxyUrl, storage } from '../storage'
import { ZipBuilder, uniqueZipName } from './zip'

export type ShareLinkRow = typeof shareLinks.$inferSelect

export type ResolvedShare = {
  link: ShareLinkRow
  project: {
    id: string
    name: string
    description: string | null
    bannerUrl: string | null
  }
  sheets: Array<SheetSummary>
}

export type ShareResolution =
  | { status: 'ok'; share: ResolvedShare }
  | { status: 'invalid' }
  | { status: 'revoked' }
  | { status: 'expired' }
  | { status: 'pin_required' }
  | { status: 'wrong_pin' }

export function generateShareToken() {
  const token = randomBytes(24).toString('base64url')
  return {
    token,
    tokenHash: hashToken(token),
    tokenPrefix: token.slice(0, 8),
  }
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export const PASSCODE_MIN = 8
export const PASSCODE_MAX = 128

export function isValidPasscode(passcode: string) {
  return (
    passcode.trim().length >= PASSCODE_MIN &&
    passcode.trim().length <= PASSCODE_MAX
  )
}

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>

/**
 * Passcodes are slow-hashed with scrypt and a per-hash salt, so a leaked
 * `pin_hash` column cannot be brute-forced offline quickly. Legacy 4-12 digit
 * pins were stored as a bare salted sha256 and still verify during migration.
 */
export function hashPasscode(passcode: string) {
  const salt = randomBytes(16)
  const derived = scryptSync(passcode.trim(), salt, 32)
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`
}

export async function verifyPasscode(
  passcode: string,
  expectedHash: string | null,
) {
  if (!expectedHash) return true

  const scryptMatch = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(
    expectedHash,
  )
  if (scryptMatch) {
    const derived = await scryptAsync(
      passcode.trim(),
      Buffer.from(scryptMatch[1], 'hex'),
      32,
    )
    const expected = Buffer.from(scryptMatch[2], 'hex')
    return (
      derived.length === expected.length && timingSafeEqual(derived, expected)
    )
  }

  const actual = Buffer.from(
    createHash('sha256')
      .update(`${env.BETTER_AUTH_SECRET}:share-pin:${passcode.trim()}`)
      .digest('hex'),
  )
  const expected = Buffer.from(expectedHash)
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

export async function resolveShare(
  token: string,
  passcode?: string | null,
): Promise<ShareResolution> {
  if (!token || token.length < 10) return { status: 'invalid' }

  const link = (
    await db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.tokenHash, hashToken(token)))
      .limit(1)
  ).at(0)

  if (!link) return { status: 'invalid' }
  if (link.revokedAt) return { status: 'revoked' }
  if (link.expiresAt && link.expiresAt.getTime() < Date.now()) {
    return { status: 'expired' }
  }

  if (link.accessMode === 'pin') {
    if (!passcode) return { status: 'pin_required' }
    if (!(await verifyPasscode(passcode, link.pinHash))) {
      return { status: 'wrong_pin' }
    }
  }

  const project = (
    await db
      .select({
        id: projects.id,
        name: projects.name,
        description: projects.description,
        settings: projects.settings,
      })
      .from(projects)
      .where(eq(projects.id, link.projectId))
      .limit(1)
  ).at(0)

  if (!project) return { status: 'invalid' }
  const bannerKey =
    typeof project.settings.bannerKey === 'string'
      ? project.settings.bannerKey
      : null
  const bannerUrl = bannerKey
    ? await storage.getSignedReadUrl(bannerKey, 60 * 60 * 6)
    : null

  const allowedSheetIds = link.allowedSheetIds?.length
    ? link.allowedSheetIds
    : null
  const sheetRows = await db
    .select({
      id: sheets.id,
      name: sheets.name,
      accentColor: sheets.accentColor,
      sortOrder: sheets.sortOrder,
      isSystem: sheets.isSystem,
    })
    .from(sheets)
    .where(
      allowedSheetIds
        ? and(
            eq(sheets.projectId, link.projectId),
            inArray(sheets.id, allowedSheetIds),
          )
        : eq(sheets.projectId, link.projectId),
    )
    .orderBy(asc(sheets.sortOrder), asc(sheets.createdAt))

  return {
    status: 'ok',
    share: {
      link,
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
        bannerUrl,
      },
      sheets: sheetRows.map((sheet) => ({ ...sheet, count: 0 })),
    },
  }
}

export type AssetFilter = {
  sheetId?: string | null
  allowedSheetIds?: Array<string>
  assetIds?: Array<string>
  from?: string
  to?: string
  status?: Array<'delete' | 'needs_edit' | 'okay' | 'untagged'>
  rating?: Array<number>
  photographer?: Array<string>
  camera?: Array<string>
  bundle?: 'raw_raster' | 'raster' | 'raw' | 'edited'
  annotations?: boolean
  shareLinkId?: string
  favorites?: boolean
  guestToken?: string
}

async function deliverableAssets(projectId: string, filter: AssetFilter = {}) {
  const conditions = [
    eq(assets.projectId, projectId),
    isNull(assets.deletedAt),
    ne(assets.cullStatus, 'delete'),
  ]

  if (filter.sheetId) conditions.push(eq(assets.sheetId, filter.sheetId))
  if (filter.allowedSheetIds) {
    if (filter.allowedSheetIds.length === 0) return []
    conditions.push(inArray(assets.sheetId, filter.allowedSheetIds))
  }
  if (filter.assetIds) {
    if (filter.assetIds.length === 0) return []
    conditions.push(inArray(assets.id, filter.assetIds))
  }
  if (filter.from) {
    conditions.push(
      gte(assets.capturedAt, new Date(`${filter.from}T00:00:00.000Z`)),
    )
  }
  if (filter.to) {
    conditions.push(
      lte(assets.capturedAt, new Date(`${filter.to}T23:59:59.999Z`)),
    )
  }
  if (filter.status?.length) {
    conditions.push(inArray(assets.cullStatus, filter.status))
  }
  if (filter.rating?.length) {
    conditions.push(inArray(assets.rating, filter.rating))
  }
  if (filter.photographer?.length) {
    conditions.push(inArray(assets.photographerUserId, filter.photographer))
  }
  if (filter.camera?.length) {
    conditions.push(inArray(assets.cameraId, filter.camera))
  }
  if (filter.bundle === 'raw_raster') {
    conditions.push(eq(assets.hasRaw, true), eq(assets.hasRaster, true))
  } else if (filter.bundle === 'raster') {
    conditions.push(eq(assets.hasRaster, true))
  } else if (filter.bundle === 'raw') {
    conditions.push(eq(assets.hasRaw, true))
  } else if (filter.bundle === 'edited') {
    conditions.push(eq(assets.hasEdited, true))
  }
  if (filter.annotations) {
    if (!filter.shareLinkId) return []
    conditions.push(
      exists(
        db
          .select({ id: annotations.id })
          .from(annotations)
          .where(
            and(
              eq(annotations.assetId, assets.id),
              eq(annotations.shareLinkId, filter.shareLinkId),
              eq(annotations.resolved, false),
            ),
          ),
      ),
    )
  }
  if (filter.favorites) {
    if (!filter.guestToken) return []
    conditions.push(
      exists(
        db
          .select({ id: favorites.id })
          .from(favorites)
          .where(
            and(
              eq(favorites.assetId, assets.id),
              eq(favorites.guestToken, filter.guestToken),
            ),
          ),
      ),
    )
  }

  return db
    .select({
      id: assets.id,
      displayName: assets.displayName,
      capturedAt: assets.capturedAt,
      width: assets.width,
      height: assets.height,
      sheetName: sheets.name,
    })
    .from(assets)
    .innerJoin(sheets, eq(sheets.id, assets.sheetId))
    .where(and(...conditions))
    .orderBy(asc(assets.capturedAt), asc(assets.displayName))
}

export async function loadGalleryAssets(
  share: ResolvedShare,
  search: AssetSearch,
  guestToken: string,
): Promise<{
  sheets: Array<SheetSummary>
  allCount: number
  members: Array<{ userId: string; name: string }>
  cameras: Array<{ id: string; label: string }>
  assets: Array<SharedGalleryAsset>
}> {
  const allowedSheetIds = share.sheets.map((sheet) => sheet.id)
  const selectedSheetIds =
    search.sheet === 'all' ? allowedSheetIds : [search.sheet]
  if (selectedSheetIds.length === 0) {
    return { sheets: [], allCount: 0, members: [], cameras: [], assets: [] }
  }

  const scopeConditions = [
    eq(assets.projectId, share.project.id),
    isNull(assets.deletedAt),
    ne(assets.cullStatus, 'delete'),
    inArray(assets.sheetId, allowedSheetIds),
  ]
  const visibleConditions = [
    eq(assets.projectId, share.project.id),
    isNull(assets.deletedAt),
    ne(assets.cullStatus, 'delete'),
    inArray(assets.sheetId, selectedSheetIds),
  ]
  const [counts, options] = await Promise.all([
    db
      .select({ sheetId: assets.sheetId, total: count() })
      .from(assets)
      .where(and(...scopeConditions))
      .groupBy(assets.sheetId),
    db
      .select({
        photographerUserId: assets.photographerUserId,
        photographerName: user.name,
        cameraId: assets.cameraId,
        cameraLabel: cameras.label,
      })
      .from(assets)
      .leftJoin(user, eq(user.id, assets.photographerUserId))
      .leftJoin(cameras, eq(cameras.id, assets.cameraId))
      .where(and(...scopeConditions)),
  ])
  const countBySheet = new Map(
    counts.map((row) => [row.sheetId, Number(row.total)] as const),
  )
  const sharedSheets = share.sheets.map((sheet) => ({
    ...sheet,
    count: countBySheet.get(sheet.id) ?? 0,
  }))
  const membersById = new Map<string, string>()
  const camerasById = new Map<string, string>()
  for (const option of options) {
    if (option.photographerUserId && option.photographerName) {
      membersById.set(option.photographerUserId, option.photographerName)
    }
    if (option.cameraId && option.cameraLabel) {
      camerasById.set(option.cameraId, option.cameraLabel)
    }
  }

  const conditions = [
    ...visibleConditions,
    ...(search.from
      ? [gte(assets.capturedAt, new Date(`${search.from}T00:00:00.000Z`))]
      : []),
    ...(search.to
      ? [lte(assets.capturedAt, new Date(`${search.to}T23:59:59.999Z`))]
      : []),
    ...(search.rating?.length ? [inArray(assets.rating, search.rating)] : []),
    ...(search.status?.length
      ? [inArray(assets.cullStatus, search.status)]
      : []),
    ...(search.photographer?.length
      ? [inArray(assets.photographerUserId, search.photographer)]
      : []),
    ...(search.camera?.length ? [inArray(assets.cameraId, search.camera)] : []),
    ...(search.bundle === 'raw_raster'
      ? [eq(assets.hasRaw, true), eq(assets.hasRaster, true)]
      : search.bundle === 'raster'
        ? [eq(assets.hasRaster, true)]
        : search.bundle === 'raw'
          ? [eq(assets.hasRaw, true)]
          : search.bundle === 'edited'
            ? [eq(assets.hasEdited, true)]
            : []),
    ...(search.annotations
      ? [
          exists(
            db
              .select({ id: annotations.id })
              .from(annotations)
              .where(
                and(
                  eq(annotations.assetId, assets.id),
                  eq(annotations.shareLinkId, share.link.id),
                  eq(annotations.resolved, false),
                ),
              ),
          ),
        ]
      : []),
    ...(search.favorites
      ? [
          exists(
            db
              .select({ id: favorites.id })
              .from(favorites)
              .where(
                and(
                  eq(favorites.assetId, assets.id),
                  eq(favorites.guestToken, guestToken),
                ),
              ),
          ),
        ]
      : []),
  ]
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
  if (rows.length === 0) {
    return {
      sheets: sharedSheets,
      allCount: sharedSheets.reduce((total, sheet) => total + sheet.count, 0),
      members: Array.from(membersById, ([userId, name]) => ({ userId, name })),
      cameras: Array.from(camerasById, ([id, label]) => ({ id, label })),
      assets: [],
    }
  }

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

  const [favoriteRows, annotationRows] = await Promise.all([
    share.link.allowFavorites
      ? db
          .select({ assetId: favorites.assetId })
          .from(favorites)
          .where(
            and(
              inArray(
                favorites.assetId,
                rows.map((row) => row.id),
              ),
              eq(favorites.guestToken, guestToken),
            ),
          )
      : Promise.resolve([]),
    share.link.allowAnnotations
      ? db
          .select({
            id: annotations.id,
            assetId: annotations.assetId,
            xPct: annotations.xPct,
            yPct: annotations.yPct,
          })
          .from(annotations)
          .where(
            and(
              eq(annotations.shareLinkId, share.link.id),
              inArray(
                annotations.assetId,
                rows.map((row) => row.id),
              ),
            ),
          )
      : Promise.resolve([]),
  ])
  const favoriteIds = new Set(favoriteRows.map((row) => row.assetId))
  const annotationsByAsset = new Map<
    string,
    Array<{ id: string; xPct: number; yPct: number }>
  >()
  for (const annotation of annotationRows) {
    const list = annotationsByAsset.get(annotation.assetId) ?? []
    list.push({
      id: annotation.id,
      xPct: annotation.xPct,
      yPct: annotation.yPct,
    })
    annotationsByAsset.set(annotation.assetId, list)
  }

  const byAsset = new Map<
    string,
    Array<{ kind: (typeof fileRows)[number]['kind']; s3Key: string }>
  >()
  for (const file of fileRows) {
    const list = byAsset.get(file.assetId) ?? []
    list.push({ kind: file.kind, s3Key: file.s3Key })
    byAsset.set(file.assetId, list)
  }

  const galleryAssets = await Promise.all(
    rows.map(async (row) => {
      const files = byAsset.get(row.id) ?? []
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
        displayName: row.displayName,
        sheetName: row.sheetName,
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
        isFavorite: favoriteIds.has(row.id),
        annotations: annotationsByAsset.get(row.id) ?? [],
      }
    }),
  )
  return {
    sheets: sharedSheets,
    allCount: sharedSheets.reduce((total, sheet) => total + sheet.count, 0),
    members: Array.from(membersById, ([userId, name]) => ({ userId, name })),
    cameras: Array.from(camerasById, ([id, label]) => ({ id, label })),
    assets: galleryAssets,
  }
}

export type ArchiveFormat = 'web' | 'original' | 'everything'

const KIND_PRIORITY: Record<ArchiveFormat, Array<string>> = {
  web: ['preview', 'web', 'thumb'],
  // RAW-only bundles must fall through to the original sensor file; without
  // `raw` in this list a standalone RAW would be silently skipped.
  original: ['edited', 'raster', 'raw', 'preview'],
  everything: ['edited', 'raster', 'raw', 'preview'],
}

export async function buildArchive(input: {
  projectId: string
  projectName: string
  sheetId: string | null
  format: ArchiveFormat
  filter?: Omit<AssetFilter, 'sheetId'>
  allowRaw?: boolean
}) {
  const rows = await deliverableAssets(input.projectId, {
    ...input.filter,
    sheetId: input.sheetId,
  })

  if (
    input.filter?.assetIds &&
    rows.length !== new Set(input.filter.assetIds).size
  ) {
    throw new Error('NO_ASSETS')
  }
  if (rows.length === 0) throw new Error('NO_ASSETS')

  const assetIds = rows.map((row) => row.id)
  const fileRows = await db
    .select({
      assetId: assetFiles.assetId,
      kind: assetFiles.kind,
      s3Key: assetFiles.s3Key,
      originalFilename: assetFiles.originalFilename,
    })
    .from(assetFiles)
    .where(inArray(assetFiles.assetId, assetIds))

  const byAsset = new Map<
    string,
    Array<{
      kind: string
      s3Key: string
      originalFilename: string
    }>
  >()
  for (const file of fileRows) {
    if (!assetIds.includes(file.assetId)) continue
    const list = byAsset.get(file.assetId) ?? []
    list.push(file)
    byAsset.set(file.assetId, list)
  }

  const path = join(tmpdir(), `tailtag-${randomBytes(8).toString('hex')}.zip`)
  const zip = new ZipBuilder(path)
  const used = new Set<string>()

  for (const row of rows) {
    const files = byAsset.get(row.id) ?? []
    const kinds =
      input.allowRaw === false && input.format !== 'web'
        ? ['edited', 'raster', 'preview']
        : KIND_PRIORITY[input.format]
    const chosen = kinds
      .map((kind) => files.find((file) => file.kind === kind))
      .find(Boolean)

    if (!chosen) continue

    const buffer = await storage.getObjectBytes(chosen.s3Key)
    const extension =
      chosen.kind === 'preview' || chosen.kind === 'thumb'
        ? 'webp'
        : (chosen.originalFilename.split('.').pop()?.toLowerCase() ?? 'jpg')

    const name = uniqueZipName(
      used,
      `${safeFolder(row.sheetName)}/${safeFolder(row.displayName)}.${extension}`,
    )
    zip.addBuffer(name, buffer, row.capturedAt ?? new Date())
  }

  const result = zip.close()

  return {
    path,
    files: result.files,
    bytes: result.bytes,
    fileName: `${safeFolder(input.projectName)}.zip`,
  }
}

export function buildShareArchive(input: {
  share: ResolvedShare
  format: 'web' | 'original'
  filter?: Omit<AssetFilter, 'allowedSheetIds'>
}) {
  const allowedSheetIds = input.share.sheets.map((sheet) => sheet.id)
  if (
    input.filter?.sheetId &&
    !allowedSheetIds.includes(input.filter.sheetId)
  ) {
    throw new Error('SHEET_NOT_SHARED')
  }

  return buildArchive({
    projectId: input.share.project.id,
    projectName: input.share.project.name,
    sheetId: input.filter?.sheetId ?? null,
    format: input.format,
    allowRaw: false,
    filter: {
      ...input.filter,
      allowedSheetIds,
    },
  })
}

function safeFolder(value: string) {
  return (
    value
      .normalize('NFKC')
      .replaceAll(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'photos'
  )
}
