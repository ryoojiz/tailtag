import { createReadStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requireProjectAccess } from '#/server/auth/guards'
import { logActivity } from '#/server/services/activity'
import type { ArchiveFormat, AssetFilter } from '#/server/services/share'
import { buildArchive } from '#/server/services/share'

const formatSchema = z.enum(['web', 'original', 'everything'])
const statusSchema = z.enum(['delete', 'needs_edit', 'okay', 'untagged'])

function listParam(value: string | null) {
  if (!value) return undefined
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  return items.length > 0 ? items : undefined
}

export const Route = createFileRoute('/api/projects/$projectId/download')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const segments = url.pathname.split('/').filter(Boolean)
        const projectId = segments.at(-2)

        if (!projectId || !z.string().uuid().safeParse(projectId).success) {
          return Response.json({ error: 'INVALID_PROJECT_ID' }, { status: 400 })
        }

        const parsedFormat = formatSchema.safeParse(
          url.searchParams.get('format'),
        )
        const format: ArchiveFormat = parsedFormat.success
          ? parsedFormat.data
          : 'original'

        try {
          const access = await requireProjectAccess(
            projectId,
            format === 'everything' ? 'canDownloadRaw' : 'canDownloadRaster',
          )

          const sheetParam = url.searchParams.get('sheet')
          const sheetId =
            sheetParam && z.string().uuid().safeParse(sheetParam).success
              ? sheetParam
              : null

          const status = listParam(url.searchParams.get('status'))
            ?.map((value) => statusSchema.safeParse(value))
            .map((result) => (result.success ? result.data : null))
            .filter((value): value is NonNullable<typeof value> =>
              Boolean(value),
            )

          const rating = listParam(url.searchParams.get('rating'))
            ?.map(Number)
            .filter((value) => Number.isInteger(value) && value >= 1)

          const bundleParam = url.searchParams.get('bundle')
          const bundle = z
            .enum(['raw_raster', 'raster', 'raw', 'edited'])
            .safeParse(bundleParam ?? undefined)
          const assetIdsPresent = url.searchParams.has('assetIds')
          const assetIdsParam = url.searchParams.get('assetIds') ?? ''
          const parsedAssetIds = assetIdsPresent
            ? z
                .array(z.string().uuid())
                .min(1)
                .max(500)
                .safeParse(assetIdsParam.split(',').map((id) => id.trim()))
            : null
          if (parsedAssetIds && !parsedAssetIds.success) {
            return Response.json(
              { error: 'INVALID_ASSET_IDS' },
              { status: 400 },
            )
          }

          const filter: Omit<AssetFilter, 'sheetId'> = {
            assetIds: parsedAssetIds?.success
              ? Array.from(new Set(parsedAssetIds.data))
              : undefined,
            status: status && status.length > 0 ? status : undefined,
            rating: rating && rating.length > 0 ? rating : undefined,
            photographer: listParam(url.searchParams.get('photographer')),
            camera: listParam(url.searchParams.get('camera')),
            bundle: bundle.success ? bundle.data : undefined,
          }

          const archive = await buildArchive({
            projectId,
            projectName: access.project.name,
            sheetId,
            format,
            allowRaw: access.capabilities.canDownloadRaw,
            filter,
          })

          await logActivity({
            projectId,
            actorUserId: access.user.id,
            action: 'project.downloaded',
            targetType: 'project',
            targetId: projectId,
            metadata: {
              format,
              sheetId,
              filter,
              files: archive.files,
              bytes: archive.bytes,
            },
          })

          const stream = createReadStream(archive.path)
          stream.on('close', () => {
            void rm(archive.path, { force: true })
          })

          return new Response(Readable.toWeb(stream) as ReadableStream, {
            headers: {
              'content-type': 'application/zip',
              'content-length': String(archive.bytes),
              'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(archive.fileName)}`,
              'cache-control': 'no-store',
            },
          })
        } catch (error) {
          const message =
            error instanceof Error ? error.message : 'DOWNLOAD_FAILED'
          if (message.startsWith('FORBIDDEN')) {
            return Response.json({ error: message }, { status: 403 })
          }
          if (message === 'UNAUTHORIZED') {
            return Response.json({ error: message }, { status: 401 })
          }
          if (message === 'NO_ASSETS') {
            return Response.json({ error: message }, { status: 404 })
          }
          return Response.json({ error: message }, { status: 500 })
        }
      },
    },
  },
})
