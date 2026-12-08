import { Readable } from 'node:stream'
import { createFileRoute } from '@tanstack/react-router'
import {
  inferContentType,
  storage,
  verifyStorageReadSignature,
} from '#/server/storage'

export const Route = createFileRoute('/api/storage/object')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const key = url.searchParams.get('key')
        const expires = Number(url.searchParams.get('expires'))
        const signature = url.searchParams.get('sig')
        const downloadName = url.searchParams.get('name')

        if (!key || !signature || !Number.isFinite(expires)) {
          return new Response('Bad request', { status: 400 })
        }

        if (!verifyStorageReadSignature(key, expires, signature)) {
          return new Response('Forbidden', { status: 403 })
        }

        const info = await storage.headObject(key)
        if (!info) return new Response('Not found', { status: 404 })

        const nodeStream = await storage.getObjectStream(key)
        const webStream = Readable.toWeb(nodeStream) as ReadableStream

        const headers = new Headers({
          'Content-Type': inferContentType(key),
          'Content-Length': String(info.size),
          'Cache-Control': 'private, max-age=3600',
        })

        if (downloadName) {
          headers.set(
            'Content-Disposition',
            `attachment; filename="${downloadName.replace(/["\r\n]/g, '')}"`,
          )
        }

        return new Response(webStream, { headers })
      },
    },
  },
})
