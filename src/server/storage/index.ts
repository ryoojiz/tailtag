import { createHmac, timingSafeEqual } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import type { Dirent } from 'node:fs'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { env } from '../env'

export type StorageBody = Buffer | Uint8Array | Readable

export type MultipartUpload = {
  key: string
  uploadId: string
}

export type CompletedPart = {
  partNumber: number
  etag: string
}

export type StorageDriver = {
  readonly driver: 'local' | 'r2'
  putObject: (
    key: string,
    body: StorageBody,
    contentType?: string,
    contentLength?: number,
  ) => Promise<void>
  getObjectStream: (key: string) => Promise<Readable>
  getObjectBytes: (key: string) => Promise<Buffer>
  deleteObject: (key: string) => Promise<void>
  headObject: (key: string) => Promise<{ size: number } | null>
  listObjects: (
    prefix: string,
  ) => Promise<Array<{ key: string; lastModified: Date; size: number }>>
  getSignedReadUrl: (
    key: string,
    expiresInSeconds?: number,
    downloadName?: string,
  ) => Promise<string>
  getSignedUploadUrl: (
    key: string,
    contentType: string,
    expiresInSeconds?: number,
  ) => Promise<string | null>
  createMultipartUpload: (
    key: string,
    contentType?: string,
  ) => Promise<MultipartUpload>
  getSignedPartUploadUrl: (
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds?: number,
  ) => Promise<string>
  completeMultipartUpload: (
    key: string,
    uploadId: string,
    parts: Array<CompletedPart>,
  ) => Promise<void>
  abortMultipartUpload: (key: string, uploadId: string) => Promise<void>
}

const localRoot = resolve(process.cwd(), env.LOCAL_STORAGE_PATH)

function localPath(key: string) {
  const fullPath = resolve(localRoot, key)
  if (fullPath !== localRoot && !fullPath.startsWith(localRoot + sep)) {
    throw new Error('INVALID_STORAGE_KEY')
  }
  return fullPath
}

async function listLocalFiles(
  dir: string,
): Promise<Array<{ path: string; lastModified: Date; size: number }>> {
  const entries: Array<Dirent> = await readdir(dir, { withFileTypes: true })
  const files: Array<{ path: string; lastModified: Date; size: number }> = []

  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await listLocalFiles(full)))
    } else if (entry.isFile()) {
      const info = await stat(full)
      files.push({ path: full, lastModified: info.mtime, size: info.size })
    }
  }

  return files
}

function signLocalRead(key: string, expiresAt: number) {
  return createHmac('sha256', env.BETTER_AUTH_SECRET)
    .update(`${key}:${expiresAt}`)
    .digest('hex')
}

function contentTypeForKey(key: string) {
  const ext = key.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'webp':
      return 'image/webp'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'zip':
      return 'application/zip'
    case 'arw':
    case 'cr2':
    case 'cr3':
    case 'nef':
    case 'raf':
    case 'orf':
    case 'rw2':
    case 'dng':
      return 'application/octet-stream'
    default:
      return 'application/octet-stream'
  }
}

class LocalStorage implements StorageDriver {
  readonly driver = 'local' as const

  async putObject(key: string, body: StorageBody) {
    const target = localPath(key)
    await mkdir(dirname(target), { recursive: true })

    if (body instanceof Readable) {
      await pipeline(body, createWriteStream(target))
      return
    }

    await writeFile(target, body)
  }

  async getObjectStream(key: string) {
    return createReadStream(localPath(key))
  }

  async getObjectBytes(key: string) {
    const chunks: Array<Buffer> = []
    for await (const chunk of createReadStream(localPath(key))) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    return Buffer.concat(chunks)
  }

  async deleteObject(key: string) {
    await rm(localPath(key), { force: true })
  }

  async headObject(key: string) {
    try {
      const info = await stat(localPath(key))
      return { size: info.size }
    } catch {
      return null
    }
  }

  async listObjects(prefix: string) {
    const start = localPath(prefix)
    let files: Array<{ path: string; lastModified: Date; size: number }>
    try {
      files = await listLocalFiles(start)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    return files.map((file) => ({
      key: relative(localRoot, file.path).split(sep).join('/'),
      lastModified: file.lastModified,
      size: file.size,
    }))
  }

  async getSignedReadUrl(
    key: string,
    expiresInSeconds = 3600,
    downloadName?: string,
  ) {
    const expiresAt = Date.now() + expiresInSeconds * 1000
    const signature = signLocalRead(key, expiresAt)
    const params = new URLSearchParams({
      key,
      expires: String(expiresAt),
      sig: signature,
    })
    if (downloadName) params.set('name', downloadName)
    return `/api/storage/object?${params.toString()}`
  }

  async getSignedUploadUrl() {
    return null
  }

  async createMultipartUpload(): Promise<MultipartUpload> {
    throw new Error('MULTIPART_NOT_SUPPORTED_BY_LOCAL_STORAGE')
  }

  async getSignedPartUploadUrl(): Promise<string> {
    throw new Error('MULTIPART_NOT_SUPPORTED_BY_LOCAL_STORAGE')
  }

  async completeMultipartUpload(): Promise<void> {
    throw new Error('MULTIPART_NOT_SUPPORTED_BY_LOCAL_STORAGE')
  }

  async abortMultipartUpload(): Promise<void> {
    throw new Error('MULTIPART_NOT_SUPPORTED_BY_LOCAL_STORAGE')
  }
}

/**
 * Cloudflare R2 is S3-compatible, so the AWS SDK v3 client is used with R2's
 * account endpoint, bucket name, and `auto` region. R2 only supports the
 * standard storage class — no Glacier/Deep Archive transitions are requested.
 */
class R2Storage implements StorageDriver {
  readonly driver = 'r2' as const
  private readonly client: S3Client
  private readonly bucket: string

  constructor() {
    if (!env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) {
      throw new Error(
        'R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required when STORAGE_DRIVER=r2',
      )
    }

    this.bucket = env.R2_BUCKET
    this.client = new S3Client({
      region: env.R2_REGION,
      endpoint: env.R2_ENDPOINT,
      forcePathStyle: false,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      },
    })
  }

  async putObject(
    key: string,
    body: StorageBody,
    contentType?: string,
    contentLength?: number,
  ) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentLength:
          contentLength && contentLength > 0 ? contentLength : undefined,
        StorageClass: 'STANDARD',
      }),
    )
  }

  async getObjectStream(key: string) {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    )
    if (!result.Body) throw new Error('OBJECT_NOT_FOUND')
    return Readable.fromWeb(result.Body.transformToWebStream() as never)
  }

  async getObjectBytes(key: string) {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    )
    if (!result.Body) throw new Error('OBJECT_NOT_FOUND')
    return Buffer.from(await result.Body.transformToByteArray())
  }

  async deleteObject(key: string) {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    )
  }

  async headObject(key: string) {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      )
      return { size: result.ContentLength ?? 0 }
    } catch {
      return null
    }
  }

  async listObjects(prefix: string) {
    const objects: Array<{ key: string; lastModified: Date; size: number }> = []
    let continuationToken: string | undefined

    do {
      const result = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      )
      for (const object of result.Contents ?? []) {
        if (!object.Key) continue
        objects.push({
          key: object.Key,
          lastModified: object.LastModified ?? new Date(0),
          size: object.Size ?? 0,
        })
      }
      continuationToken = result.IsTruncated
        ? result.NextContinuationToken
        : undefined
    } while (continuationToken)

    return objects
  }

  async getSignedReadUrl(
    key: string,
    expiresInSeconds = 3600,
    downloadName?: string,
  ) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: downloadName
          ? `attachment; filename="${downloadName.replace(/"/g, '')}"`
          : undefined,
      }),
      { expiresIn: expiresInSeconds },
    )
  }

  async getSignedUploadUrl(
    key: string,
    contentType: string,
    expiresInSeconds = 900,
  ) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
        StorageClass: 'STANDARD',
      }),
      { expiresIn: expiresInSeconds },
    )
  }

  async createMultipartUpload(key: string, contentType?: string) {
    const result = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
        StorageClass: 'STANDARD',
      }),
    )
    if (!result.UploadId) throw new Error('MULTIPART_UPLOAD_FAILED')
    return { key, uploadId: result.UploadId }
  }

  async getSignedPartUploadUrl(
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds = 900,
  ) {
    return getSignedUrl(
      this.client,
      new UploadPartCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
      }),
      { expiresIn: expiresInSeconds },
    )
  }

  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: Array<CompletedPart>,
  ) {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts
            .map((part) => ({
              PartNumber: part.partNumber,
              ETag: part.etag,
            }))
            .sort((a, b) => a.PartNumber - b.PartNumber),
        },
      }),
    )
  }

  async abortMultipartUpload(key: string, uploadId: string) {
    await this.client.send(
      new AbortMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
      }),
    )
  }
}

const globalForStorage = globalThis as unknown as {
  __tailtagStorage?: StorageDriver
}

export const storage: StorageDriver =
  globalForStorage.__tailtagStorage ??
  (env.STORAGE_DRIVER === 'r2' ? new R2Storage() : new LocalStorage())

globalForStorage.__tailtagStorage = storage

export function verifyStorageReadSignature(
  key: string,
  expiresAt: number,
  signature: string,
) {
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false
  const expected = signLocalRead(key, expiresAt)
  const actualBuffer = Buffer.from(signature)
  const expectedBuffer = Buffer.from(expected)
  if (actualBuffer.length !== expectedBuffer.length) return false
  return timingSafeEqual(actualBuffer, expectedBuffer)
}

export function getSignedReadProxyUrl(key: string, expiresInSeconds = 3600) {
  const lifetimeMs = expiresInSeconds * 1000
  const expiresAt =
    Math.floor(Date.now() / lifetimeMs) * lifetimeMs + lifetimeMs
  const signature = signLocalRead(key, expiresAt)
  const params = new URLSearchParams({
    key,
    expires: String(expiresAt),
    sig: signature,
  })
  return `/api/storage/object?${params.toString()}`
}

export function inferContentType(key: string) {
  return contentTypeForKey(key)
}
