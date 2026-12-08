import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requireProjectAccess } from '#/server/auth/guards'
import { storage } from '#/server/storage'

const bodySchema = z.object({
  key: z.string().min(1).max(1024),
  uploadId: z.string().min(1).max(1024).optional(),
})

/** Aborts a staged upload and removes its partial object from storage. */
export const Route = createFileRoute(
  '/api/projects/$projectId/uploads/staging-cancel',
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

        const prefix = `projects/${projectId}/staging/`
        if (!body.key.startsWith(prefix)) {
          return Response.json({ error: 'INVALID_UPLOAD_KEY' }, { status: 400 })
        }

        if (
          body.uploadId &&
          storage.driver === 'r2' &&
          !(await storage.headObject(body.key))
        ) {
          await storage.abortMultipartUpload(body.key, body.uploadId)
        }
        await storage.deleteObject(body.key)
        return Response.json({ ok: true })
      },
    },
  },
})
