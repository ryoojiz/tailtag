import { z } from 'zod'

const toArray = (value: unknown) => {
  if (value === undefined || value === null || value === '') return undefined
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value.includes(',')) {
    return value.split(',').filter(Boolean)
  }
  return [value]
}

const toBoolean = (value: unknown) => {
  if (value === undefined || value === null || value === '' || value === false)
    return false
  if (value === true) return true
  return value === 'true' || value === '1'
}

export const CULL_STATUSES = [
  'delete',
  'needs_edit',
  'okay',
  'untagged',
] as const
export const BUNDLE_FORMATS = ['raw_raster', 'raster', 'raw', 'edited'] as const
export const ASSET_SORTS = ['captured_at', 'name', 'rating'] as const

export const assetSearchSchema = z.object({
  sheet: z.string().default('all'),
  from: z.string().optional(),
  to: z.string().optional(),
  rating: z.preprocess(
    toArray,
    z.array(z.coerce.number().int().min(1).max(5)).optional(),
  ),
  status: z.preprocess(toArray, z.array(z.enum(CULL_STATUSES)).optional()),
  photographer: z.preprocess(toArray, z.array(z.string()).optional()),
  camera: z.preprocess(toArray, z.array(z.string()).optional()),
  bundle: z.enum(BUNDLE_FORMATS).optional(),
  annotations: z.preprocess(toBoolean, z.boolean()).optional(),
  favorites: z.preprocess(toBoolean, z.boolean()).optional(),
  sort: z.enum(ASSET_SORTS).default('captured_at'),
  asset: z.string().optional(),
})

export type AssetSearch = z.infer<typeof assetSearchSchema>

export const defaultAssetSearch: AssetSearch = {
  sheet: 'all',
  sort: 'captured_at',
}

export function filtersAreActive(search: AssetSearch) {
  return Boolean(
    search.from ||
    search.to ||
    (search.rating && search.rating.length > 0) ||
    (search.status && search.status.length > 0) ||
    (search.photographer && search.photographer.length > 0) ||
    (search.camera && search.camera.length > 0) ||
    search.bundle ||
    search.annotations ||
    search.favorites,
  )
}

export function activeFilterCount(search: AssetSearch) {
  let count = 0
  if (search.from || search.to) count += 1
  if (search.rating?.length) count += 1
  if (search.status?.length) count += 1
  if (search.photographer?.length) count += 1
  if (search.camera?.length) count += 1
  if (search.bundle) count += 1
  if (search.annotations) count += 1
  if (search.favorites) count += 1
  return count
}
