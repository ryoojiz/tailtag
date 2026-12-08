import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024

const SUPPORTED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
])

export function isSupportedImage(mimeType: string | null | undefined) {
  return Boolean(mimeType && SUPPORTED_TYPES.has(mimeType.toLowerCase()))
}

/**
 * Normalizes an uploaded image to a WebP of a fixed shape. Avatars are square
 * with an optional center zoom; banners are a 8:3 cover crop. ImageMagick is
 * already required by the ingest pipeline, so the same host tool is reused.
 */
export async function normalizeImage(
  input: Buffer,
  variant: 'avatar' | 'banner',
  zoom = 1,
): Promise<Buffer> {
  const workingDirectory = await mkdtemp(join(tmpdir(), 'tailtag-image-'))
  const source = join(workingDirectory, 'source')
  const output = join(workingDirectory, 'output.webp')
  const factor = Math.min(2.5, Math.max(1, zoom))

  try {
    await writeFile(source, input)

    const dimensions =
      variant === 'avatar'
        ? { width: 512, height: 512 }
        : { width: 1600, height: 600 }
    const resize = `${Math.round(dimensions.width * factor)}x${Math.round(dimensions.height * factor)}^`
    const extent = `${dimensions.width}x${dimensions.height}`

    await run(
      'magick',
      [
        source,
        '-auto-orient',
        '-resize',
        resize,
        '-gravity',
        'center',
        '-extent',
        extent,
        '-colorspace',
        'sRGB',
        '-strip',
        '-quality',
        '82',
        output,
      ],
      { maxBuffer: MAX_IMAGE_BYTES * 3 },
    )

    return await readFile(output)
  } catch (error) {
    // Already-WebP uploads can be stored as-is; anything else needs a real
    // conversion, so surface a clear error instead of storing mismatched MIME.
    if (
      input.length > 12 &&
      input.subarray(0, 4).toString('ascii') === 'RIFF' &&
      input.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return input
    }
    throw new Error(
      `IMAGE_CONVERSION_FAILED: ${error instanceof Error ? error.message : String(error)}`,
    )
  } finally {
    await rm(workingDirectory, { recursive: true, force: true })
  }
}
