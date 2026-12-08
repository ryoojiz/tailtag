import { eq } from 'drizzle-orm'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { SessionUser } from '#/lib/types'
import { requireSessionUser } from '../auth/guards'
import { db } from '../db'
import { user } from '../db/schema'

export const updateUserSettings = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      name: z.string().trim().min(1).max(80).optional(),
      defaultCullMode: z.enum(['stars', 'status']).optional(),
    }),
  )
  .handler(async ({ data }): Promise<SessionUser> => {
    const sessionUser = await requireSessionUser()

    await db
      .update(user)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.defaultCullMode !== undefined
          ? { defaultCullMode: data.defaultCullMode }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(user.id, sessionUser.id))

    const row = (
      await db.select().from(user).where(eq(user.id, sessionUser.id)).limit(1)
    ).at(0)
    if (!row) throw new Error('USER_NOT_FOUND')

    return {
      id: row.id,
      name: row.name,
      email: row.email,
      image: row.image,
      defaultCullMode: row.defaultCullMode === 'status' ? 'status' : 'stars',
      globalRole: row.globalRole,
    }
  })
