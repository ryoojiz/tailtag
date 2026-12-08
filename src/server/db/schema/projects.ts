import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'

export const projectRoleEnum = pgEnum('project_role', [
  'owner',
  'admin',
  'photographer',
  'viewer',
])

export type ProjectSettings = {
  bannerKey?: string | null
  [key: string]: unknown
}

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    settings: jsonb('settings')
      .$type<ProjectSettings>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('projects_owner_idx').on(table.ownerId)],
)

export const projectMembers = pgTable(
  'project_members',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: projectRoleEnum('role').default('photographer').notNull(),
    canUpload: boolean('can_upload').default(false).notNull(),
    canDeleteAny: boolean('can_delete_any').default(false).notNull(),
    canTag: boolean('can_tag').default(true).notNull(),
    canDownloadRaw: boolean('can_download_raw').default(false).notNull(),
    canDownloadRaster: boolean('can_download_raster').default(true).notNull(),
    canManageLinks: boolean('can_manage_links').default(false).notNull(),
    canManageProject: boolean('can_manage_project').default(false).notNull(),
    invitedBy: text('invited_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index('project_members_user_idx').on(table.userId),
  ],
)

export const sheets = pgTable(
  'sheets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    accentColor: text('accent_color'),
    isSystem: boolean('is_system').default(false).notNull(),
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
    uniqueIndex('sheets_project_name_uq').on(table.projectId, table.name),
    index('sheets_project_sort_idx').on(table.projectId, table.sortOrder),
  ],
)

export const cameras = pgTable(
  'cameras',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    make: text('make'),
    model: text('model'),
    serialNumber: text('serial_number'),
    linkedUserId: text('linked_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    clockOffsetSeconds: integer('clock_offset_seconds').default(0).notNull(),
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
    uniqueIndex('cameras_project_serial_uq')
      .on(table.projectId, table.serialNumber)
      .where(sql`${table.serialNumber} is not null`),
    index('cameras_project_idx').on(table.projectId),
  ],
)
