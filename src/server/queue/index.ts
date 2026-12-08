import {
  enqueueStagingCleanup,
  getQueue,
  INGEST_QUEUE,
  STAGING_CLEANUP_QUEUE,
  workerConcurrency,
} from './client'
import type { IngestJobData } from './client'
import { processIngestJob } from '../services/ingest'
import { sweepOrphanedStagingObjects } from './staging-cleanup'

export { enqueueIngest } from './client'

let starting: Promise<void> | null = null

/**
 * Starts the pg-boss workers exactly once per process. Called before the first
 * enqueue so a job is never sent to a queue with no worker attached.
 */
export function ensureQueue(): Promise<void> {
  starting ??= (async () => {
    const queue = await getQueue()

    await queue.createQueue(INGEST_QUEUE)
    await queue.createQueue(STAGING_CLEANUP_QUEUE)

    await queue.work<IngestJobData>(
      INGEST_QUEUE,
      {
        localConcurrency: workerConcurrency(),
        pollingIntervalSeconds: 1,
        batchSize: 1,
      },
      async (jobs) => {
        await Promise.all(jobs.map((job) => processIngestJob(job)))
      },
    )

    await queue.work(
      STAGING_CLEANUP_QUEUE,
      { localConcurrency: 1 },
      async () => {
        await sweepOrphanedStagingObjects()
      },
    )

    await enqueueStagingCleanup()
  })().catch((error) => {
    starting = null
    throw error
  })

  return starting
}
