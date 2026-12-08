import { randomUUID } from 'node:crypto'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { storageKeys } from '#/lib/storage-keys'
import { requireProjectAccess } from '#/server/auth/guards'
import { storage } from '#/server/storage'

const bodySchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(200),
  size: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 ** 3),
})
const MULTIPART_THRESHOLD = 64 * 1024 * 1024
const MULTIPART_PART_SIZE = 16 * 1024 * 1024

/**
 * Returns a presigned R2 PUT URL so the browser can stream the file directly to
 * object storage without buffering it through the Node server. Returns
 * DIRECT_UPLOAD_NOT_SUPPORTED for the local driver, which the upload manager
 * falls back to the proxy endpoint for.
 */
export const Route = createFileRoute(
  '/api/projects/$projectId/uploads/staging-url',
)({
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

        let body: z.infer<typeof bodySchema>
        try {
          body = bodySchema.parse(await request.json())
        } catch {
          return Response.json({ error: 'INVALID_BODY' }, { status: 400 })
        }

        const key = storageKeys.upload(projectId, randomUUID(), body.fileName)
        if (storage.driver === 'r2' && body.size >= MULTIPART_THRESHOLD) {
          const multipart = await storage.createMultipartUpload(
            key,
            body.contentType,
          )
          return Response.json({
            key,
            uploadId: multipart.uploadId,
            partSize: MULTIPART_PART_SIZE,
          })
        }

        const url = await storage.getSignedUploadUrl(
          key,
          body.contentType,
          3600,
        )

        if (!url) {
          return Response.json(
            { error: 'DIRECT_UPLOAD_NOT_SUPPORTED' },
            { status: 400 },
          )
        }

        return Response.json({
          url,
          key,
          method: 'PUT',
          headers: { 'Content-Type': body.contentType },
        })
      },
    },
  },
})
