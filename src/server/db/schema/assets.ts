import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { cameras, projects, sheets } from './projects'

export const processingStateEnum = pgEnum('processing_state', [
  'uploading',
  'processing',
  'ready',
  'failed',
])

export const cullStatusEnum = pgEnum('cull_status', [
  'delete',
  'needs_edit',
  'okay',
  'untagged',
])

export const assetFileKindEnum = pgEnum('asset_file_kind', [
  'raw',
  'raster',
  'edited',
  'thumb',
  'preview',
  'web',
])

export const uploadStatusEnum = pgEnum('upload_status', [
  'pending',
  'uploading',
  'completed',
  'processing',
  'failed',
])

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    sheetId: uuid('sheet_id')
      .notNull()
      .references(() => sheets.id, { onDelete: 'restrict' }),
    bundleKey: text('bundle_key').notNull(),
    baseName: text('base_name').notNull(),
    displayName: text('display_name').notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true }),
    capturedAtRaw: timestamp('captured_at_raw', { withTimezone: true }),
    cameraId: uuid('camera_id').references(() => cameras.id, {
      onDelete: 'set null',
    }),
    make: text('make'),
    model: text('model'),
    serialNumber: text('serial_number'),
    lens: text('lens'),
    iso: integer('iso'),
    aperture: text('aperture'),
    shutterSpeed: text('shutter_speed'),
    focalLength: text('focal_length'),
    width: integer('width'),
    height: integer('height'),
    rating: smallint('rating').default(0).notNull(),
    cullStatus: cullStatusEnum('cull_status').default('untagged').notNull(),
    statusBy: text('status_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    statusAt: timestamp('status_at', { withTimezone: true }),
    photographerUserId: text('photographer_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    hasRaw: boolean('has_raw').default(false).notNull(),
    hasRaster: boolean('has_raster').default(false).notNull(),
    hasEdited: boolean('has_edited').default(false).notNull(),
    processingState: processingStateEnum('processing_state')
      .default('uploading')
      .notNull(),
    exif: jsonb('exif').$type<Record<string, unknown>>(),
    createdBy: text('created_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: text('deleted_by').references(() => user.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('assets_project_sheet_bundle_uq')
      .on(table.projectId, table.sheetId, table.bundleKey)
      .where(sql`${table.deletedAt} is null`),
    index('assets_project_sheet_captured_idx').on(
      table.projectId,
      table.sheetId,
      table.capturedAt,
    ),
    index('assets_project_rating_idx').on(table.projectId, table.rating),
    index('assets_project_status_idx').on(table.projectId, table.cullStatus),
    index('assets_project_photographer_idx').on(
      table.projectId,
      table.photographerUserId,
    ),
    index('assets_project_camera_idx').on(table.projectId, table.cameraId),
    index('assets_project_bundle_idx').on(table.projectId, table.bundleKey),
  ],
)

export const assetFiles = pgTable(
  'asset_files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    kind: assetFileKindEnum('kind').notNull(),
    s3Key: text('s3_key').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    width: integer('width'),
    height: integer('height'),
    checksum: text('checksum'),
    uploadedBy: text('uploaded_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('asset_files_asset_idx').on(table.assetId),
    index('asset_files_kind_idx').on(table.assetId, table.kind),
  ],
)

export const uploads = pgTable(
  'uploads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    sheetId: uuid('sheet_id')
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id').references(() => assets.id, {
      onDelete: 'cascade',
    }),
    filename: text('filename').notNull(),
    relativePath: text('relative_path'),
    kindGuess: assetFileKindEnum('kind_guess').notNull(),
    s3UploadId: text('s3_upload_id'),
    s3Key: text('s3_key').notNull(),
    partSize: integer('part_size'),
    totalParts: integer('total_parts'),
    status: uploadStatusEnum('status').default('pending').notNull(),
    error: text('error'),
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
    index('uploads_project_idx').on(table.projectId),
    index('uploads_status_idx').on(table.status),
    index('uploads_creator_idx').on(table.createdBy),
  ],
)
