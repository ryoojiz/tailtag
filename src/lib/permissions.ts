export const PROJECT_ROLES = [
  'owner',
  'admin',
  'photographer',
  'viewer',
] as const
export type ProjectRole = (typeof PROJECT_ROLES)[number]

export const PERMISSION_KEYS = [
  'canUpload',
  'canDeleteAny',
  'canTag',
  'canDownloadRaw',
  'canDownloadRaster',
  'canManageLinks',
  'canManageProject',
] as const

export type ProjectCapability = (typeof PERMISSION_KEYS)[number]
export type ProjectCapabilities = Record<ProjectCapability, boolean>

export const PERMISSION_META: Record<
  ProjectCapability,
  { label: string; description: string }
> = {
  canUpload: {
    label: 'Upload',
    description: 'Add photos and create upload batches.',
  },
  canDeleteAny: {
    label: 'Delete any asset',
    description: 'Remove assets uploaded by anyone in the project.',
  },
  canTag: {
    label: 'Tag & cull',
    description: 'Change ratings, cull status, and annotations.',
  },
  canDownloadRaw: {
    label: 'Download RAW',
    description: 'Export original RAW files in archives.',
  },
  canDownloadRaster: {
    label: 'Download raster',
    description: 'Export JPEG and high-resolution raster originals.',
  },
  canManageLinks: {
    label: 'Manage share links',
    description: 'Create and revoke client delivery links.',
  },
  canManageProject: {
    label: 'Manage project',
    description: 'Edit settings, sheets, members, and cameras.',
  },
}

export const ROLE_LABELS: Record<ProjectRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  photographer: 'Photographer',
  viewer: 'Viewer',
}

export function emptyCapabilities(): ProjectCapabilities {
  return {
    canUpload: false,
    canDeleteAny: false,
    canTag: false,
    canDownloadRaw: false,
    canDownloadRaster: false,
    canManageLinks: false,
    canManageProject: false,
  }
}

export function fullCapabilities(): ProjectCapabilities {
  return {
    canUpload: true,
    canDeleteAny: true,
    canTag: true,
    canDownloadRaw: true,
    canDownloadRaster: true,
    canManageLinks: true,
    canManageProject: true,
  }
}

export function capabilitiesFromMember(member: {
  role: ProjectRole
  canUpload: boolean
  canDeleteAny: boolean
  canTag: boolean
  canDownloadRaw: boolean
  canDownloadRaster: boolean
  canManageLinks: boolean
  canManageProject: boolean
}): ProjectCapabilities {
  if (member.role === 'admin') return fullCapabilities()

  return {
    canUpload: member.canUpload,
    canDeleteAny: member.canDeleteAny,
    canTag: member.canTag,
    canDownloadRaw: member.canDownloadRaw,
    canDownloadRaster: member.canDownloadRaster,
    canManageLinks: member.canManageLinks,
    canManageProject: member.canManageProject,
  }
}
