import { Readable } from 'node:stream'
import { eq } from 'drizzle-orm'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { storageKeys } from '#/lib/storage-keys'
import { requireSessionUser } from '#/server/auth/guards'
import { db } from '#/server/db'
import { user } from '#/server/db/schema'
import {
  isSupportedImage,
  MAX_IMAGE_BYTES,
  normalizeImage,
} from '#/server/services/images'
import { storage } from '#/server/storage'

/**
 * Avatars are stored under a stable per-user key and served through this
 * route. A signed object URL cannot be persisted in `user.image` because R2
 * presignatures expire, so a cache-busted proxy path is used instead.
 */
export const Route = createFileRoute('/api/user/avatar')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const userId = url.searchParams.get('userId')
        if (!userId || !z.string().uuid().safeParse(userId).success) {
          return new Response('Bad request', { status: 400 })
        }

        const key = storageKeys.avatar(userId)
        const info = await storage.headObject(key)
        if (!info) return new Response('Not found', { status: 404 })

        const stream = await storage.getObjectStream(key)
        return new Response(Readable.toWeb(stream) as ReadableStream, {
          headers: {
            'Content-Type': 'image/webp',
            'Content-Length': String(info.size),
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        })
      },

      POST: async ({ request }) => {
        let sessionUser: Awaited<ReturnType<typeof requireSessionUser>>
        try {
          sessionUser = await requireSessionUser()
        } catch {
          return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 })
        }

        const formData = await request.formData()
        const file = formData.get('file')
        if (!(file instanceof File) || !isSupportedImage(file.type)) {
          return Response.json({ error: 'UNSUPPORTED_IMAGE' }, { status: 400 })
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return Response.json({ error: 'IMAGE_TOO_LARGE' }, { status: 413 })
        }

        const zoomRaw = Number(formData.get('zoom') ?? 1)
        const zoom = Number.isFinite(zoomRaw) ? zoomRaw : 1

        try {
          const normalized = await normalizeImage(
            Buffer.from(await file.arrayBuffer()),
            'avatar',
            zoom,
          )
          const key = storageKeys.avatar(sessionUser.id)
          await storage.putObject(key, normalized, 'image/webp')
          const image = `/api/user/avatar?userId=${encodeURIComponent(sessionUser.id)}&v=${Date.now()}`
          await db
            .update(user)
            .set({ image, updatedAt: new Date() })
            .where(eq(user.id, sessionUser.id))
          return Response.json({ image })
        } catch (error) {
          return Response.json(
            {
              error: error instanceof Error ? error.message : 'UPLOAD_FAILED',
            },
            { status: 500 },
          )
        }
      },

      DELETE: async () => {
        let sessionUser: Awaited<ReturnType<typeof requireSessionUser>>
        try {
          sessionUser = await requireSessionUser()
        } catch {
          return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 })
        }

        await storage.deleteObject(storageKeys.avatar(sessionUser.id))
        await db
          .update(user)
          .set({ image: null, updatedAt: new Date() })
          .where(eq(user.id, sessionUser.id))
        return Response.json({ image: null })
      },
    },
  },
})
