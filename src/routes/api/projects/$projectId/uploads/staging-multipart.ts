import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requireProjectAccess } from '#/server/auth/guards'
import { storage } from '#/server/storage'

const bodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('sign'),
    key: z.string().min(1).max(1024),
    uploadId: z.string().min(1).max(1024),
    partNumber: z.number().int().min(1).max(10_000),
  }),
  z.object({
    action: z.literal('complete'),
    key: z.string().min(1).max(1024),
    uploadId: z.string().min(1).max(1024),
    parts: z
      .array(
        z.object({
          partNumber: z.number().int().min(1).max(10_000),
          etag: z.string().min(1).max(256),
        }),
      )
      .min(1)
      .max(10_000),
  }),
  z.object({
    action: z.literal('abort'),
    key: z.string().min(1).max(1024),
    uploadId: z.string().min(1).max(1024),
  }),
])

export const Route = createFileRoute(
  '/api/projects/$projectId/uploads/staging-multipart',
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

        if (!body.key.startsWith(`projects/${projectId}/staging/`)) {
          return Response.json({ error: 'INVALID_UPLOAD_KEY' }, { status: 400 })
        }

        if (storage.driver !== 'r2') {
          return Response.json(
            { error: 'MULTIPART_NOT_SUPPORTED' },
            { status: 400 },
          )
        }

        if (body.action === 'sign') {
          const url = await storage.getSignedPartUploadUrl(
            body.key,
            body.uploadId,
            body.partNumber,
            3600,
          )
          return Response.json({ url })
        }

        if (body.action === 'complete') {
          await storage.completeMultipartUpload(
            body.key,
            body.uploadId,
            body.parts.map((part) => ({
              partNumber: part.partNumber,
              etag: part.etag,
            })),
          )
          return Response.json({ ok: true })
        }

        await storage.abortMultipartUpload(body.key, body.uploadId)
        return Response.json({ ok: true })
      },
    },
  },
})
