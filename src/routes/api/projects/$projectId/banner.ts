import { eq } from 'drizzle-orm'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { requireProjectAccess } from '#/server/auth/guards'
import { db } from '#/server/db'
import { projects } from '#/server/db/schema'
import { storageKeys } from '#/lib/storage-keys'
import { logActivity } from '#/server/services/activity'
import {
  isSupportedImage,
  MAX_IMAGE_BYTES,
  normalizeImage,
} from '#/server/services/images'
import { storage } from '#/server/storage'

function projectIdFrom(request: Request) {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean)
  const projectId = segments.at(-2)
  return projectId && z.string().uuid().safeParse(projectId).success
    ? projectId
    : null
}

export const Route = createFileRoute('/api/projects/$projectId/banner')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const projectId = projectIdFrom(request)
        if (!projectId) {
          return Response.json({ error: 'INVALID_PROJECT_ID' }, { status: 400 })
        }

        let access: Awaited<ReturnType<typeof requireProjectAccess>>
        try {
          access = await requireProjectAccess(projectId, 'canManageProject')
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UNAUTHORIZED',
            },
            { status: 403 },
          )
        }

        if (access.role !== 'owner' && access.role !== 'admin') {
          return Response.json({ error: 'FORBIDDEN' }, { status: 403 })
        }

        const formData = await request.formData()
        const file = formData.get('file')
        if (!(file instanceof File) || !isSupportedImage(file.type)) {
          return Response.json({ error: 'UNSUPPORTED_IMAGE' }, { status: 400 })
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return Response.json({ error: 'IMAGE_TOO_LARGE' }, { status: 413 })
        }

        try {
          const normalized = await normalizeImage(
            Buffer.from(await file.arrayBuffer()),
            'banner',
          )
          const key = storageKeys.banner(projectId)
          await storage.putObject(key, normalized, 'image/webp')
          await db
            .update(projects)
            .set({
              settings: { ...access.project.settings, bannerKey: key },
              updatedAt: new Date(),
            })
            .where(eq(projects.id, projectId))
          await logActivity({
            projectId,
            actorUserId: access.user.id,
            action: 'project.updated',
            targetType: 'project',
            targetId: projectId,
            metadata: { banner: true },
          })
          return Response.json({ ok: true })
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UPLOAD_FAILED',
            },
            { status: 500 },
          )
        }
      },

      DELETE: async ({ request }) => {
        const projectId = projectIdFrom(request)
        if (!projectId) {
          return Response.json({ error: 'INVALID_PROJECT_ID' }, { status: 400 })
        }

        let access: Awaited<ReturnType<typeof requireProjectAccess>>
        try {
          access = await requireProjectAccess(projectId, 'canManageProject')
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UNAUTHORIZED',
            },
            { status: 403 },
          )
        }

        if (access.role !== 'owner' && access.role !== 'admin') {
          return Response.json({ error: 'FORBIDDEN' }, { status: 403 })
        }

        const settings = { ...access.project.settings }
        delete settings.bannerKey
        await storage.deleteObject(storageKeys.banner(projectId))
        await db
          .update(projects)
          .set({ settings, updatedAt: new Date() })
          .where(eq(projects.id, projectId))
        await logActivity({
          projectId,
          actorUserId: access.user.id,
          action: 'project.updated',
          targetType: 'project',
          targetId: projectId,
          metadata: { banner: false },
        })
        return Response.json({ ok: true })
      },
    },
  },
})
