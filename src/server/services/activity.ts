import { db } from '../db'
import { activityLog } from '../db/schema'

type ActivityInput = {
  projectId: string
  actorUserId?: string | null
  guestName?: string | null
  action: string
  targetType?: string | null
  targetId?: string | null
  metadata?: Record<string, unknown> | null
}

export async function logActivity(input: ActivityInput) {
  await db.insert(activityLog).values({
    projectId: input.projectId,
    actorUserId: input.actorUserId ?? null,
    guestName: input.guestName ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    metadata: input.metadata ?? null,
  })
}
