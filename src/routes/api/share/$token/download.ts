import { createReadStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { assetSearchSchema } from '#/lib/search'
import { logActivity } from '#/server/services/activity'
import { buildShareArchive, resolveShare } from '#/server/services/share'

const formatSchema = z.enum(['web', 'original'])

const tokenFromPath = (pathname: string) =>
  pathname.split('/').filter(Boolean).at(-2) ?? ''

function resolutionResponse(
  resolution: Awaited<ReturnType<typeof resolveShare>>,
) {
  if (resolution.status === 'ok') return null

  switch (resolution.status) {
    case 'pin_required':
      return Response.json({ code: 'PASSCODE_REQUIRED' }, { status: 401 })
    case 'wrong_pin':
      return Response.json({ code: 'WRONG_PASSCODE' }, { status: 403 })
    case 'expired':
      return Response.json({ code: 'GALLERY_EXPIRED' }, { status: 404 })
    case 'revoked':
      return Response.json({ code: 'GALLERY_REVOKED' }, { status: 404 })
    default:
      return Response.json({ code: 'GALLERY_NOT_FOUND' }, { status: 404 })
  }
}

async function serveArchive(
  token: string,
  passcode: string | null,
  format: 'web' | 'original',
  search: z.infer<typeof assetSearchSchema> & { assetIds?: Array<string> },
  guestToken: string | undefined,
) {
  const resolution = await resolveShare(token, passcode)
  const denied = resolutionResponse(resolution)
  if (denied) return denied
  if (resolution.status !== 'ok') {
    return Response.json({ code: 'GALLERY_NOT_FOUND' }, { status: 404 })
  }

  const { share } = resolution
  if (!share.link.allowDownload) {
    return Response.json({ code: 'DOWNLOAD_DISABLED' }, { status: 403 })
  }
  if (
    search.sheet !== 'all' &&
    !share.sheets.some((sheet) => sheet.id === search.sheet)
  ) {
    return Response.json({ code: 'SHEET_NOT_SHARED' }, { status: 403 })
  }
  if (
    (search.favorites &&
      (!share.link.allowFavorites ||
        !guestToken ||
        guestToken.length < 16 ||
        guestToken.length > 128)) ||
    (search.annotations && !share.link.allowAnnotations)
  ) {
    return Response.json({ code: 'SHARE_FILTER_NOT_ALLOWED' }, { status: 403 })
  }

  try {
    const archive = await buildShareArchive({
      share,
      format,
      filter: {
        sheetId: search.sheet === 'all' ? null : search.sheet,
        from: search.from,
        to: search.to,
        status: search.status,
        rating: search.rating,
        photographer: search.photographer,
        camera: search.camera,
        bundle: search.bundle,
        annotations: search.annotations,
        favorites: search.favorites,
        guestToken,
        shareLinkId: share.link.id,
        assetIds: search.assetIds,
      },
    })

    await logActivity({
      projectId: share.project.id,
      action: 'share.downloaded',
      targetType: 'share_link',
      targetId: share.link.id,
      metadata: { format, files: archive.files, bytes: archive.bytes },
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
        pragma: 'no-cache',
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'DOWNLOAD_FAILED'
    const status = message === 'NO_ASSETS' ? 404 : 500
    return Response.json({ code: message }, { status })
  }
}

export const Route = createFileRoute('/api/share/$token/download')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const parsedFormat = formatSchema.safeParse(
          url.searchParams.get('format') ?? 'original',
        )
        const searchParams = new URLSearchParams(url.searchParams)
        searchParams.delete('format')
        const parsedAssetIds = searchParams.has('assetIds')
          ? z
              .array(z.string().uuid())
              .min(1)
              .max(500)
              .safeParse(
                (searchParams.get('assetIds') ?? '')
                  .split(',')
                  .map((id) => id.trim()),
              )
          : null
        searchParams.delete('assetIds')
        const parsedSearch = assetSearchSchema.safeParse(
          Object.fromEntries(searchParams),
        )
        if (
          !parsedFormat.success ||
          !parsedSearch.success ||
          (parsedAssetIds && !parsedAssetIds.success)
        ) {
          return Response.json(
            { code: 'INVALID_DOWNLOAD_FILTER' },
            { status: 400 },
          )
        }
        return serveArchive(
          tokenFromPath(url.pathname),
          null,
          parsedFormat.data,
          {
            ...parsedSearch.data,
            assetIds: parsedAssetIds?.success
              ? Array.from(new Set(parsedAssetIds.data))
              : undefined,
          },
          url.searchParams.get('guestToken') ?? undefined,
        )
      },
      POST: async ({ request }) => {
        const url = new URL(request.url)
        const token = tokenFromPath(url.pathname)

        let passcode: string | null = null
        try {
          const body = (await request.json()) as unknown
          if (typeof body === 'object' && body !== null) {
            const candidate = (body as { passcode?: unknown }).passcode
            if (typeof candidate === 'string') passcode = candidate
          }
        } catch {
          passcode = null
        }

        const parsedFormat = formatSchema.safeParse(
          url.searchParams.get('format') ?? 'original',
        )
        const searchParams = new URLSearchParams(url.searchParams)
        searchParams.delete('format')
        const parsedAssetIds = searchParams.has('assetIds')
          ? z
              .array(z.string().uuid())
              .min(1)
              .max(500)
              .safeParse(
                (searchParams.get('assetIds') ?? '')
                  .split(',')
                  .map((id) => id.trim()),
              )
          : null
        searchParams.delete('assetIds')
        const parsedSearch = assetSearchSchema.safeParse(
          Object.fromEntries(searchParams),
        )
        if (
          !parsedFormat.success ||
          !parsedSearch.success ||
          (parsedAssetIds && !parsedAssetIds.success)
        ) {
          return Response.json(
            { code: 'INVALID_DOWNLOAD_FILTER' },
            { status: 400 },
          )
        }
        return serveArchive(
          token,
          passcode && passcode.length > 0 ? passcode : null,
          parsedFormat.data,
          {
            ...parsedSearch.data,
            assetIds: parsedAssetIds?.success
              ? Array.from(new Set(parsedAssetIds.data))
              : undefined,
          },
          url.searchParams.get('guestToken') ?? undefined,
        )
      },
    },
  },
})
