import { sql } from 'drizzle-orm'
import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { projects } from './projects'

export const downloadScopeEnum = pgEnum('download_scope', [
  'all',
  'sheet',
  'filtered',
])

export const downloadFormatEnum = pgEnum('download_format', [
  'web_jpg',
  'raster_original',
  'raw_plus_originals',
])

export const downloadStatusEnum = pgEnum('download_status', [
  'queued',
  'processing',
  'ready',
  'failed',
  'expired',
])

export const downloadJobs = pgTable(
  'download_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    guestToken: text('guest_token'),
    scope: downloadScopeEnum('scope').notNull(),
    sheetId: uuid('sheet_id'),
    filterSnapshot: jsonb('filter_snapshot')
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    format: downloadFormatEnum('format').notNull(),
    status: downloadStatusEnum('status').default('queued').notNull(),
    totalFiles: integer('total_files').default(0).notNull(),
    processedFiles: integer('processed_files').default(0).notNull(),
    s3Key: text('s3_key'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    error: text('error'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('download_jobs_project_idx').on(table.projectId, table.createdAt),
  ],
)

export const activityLog = pgTable(
  'activity_log',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    actorUserId: text('actor_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    guestName: text('guest_name'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('activity_log_project_idx').on(table.projectId, table.createdAt),
  ],
)
