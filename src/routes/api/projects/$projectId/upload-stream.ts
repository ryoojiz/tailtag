import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { storageKeys } from '#/lib/storage-keys'
import { requireProjectAccess } from '#/server/auth/guards'
import { isSupportedUploadName } from '#/lib/files'
import { storage } from '#/server/storage'

function decodeHeader(value: string | null) {
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}

export const Route = createFileRoute('/api/projects/$projectId/upload-stream')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const segments = new URL(request.url).pathname
          .split('/')
          .filter(Boolean)
        const projectId = segments[2]
        if (!projectId || !z.string().uuid().safeParse(projectId).success) {
          return Response.json({ error: 'INVALID_PROJECT_ID' }, { status: 400 })
        }

        try {
          await requireProjectAccess(projectId, 'canUpload')
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UNAUTHORIZED',
            },
            { status: 403 },
          )
        }

        const filename = decodeHeader(request.headers.get('x-tailtag-filename'))
        const relativePath =
          decodeHeader(request.headers.get('x-tailtag-relative-path')) ||
          filename
        const contentType =
          decodeHeader(request.headers.get('x-tailtag-content-type')) ||
          'application/octet-stream'
        const sheetIdRaw = request.headers.get('x-tailtag-sheet-id')
        const sheetId =
          sheetIdRaw && z.string().uuid().safeParse(sheetIdRaw).success
            ? sheetIdRaw
            : undefined
        const contentLength = Number(
          request.headers.get('content-length') ?? '0',
        )

        if (!filename || !isSupportedUploadName(filename)) {
          return Response.json({ error: 'UNSUPPORTED_FILE' }, { status: 400 })
        }
        if (!request.body) {
          return Response.json({ error: 'EMPTY_BODY' }, { status: 400 })
        }

        const uploadId = randomUUID()
        const key = storageKeys.upload(projectId, uploadId, filename)

        try {
          await storage.putObject(
            key,
            Readable.fromWeb(request.body as never),
            contentType,
            contentLength,
          )
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UPLOAD_FAILED',
            },
            { status: 500 },
          )
        }

        return Response.json(
          {
            key,
            uploadId,
            filename,
            relativePath,
            contentType,
            size: Number.isFinite(contentLength) ? contentLength : 0,
            sheetId: sheetId ?? null,
          },
          { status: 201 },
        )
      },
    },
  },
})
