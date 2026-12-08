import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requireProjectAccess } from '#/server/auth/guards'
import { ingestFiles } from '#/server/services/ingest'
import type { IngestFile } from '#/server/services/ingest'

export const Route = createFileRoute('/api/projects/$projectId/upload')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const pathname = new URL(request.url).pathname
        const segments = pathname.split('/').filter(Boolean)
        const projectId = segments.at(-2)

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

        const formData = await request.formData()
        const files = formData
          .getAll('files')
          .filter((value): value is File => value instanceof File)

        if (files.length === 0) {
          return Response.json({ error: 'NO_FILES' }, { status: 400 })
        }

        let relativePaths: Array<string> = []
        const rawPaths = formData.get('relativePaths')
        if (typeof rawPaths === 'string') {
          try {
            const parsed = z.array(z.string()).safeParse(JSON.parse(rawPaths))
            if (parsed.success) relativePaths = parsed.data
          } catch {
            relativePaths = []
          }
        }

        const sheetIdRaw = formData.get('sheetId')
        const sheetId =
          typeof sheetIdRaw === 'string' &&
          z.string().uuid().safeParse(sheetIdRaw).success
            ? sheetIdRaw
            : undefined

        const ingestFilesPayload: Array<IngestFile> = await Promise.all(
          files.map(async (file, index) => ({
            buffer: Buffer.from(await file.arrayBuffer()),
            filename: file.name,
            relativePath: relativePaths[index] || file.name,
            mimeType: file.type || null,
          })),
        )

        try {
          const summary = await ingestFiles({
            projectId,
            sheetId,
            actorUserId: access.user.id,
            files: ingestFilesPayload,
          })

          return Response.json(summary)
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UPLOAD_FAILED',
            },
            { status: 500 },
          )
        }
      },
    },
  },
})
