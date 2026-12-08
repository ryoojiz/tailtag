const RAW_EXTENSIONS = new Set([
  '3fr',
  'arw',
  'cr2',
  'cr3',
  'dng',
  'erf',
  'iiq',
  'mef',
  'mos',
  'nef',
  'orf',
  'pef',
  'raf',
  'raw',
  'rw2',
  'rwl',
  'sr2',
  'srf',
  'srw',
  'x3f',
])

const RASTER_EXTENSIONS = new Set([
  'avif',
  'bmp',
  'gif',
  'heic',
  'heif',
  'jpeg',
  'jpg',
  'png',
  'tif',
  'tiff',
  'webp',
])

export function kindForFilename(
  filename: string,
): 'raw' | 'raster' | 'edited' | null {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  if (RAW_EXTENSIONS.has(extension)) return 'raw'
  if (RASTER_EXTENSIONS.has(extension)) {
    return /(^|[-_. ])edit(ed)?([-_. ]|$)/i.test(baseNameFor(filename))
      ? 'edited'
      : 'raster'
  }
  return null
}

export function isSupportedUploadName(filename: string) {
  return kindForFilename(filename) !== null
}

export function baseNameFor(filename: string) {
  const name = filename.split(/[\\/]/).pop() ?? filename
  const index = name.lastIndexOf('.')
  return index > 0 ? name.slice(0, index) : name
}

/** Files in the same directory with the same base name form one bundle. */
export function bundleKeyFor(filename: string, relativePath: string) {
  const normalized = relativePath.replaceAll('\\', '/')
  const directory = normalized.split('/').slice(0, -1).join('/')
  const base = baseNameFor(filename).toLowerCase()
  return directory ? `${directory.toLowerCase()}/${base}` : base
}
