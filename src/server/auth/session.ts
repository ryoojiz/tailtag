import { getRequest } from '@tanstack/react-start/server'
import { auth } from '../auth'

export async function readSession() {
  const request = getRequest()
  return auth.api.getSession({ headers: request.headers })
}

export async function requireSession() {
  const session = await readSession()

  if (!session) {
    throw new Error('UNAUTHORIZED')
  }

  return session
}

export type AuthSession = Awaited<ReturnType<typeof readSession>>
export type AuthUser = NonNullable<AuthSession>['user']
