import {
  createServerEntry as createCoreServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from '@tanstack/react-start/server'
import type { Register } from '@tanstack/react-router'
import type { RequestHandler } from '@tanstack/react-start/server'
import { ensureQueue } from '#/server/queue'

const fetch = createStartHandler(defaultStreamHandler)

export type ServerEntry = { fetch: RequestHandler<Register> }

export const createServerEntry: (entry: ServerEntry) => ServerEntry =
  createCoreServerEntry<Register>

void ensureQueue().catch((error) => {
  console.error('[queue] failed to start workers', error)
})

export default createServerEntry({ fetch })
