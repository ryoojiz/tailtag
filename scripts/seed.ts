import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { hashPassword } from 'better-auth/crypto'
import { db, sqlClient } from '../src/server/db'
import {
  account,
  cameras,
  projectMembers,
  projects,
  sheets,
  user,
} from '../src/server/db/schema'

const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'tailtag-demo-123'
const OWNER_EMAIL = process.env.SEED_OWNER_EMAIL ?? 'demo@tailtag.local'
const PHOTOGRAPHER_EMAIL =
  process.env.SEED_PHOTOGRAPHER_EMAIL ?? 'photographer@tailtag.local'
const PROJECT_NAME = process.env.SEED_PROJECT_NAME ?? 'Aurora Wedding'

type SeededUser = {
  id: string
  name: string
  email: string
}

async function ensureUser(input: {
  name: string
  email: string
  globalRole: 'admin' | 'member'
}): Promise<SeededUser> {
  const existing = (
    await db.select().from(user).where(eq(user.email, input.email)).limit(1)
  ).at(0)

  if (existing) {
    console.log(`User already exists: ${input.email}`)
    return { id: existing.id, name: existing.name, email: existing.email }
  }

  const userId = randomUUID()
  const passwordHash = await hashPassword(DEMO_PASSWORD)

  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id: userId,
      name: input.name,
      email: input.email,
      emailVerified: true,
      globalRole: input.globalRole,
    })

    await tx.insert(account).values({
      id: randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
    })
  })

  console.log(`Created user: ${input.email}`)
  return { id: userId, name: input.name, email: input.email }
}

async function ensureProject(ownerId: string) {
  const existing = (
    await db
      .select()
      .from(projects)
      .where(eq(projects.ownerId, ownerId))
      .limit(20)
  ).find((project) => project.name === PROJECT_NAME)

  if (existing) {
    console.log(`Project already exists: ${PROJECT_NAME}`)
    return existing.id
  }

  const projectId = await db.transaction(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({
        name: PROJECT_NAME,
        description:
          'Demo wedding gallery showing sheets, camera credits, and collaborator scopes.',
        ownerId,
      })
      .returning({ id: projects.id })

    await tx.insert(projectMembers).values({
      projectId: project.id,
      userId: ownerId,
      role: 'owner',
      canUpload: true,
      canDeleteAny: true,
      canTag: true,
      canDownloadRaw: true,
      canDownloadRaster: true,
      canManageLinks: true,
      canManageProject: true,
    })

    await tx.insert(sheets).values([
      {
        projectId: project.id,
        name: 'Unfiled',
        sortOrder: -1,
        isSystem: true,
        createdBy: ownerId,
      },
      {
        projectId: project.id,
        name: 'Ceremony',
        sortOrder: 1000,
        accentColor: '#f97316',
        createdBy: ownerId,
      },
      {
        projectId: project.id,
        name: 'Reception',
        sortOrder: 2000,
        accentColor: '#8b5cf6',
        createdBy: ownerId,
      },
      {
        projectId: project.id,
        name: 'Portraits',
        sortOrder: 3000,
        accentColor: '#10b981',
        createdBy: ownerId,
      },
    ])

    return project.id
  })

  console.log(`Created project: ${PROJECT_NAME}`)
  return projectId
}

async function ensurePhotographerMembership(
  projectId: string,
  userId: string,
  invitedBy: string,
) {
  await db
    .insert(projectMembers)
    .values({
      projectId,
      userId,
      role: 'photographer',
      canUpload: true,
      canDeleteAny: false,
      canTag: true,
      canDownloadRaw: false,
      canDownloadRaster: true,
      canManageLinks: false,
      canManageProject: false,
      invitedBy,
    })
    .onConflictDoNothing()
}

async function ensureCameras(
  projectId: string,
  ownerId: string,
  photographerId: string,
) {
  const existing = await db
    .select({ id: cameras.id })
    .from(cameras)
    .where(eq(cameras.projectId, projectId))

  if (existing.length > 0) {
    console.log('Cameras already mapped')
    return
  }

  await db.insert(cameras).values([
    {
      projectId,
      label: `${PROJECT_NAME} — Main body`,
      make: 'SONY',
      model: 'ILCE-7M4',
      serialNumber: 'DEMO-SONY-A7IV-001',
      linkedUserId: ownerId,
      clockOffsetSeconds: 0,
      createdBy: ownerId,
    },
    {
      projectId,
      label: 'Second shooter — Backup',
      make: 'FUJIFILM',
      model: 'X-T5',
      serialNumber: 'DEMO-FUJI-XT5-001',
      linkedUserId: photographerId,
      clockOffsetSeconds: -90,
      createdBy: ownerId,
    },
  ])

  console.log('Mapped 2 demo cameras')
}

async function main() {
  const owner = await ensureUser({
    name: 'Demo Owner',
    email: OWNER_EMAIL,
    globalRole: 'admin',
  })
  const photographer = await ensureUser({
    name: 'Avery Photographer',
    email: PHOTOGRAPHER_EMAIL,
    globalRole: 'member',
  })

  const projectId = await ensureProject(owner.id)
  await ensurePhotographerMembership(projectId, photographer.id, owner.id)
  await ensureCameras(projectId, owner.id, photographer.id)

  console.log('\nSeed complete.')
  console.log(`  Project: ${PROJECT_NAME} (${projectId})`)
  console.log(`  Owner login: ${OWNER_EMAIL} / ${DEMO_PASSWORD}`)
  console.log(`  Photographer login: ${PHOTOGRAPHER_EMAIL} / ${DEMO_PASSWORD}`)
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await sqlClient.end()
  })
