import type { AssetFileKind } from '#/lib/types'

function safeSegment(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
}

export const storageKeys = {
  original(
    projectId: string,
    assetId: string,
    fileId: string,
    originalName: string,
  ) {
    return `projects/${projectId}/originals/${assetId}/${fileId}-${safeSegment(originalName) || 'file'}`
  },
  derived(
    projectId: string,
    assetId: string,
    fileName: 'thumb.webp' | 'preview.webp' | 'web.jpg',
  ) {
    return `projects/${projectId}/derived/${assetId}/${fileName}`
  },
  assetFile(
    projectId: string,
    assetId: string,
    kind: AssetFileKind,
    fileId: string,
    name: string,
  ) {
    return `projects/${projectId}/originals/${assetId}/${kind}/${fileId}-${safeSegment(name) || 'file'}`
  },
  zip(projectId: string, downloadJobId: string) {
    return `projects/${projectId}/zips/${downloadJobId}.zip`
  },
  banner(projectId: string) {
    return `projects/${projectId}/banner.webp`
  },
  avatar(userId: string) {
    return `users/${userId}/avatar.webp`
  },
  localUpload(stagingId: string, fileName: string) {
    return `staging/${stagingId}/${safeSegment(fileName) || 'file'}`
  },
  upload(projectId: string, uploadId: string, fileName: string) {
    return `projects/${projectId}/staging/${uploadId}-${safeSegment(fileName) || 'file'}`
  },
}

export function safeFileName(value: string) {
  return safeSegment(value) || 'file'
}

export function fileExtension(name: string) {
  const index = name.lastIndexOf('.')
  return index === -1 ? '' : name.slice(index + 1).toLowerCase()
}
