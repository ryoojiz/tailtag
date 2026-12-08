import { createServerFn } from '@tanstack/react-start'
import type { SessionUser } from '#/lib/types'
import { readSession } from '../auth/session'

export const fetchSession = createServerFn({ method: 'GET' }).handler(
  async () => {
    const session = await readSession()
    if (!session) return null

    const user = session.user as typeof session.user & {
      globalRole?: 'admin' | 'member'
      defaultCullMode?: 'stars' | 'status'
    }
    const result: SessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      defaultCullMode: user.defaultCullMode ?? 'stars',
      globalRole: user.globalRole ?? 'member',
    }

    return result
  },
)
