import type { ProjectCapabilities, ProjectRole } from './permissions'

export type GlobalRole = 'admin' | 'member'
export type CullMode = 'stars' | 'status'

export type SessionUser = {
  id: string
  name: string
  email: string
  image: string | null
  defaultCullMode: CullMode
  globalRole: GlobalRole
}

export type ProjectSummary = {
  id: string
  name: string
  description: string | null
  createdAt: string
  updatedAt: string
  role: ProjectRole
  assetCount: number
  sheetCount: number
  bannerUrl: string | null
}

export type SheetSummary = {
  id: string
  name: string
  accentColor: string | null
  sortOrder: number
  isSystem: boolean
  count: number
}

export type ProjectDetail = {
  project: {
    id: string
    name: string
    description: string | null
    createdAt: string
    updatedAt: string
    bannerUrl: string | null
  }
  role: ProjectRole
  isOwner: boolean
  capabilities: ProjectCapabilities
  sheets: SheetSummary[]
  counts: {
    all: number
    unfiled: number
  }
}

export type ProjectMember = {
  userId: string
  name: string
  email: string
  image: string | null
  role: ProjectRole
  capabilities: ProjectCapabilities
  isOwner: boolean
  createdAt: string
}

export type CameraMapping = {
  id: string
  label: string
  make: string | null
  model: string | null
  serialNumber: string | null
  linkedUserId: string | null
  linkedUserName: string | null
  clockOffsetSeconds: number
  createdAt: string
}

export type AssetFileKind =
  'raw' | 'raster' | 'edited' | 'thumb' | 'preview' | 'web'

export type CullStatus = 'delete' | 'needs_edit' | 'okay' | 'untagged'

export type AssetListItem = {
  id: string
  sheetId: string
  sheetName: string
  displayName: string
  baseName: string
  capturedAt: string | null
  cameraId: string | null
  cameraLabel: string | null
  make: string | null
  model: string | null
  serialNumber: string | null
  lens: string | null
  iso: number | null
  aperture: string | null
  shutterSpeed: string | null
  focalLength: string | null
  width: number | null
  height: number | null
  rating: number
  cullStatus: CullStatus
  photographerUserId: string | null
  photographerName: string | null
  photographerImage: string | null
  hasRaw: boolean
  hasRaster: boolean
  hasEdited: boolean
  processingState: 'uploading' | 'processing' | 'ready' | 'failed'
  isFavorite?: boolean
  annotations?: Array<{ id: string; xPct: number; yPct: number }>
  thumbUrl: string | null
  previewUrl: string | null
  fileCount: number
}

export type AssetCullPatch = {
  rating?: number
  cullStatus?: CullStatus
}

export type UploadSummary = {
  created: number
  updated: number
  failed: number
  errors: Array<{ file: string; message: string }>
}

export type AcceptedAsset = {
  id: string
  bundleKey: string
  displayName: string
  processingState: 'processing' | 'ready' | 'failed'
}

export type FinalizeResponse = {
  status: 'accepted'
  accepted: Array<AcceptedAsset>
  jobs: number
}

export type ShareAccessMode = 'login_required' | 'guest' | 'pin'

export type ShareLinkSummary = {
  id: string
  label: string
  tokenPrefix: string
  accessMode: ShareAccessMode
  allowDownload: boolean
  allowFavorites: boolean
  allowAnnotations: boolean
  hasPin: boolean
  allowedSheetIds: Array<string> | null
  sheetNames: Array<string>
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
  assetCount: number
}

export type SharedGalleryAsset = AssetListItem & {
  isFavorite: boolean
  annotations: Array<{ id: string; xPct: number; yPct: number }>
}

export type SharedGalleryResult = {
  status:
    | 'ok'
    | 'pin_required'
    | 'wrong_pin'
    | 'invalid'
    | 'revoked'
    | 'expired'
    | 'scope_denied'
    | 'permission_denied'
  label?: string
  projectName?: string
  projectBannerUrl?: string | null
  allowDownload?: boolean
  allowFavorites?: boolean
  allowAnnotations?: boolean
  allTabVisible?: boolean
  sheets?: Array<SheetSummary>
  allCount?: number
  members?: Array<Pick<ProjectMember, 'userId' | 'name'>>
  cameras?: Array<Pick<CameraMapping, 'id' | 'label'>>
  assets?: Array<SharedGalleryAsset>
}
