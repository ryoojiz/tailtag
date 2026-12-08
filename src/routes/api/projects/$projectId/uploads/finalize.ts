import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requireProjectAccess } from '#/server/auth/guards'
import { ingestStagedUploads } from '#/server/services/upload-intake'

const bodySchema = z.object({
  sheetId: z.string().uuid().optional(),
  files: z
    .array(
      z.object({
        key: z.string().min(1),
        filename: z.string().min(1),
        relativePath: z.string().min(1),
        contentType: z.string().nullable().optional(),
        size: z.number().nonnegative(),
      }),
    )
    .min(1),
})

export const Route = createFileRoute(
  '/api/projects/$projectId/uploads/finalize',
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

        let access: Awaited<ReturnType<typeof requireProjectAccess>>
        try {
          access = await requireProjectAccess(projectId, 'canUpload')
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

        const stagingPrefix = `projects/${projectId}/staging/`
        if (body.files.some((file) => !file.key.startsWith(stagingPrefix))) {
          return Response.json({ error: 'INVALID_UPLOAD_KEY' }, { status: 400 })
        }

        const files = body.files.map((file) => ({
          key: file.key,
          filename: file.filename,
          relativePath: file.relativePath,
          mimeType: file.contentType ?? null,
          size: file.size,
        }))

        try {
          const result = await ingestStagedUploads({
            projectId,
            sheetId: body.sheetId,
            actorUserId: access.user.id,
            files,
          })
          return Response.json(result, { status: 202 })
        } catch (error) {
          return Response.json(
            {
              error:
                error instanceof Error ? error.message : 'PROCESSING_FAILED',
            },
            { status: 500 },
          )
        }
      },
    },
  },
})
