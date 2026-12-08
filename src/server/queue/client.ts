import { PgBoss } from 'pg-boss'
import { env } from '../env'

export const INGEST_QUEUE = 'ingest-asset-bundle'
export const STAGING_CLEANUP_QUEUE = 'staging-cleanup'

export type IngestJobData = {
  projectId: string
  sheetId: string
  actorUserId: string
  assetId: string
  bundleKey: string
  reprocess: boolean
  files: Array<{
    key: string
    filename: string
    relativePath: string
    mimeType: string | null
    size: number
  }>
}

export const INGEST_RETRY_LIMIT = 2
export const STAGING_TTL_MS = 24 * 60 * 60 * 1000
export const INGEST_JOB_TTL_SECONDS = 60 * 60 * 6

let boss: PgBoss | null = null
let starting: Promise<PgBoss> | null = null

/**
 * pg-boss is the single queue instance for the process. Workers are registered
 * by `startQueue()` (see ./index) so this module stays a leaf and can be imported
 * by the ingest service without creating a cycle.
 */
export async function getQueue(): Promise<PgBoss> {
  if (boss) return boss

  starting ??= (async () => {
    const instance = new PgBoss({
      connectionString: env.DATABASE_URL,
      schema: 'pgboss',
      max: env.NODE_ENV === 'production' ? 20 : 10,
    })

    instance.on('error', (error) => {
      console.error('[queue] pg-boss error', error)
    })

    await instance.start({ attempts: 5 })
    boss = instance
    return instance
  })().catch((error) => {
    starting = null
    throw error
  })

  return starting
}

export function workerConcurrency(): number {
  return env.WORKER_CONCURRENCY
}

export async function enqueueIngest(
  data: IngestJobData,
): Promise<string | null> {
  const queue = await getQueue()
  return queue.send(INGEST_QUEUE, data, {
    retryLimit: INGEST_RETRY_LIMIT,
    retryDelay: 5,
    retryBackoff: true,
    expireInSeconds: INGEST_JOB_TTL_SECONDS,
  })
}

export async function enqueueStagingCleanup(): Promise<void> {
  const queue = await getQueue()
  await queue.schedule(STAGING_CLEANUP_QUEUE, '17 * * * *', null, {
    retryLimit: 1,
  })
}
