import { storage } from '../storage'
import { STAGING_TTL_MS } from './client'

const STAGING_KEY = /^projects\/[^/]+\/staging\/[^/]+$/

/**
 * Removes staged objects that outlived their upload/ingest attempt. The 24h
 * TTL is deliberately far beyond any pg-boss retry window, so a live job is
 * never collected while it still needs its source bytes.
 */
export async function sweepOrphanedStagingObjects(now = new Date()) {
  const cutoff = now.getTime() - STAGING_TTL_MS
  const objects = await storage.listObjects('projects/')
  const targets = objects.filter(
    (object) =>
      STAGING_KEY.test(object.key) && object.lastModified.getTime() < cutoff,
  )

  let deleted = 0
  let failed = 0

  await Promise.all(
    targets.map(async (object) => {
      try {
        await storage.deleteObject(object.key)
        deleted += 1
      } catch (error) {
        failed += 1
        console.warn(
          '[staging-cleanup] failed to delete',
          object.key,
          error instanceof Error ? error.message : error,
        )
      }
    }),
  )

  if (targets.length > 0) {
    console.log(
      `[staging-cleanup] removed ${deleted} staging object(s) older than 24h` +
        (failed > 0 ? `, ${failed} failed` : ''),
    )
  }

  return { scanned: targets.length, deleted, failed }
}
