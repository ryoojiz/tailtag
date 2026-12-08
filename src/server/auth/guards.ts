import { and, eq } from 'drizzle-orm'
import {
  capabilitiesFromMember,
  emptyCapabilities,
  fullCapabilities,
} from '#/lib/permissions'
import type {
  ProjectCapabilities,
  ProjectCapability,
  ProjectRole,
} from '#/lib/permissions'
import { db } from '../db'
import { projectMembers, projects } from '../db/schema'
import { requireSession } from './session'

export async function requireSessionUser() {
  const session = await requireSession()
  return session.user
}

export type ProjectAccess = {
  user: Awaited<ReturnType<typeof requireSession>>['user']
  project: typeof projects.$inferSelect
  member: typeof projectMembers.$inferSelect | null
  isOwner: boolean
  role: ProjectRole
  capabilities: ProjectCapabilities
}

export async function requireProjectAccess(
  projectId: string,
  capability?: ProjectCapability,
): Promise<ProjectAccess> {
  const session = await requireSession()

  const project = (
    await db.select().from(projects).where(eq(projects.id, projectId)).limit(1)
  ).at(0)

  if (!project) {
    throw new Error('PROJECT_NOT_FOUND')
  }

  const isOwner = project.ownerId === session.user.id

  const member = (
    await db
      .select()
      .from(projectMembers)
      .where(
        and(
          eq(projectMembers.projectId, projectId),
          eq(projectMembers.userId, session.user.id),
        ),
      )
      .limit(1)
  ).at(0)

  if (!isOwner && !member) {
    throw new Error('FORBIDDEN')
  }

  const role: ProjectRole = isOwner ? 'owner' : (member?.role ?? 'viewer')
  const capabilities = isOwner
    ? fullCapabilities()
    : member
      ? capabilitiesFromMember({ ...member, role })
      : emptyCapabilities()

  if (capability && !capabilities[capability]) {
    throw new Error(`FORBIDDEN:${capability}`)
  }

  return {
    user: session.user,
    project,
    member: member ?? null,
    isOwner,
    role,
    capabilities,
  }
}

export async function requireProjectManager(projectId: string) {
  return requireProjectAccess(projectId, 'canManageProject')
}
