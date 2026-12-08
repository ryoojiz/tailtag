import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { assets } from './assets'
import { projects } from './projects'

export const shareAccessModeEnum = pgEnum('share_access_mode', [
  'login_required',
  'guest',
  'pin',
])

export const shareLinks = pgTable(
  'share_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    allowedSheetIds: uuid('allowed_sheet_ids').array(),
    label: text('label').notNull(),
    tokenHash: text('token_hash').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    accessMode: shareAccessModeEnum('access_mode').default('guest').notNull(),
    pinHash: text('pin_hash'),
    allowDownload: boolean('allow_download').default(false).notNull(),
    allowFavorites: boolean('allow_favorites').default(true).notNull(),
    allowAnnotations: boolean('allow_annotations').default(false).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('share_links_token_hash_uq').on(table.tokenHash),
    index('share_links_project_idx').on(table.projectId),
  ],
)

export const favorites = pgTable(
  'favorites',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    guestToken: text('guest_token'),
    guestName: text('guest_name'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('favorites_asset_idx').on(table.assetId),
    uniqueIndex('favorites_asset_user_uq')
      .on(table.assetId, table.userId)
      .where(sql`${table.userId} is not null`),
    uniqueIndex('favorites_asset_guest_uq')
      .on(table.assetId, table.guestToken)
      .where(sql`${table.guestToken} is not null`),
  ],
)

export const annotations = pgTable(
  'annotations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    shareLinkId: uuid('share_link_id').references(() => shareLinks.id, {
      onDelete: 'set null',
    }),
    xPct: real('x_pct').notNull(),
    yPct: real('y_pct').notNull(),
    createdBy: text('created_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    guestName: text('guest_name'),
    guestToken: text('guest_token'),
    resolved: boolean('resolved').default(false).notNull(),
    resolvedBy: text('resolved_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('annotations_asset_idx').on(table.assetId),
    index('annotations_open_idx').on(table.assetId, table.resolved),
  ],
)

export const annotationComments = pgTable(
  'annotation_comments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    annotationId: uuid('annotation_id')
      .notNull()
      .references(() => annotations.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    guestName: text('guest_name'),
    guestToken: text('guest_token'),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('annotation_comments_annotation_idx').on(table.annotationId),
  ],
)
