import { and, eq } from 'drizzle-orm'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { CameraMapping } from '#/lib/types'
import { db } from '../db'
import { projectMembers, projects, cameras } from '../db/schema/projects'
import { user } from '../db/schema/auth'
import { requireProjectAccess } from '../auth/guards'
import { logActivity } from '../services/activity'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : null))

const cameraInput = z.object({
  projectId: z.string().uuid(),
  cameraId: z.string().uuid().optional(),
  label: z.string().trim().min(1, 'Label is required').max(80),
  make: optionalText(80),
  model: optionalText(120),
  serialNumber: optionalText(120),
  linkedUserId: z
    .string()
    .optional()
    .transform((value) => (value ? value : null)),
  clockOffsetSeconds: z.number().int().min(-86400).max(86400),
})

async function assertLinkedMember(
  projectId: string,
  linkedUserId: string | null,
) {
  if (!linkedUserId) return

  const project = (
    await db
      .select({ ownerId: projects.ownerId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1)
  ).at(0)

  if (project?.ownerId === linkedUserId) return

  const member = (
    await db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(
        and(
          eq(projectMembers.projectId, projectId),
          eq(projectMembers.userId, linkedUserId),
        ),
      )
      .limit(1)
  ).at(0)

  if (!member) throw new Error('LINKED_USER_NOT_MEMBER')
}

export const listCameras = createServerFn({ method: 'GET' })
  .validator(z.object({ projectId: z.string().uuid() }))
  .handler(async ({ data }): Promise<Array<CameraMapping>> => {
    await requireProjectAccess(data.projectId)

    const rows = await db
      .select({
        id: cameras.id,
        label: cameras.label,
        make: cameras.make,
        model: cameras.model,
        serialNumber: cameras.serialNumber,
        linkedUserId: cameras.linkedUserId,
        clockOffsetSeconds: cameras.clockOffsetSeconds,
        createdAt: cameras.createdAt,
        linkedUserName: user.name,
      })
      .from(cameras)
      .leftJoin(user, eq(user.id, cameras.linkedUserId))
      .where(eq(cameras.projectId, data.projectId))
      .orderBy(cameras.createdAt)

    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      make: row.make,
      model: row.model,
      serialNumber: row.serialNumber,
      linkedUserId: row.linkedUserId,
      linkedUserName: row.linkedUserName,
      clockOffsetSeconds: row.clockOffsetSeconds,
      createdAt: row.createdAt.toISOString(),
    }))
  })

export const saveCamera = createServerFn({ method: 'POST' })
  .validator(cameraInput)
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )
    await assertLinkedMember(data.projectId, data.linkedUserId)

    try {
      if (data.cameraId) {
        const existing = (
          await db
            .select({ id: cameras.id })
            .from(cameras)
            .where(
              and(
                eq(cameras.id, data.cameraId),
                eq(cameras.projectId, data.projectId),
              ),
            )
            .limit(1)
        ).at(0)

        if (!existing) throw new Error('CAMERA_NOT_FOUND')

        await db
          .update(cameras)
          .set({
            label: data.label,
            make: data.make,
            model: data.model,
            serialNumber: data.serialNumber,
            linkedUserId: data.linkedUserId,
            clockOffsetSeconds: data.clockOffsetSeconds,
            updatedAt: new Date(),
          })
          .where(eq(cameras.id, data.cameraId))

        await logActivity({
          projectId: data.projectId,
          actorUserId: access.user.id,
          action: 'camera.updated',
          targetType: 'camera',
          targetId: data.cameraId,
          metadata: {
            label: data.label,
            clockOffsetSeconds: data.clockOffsetSeconds,
          },
        })

        return { id: data.cameraId }
      }

      const [created] = await db
        .insert(cameras)
        .values({
          projectId: data.projectId,
          label: data.label,
          make: data.make,
          model: data.model,
          serialNumber: data.serialNumber,
          linkedUserId: data.linkedUserId,
          clockOffsetSeconds: data.clockOffsetSeconds,
          createdBy: access.user.id,
        })
        .returning({ id: cameras.id })

      await logActivity({
        projectId: data.projectId,
        actorUserId: access.user.id,
        action: 'camera.created',
        targetType: 'camera',
        targetId: created.id,
        metadata: {
          label: data.label,
          clockOffsetSeconds: data.clockOffsetSeconds,
        },
      })

      return { id: created.id }
    } catch (error) {
      if (error instanceof Error && error.message.includes('duplicate key')) {
        throw new Error('CAMERA_SERIAL_TAKEN')
      }
      const code = (error as { code?: string }).code
      if (code === '23505') throw new Error('CAMERA_SERIAL_TAKEN')
      throw error
    }
  })

export const deleteCamera = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string().uuid(),
      cameraId: z.string().uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const access = await requireProjectAccess(
      data.projectId,
      'canManageProject',
    )

    await db
      .delete(cameras)
      .where(
        and(
          eq(cameras.id, data.cameraId),
          eq(cameras.projectId, data.projectId),
        ),
      )

    await logActivity({
      projectId: data.projectId,
      actorUserId: access.user.id,
      action: 'camera.deleted',
      targetType: 'camera',
      targetId: data.cameraId,
    })

    return { ok: true }
  })
