import {
  AlertCircle,
  Check,
  Clock3,
  Loader2,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { bundleKeyFor } from '#/lib/files'
import { cn, errorMessage, formatFileSize } from '#/lib/utils'
import { getUploadStatus, retryAsset } from '#/server/fns/assets'
import type { FinalizeResponse } from '#/lib/types'

const MAX_CONCURRENT = 3
const MAX_UPLOAD_ATTEMPTS = 3
const STATUS_POLL_MS = 2_000

export type UploadState =
  'queued' | 'uploading' | 'processing' | 'done' | 'error' | 'cancelled'

type UploadTask = {
  id: string
  file: File
  name: string
  relativePath: string
  size: number
  loaded: number
  state: UploadState
  error?: string
  key?: string
  assetId?: string
  contentType: string
}

type UploadBatch = {
  id: string
  projectId: string
  sheetId?: string
  tasks: Array<UploadTask>
}

type EnqueueInput = {
  projectId: string
  sheetId?: string
  files: Array<{ file: File; relativePath: string }>
  onComplete?: () => Promise<void> | void
}

type UploadsContextValue = {
  enqueue: (input: EnqueueInput) => void
  dismissBatch: (batchId: string) => void
  cancelTask: (taskId: string) => void
  retryTask: (
    batchId: string,
    projectId: string,
    task: UploadTask,
  ) => Promise<void>
}

const UploadsContext = createContext<UploadsContextValue | null>(null)

function contentTypeFor(filename: string) {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  if (['jpg', 'jpeg'].includes(extension)) return 'image/jpeg'
  if (extension === 'png') return 'image/png'
  if (extension === 'webp') return 'image/webp'
  if (['tif', 'tiff'].includes(extension)) return 'image/tiff'
  if (['heic', 'heif'].includes(extension)) return 'image/heic'
  if (extension === 'avif') return 'image/avif'
  if (extension === 'gif') return 'image/gif'
  if (extension === 'bmp') return 'image/bmp'
  return 'application/octet-stream'
}

function readableError(message: string) {
  if (message.includes('FORBIDDEN'))
    return 'You do not have upload permission on this project.'
  if (message.includes('UNAUTHORIZED')) return 'Sign in again to upload.'
  if (message.includes('SHEET_NOT_FOUND')) return 'The sheet no longer exists.'
  if (message.includes('DIRECT_UPLOAD_NOT_SUPPORTED'))
    return 'Direct uploads are not available for this storage driver.'
  return message
}

async function readError(response: Response) {
  try {
    const payload = (await response.json()) as { error?: string }
    if (payload.error) return payload.error
  } catch {
    // Fall through to the status text.
  }
  return `Request failed (${response.status})`
}

type XhrHandle = {
  current: XMLHttpRequest | null
  aborted: boolean
  abort: () => void
}

type StagedFile = {
  key: string
  projectId: string
  uploadId?: string
}

type UploadRequest = {
  method: 'PUT' | 'POST'
  url: string
  headers: Record<string, string>
  file: Blob
  onProgress: (loaded: number) => void
  responseValue?: (xhr: XMLHttpRequest) => string
}

const retryDelay = (attempt: number) => {
  const base = 500 * 2 ** (attempt - 1)
  return base + Math.round(Math.random() * 250)
}

/**
 * Uploads one file with exponential backoff. Transient network errors and 429/5xx
 * responses are retried up to three attempts total; the XHR is kept in the
 * handle so the UI can abort it and remove the partial staging object.
 */
function uploadWithRetry(
  request: UploadRequest,
  handle: XhrHandle,
  onRetry: (attempt: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (handle.aborted) {
      reject(new Error('ABORTED'))
      return
    }
    let attempt = 0
    let aborted = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let settled = false

    const settle = (error?: Error, responseText = '') => {
      if (settled) return
      settled = true
      handle.current = null
      handle.abort = () => {
        handle.aborted = true
      }
      if (retryTimer) clearTimeout(retryTimer)
      if (error) reject(error)
      else resolve(responseText)
    }

    handle.abort = () => {
      if (aborted || settled) return
      aborted = true
      handle.aborted = true
      if (retryTimer) clearTimeout(retryTimer)
      if (handle.current) handle.current.abort()
      else settle(new Error('ABORTED'))
    }

    const run = () => {
      if (aborted || settled) return
      attempt += 1
      const xhr = new XMLHttpRequest()
      handle.current = xhr

      xhr.open(request.method, request.url, true)
      for (const [header, value] of Object.entries(request.headers)) {
        xhr.setRequestHeader(header, value)
      }
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return
        request.onProgress(Math.min(event.loaded, request.file.size))
      }

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          settle(undefined, request.responseValue?.(xhr) ?? xhr.responseText)
          return
        }
        const retryable = xhr.status >= 500 || xhr.status === 429
        if (retryable && attempt < MAX_UPLOAD_ATTEMPTS) {
          onRetry(attempt)
          handle.current = null
          retryTimer = setTimeout(run, retryDelay(attempt))
          return
        }
        if (xhr.status === 403) {
          settle(
            new Error(
              'Storage denied the upload (403). Check R2 bucket permissions and the signed upload URL.',
            ),
          )
          return
        }
        settle(new Error(`Upload failed (${xhr.status})`))
      }

      xhr.onerror = () => {
        if (aborted) return
        if (attempt < MAX_UPLOAD_ATTEMPTS) {
          onRetry(attempt)
          handle.current = null
          retryTimer = setTimeout(run, retryDelay(attempt))
          return
        }
        settle(
          new Error(
            'Network error during upload. This often means the storage host rejected the browser CORS preflight; allow PUT from this app origin in the bucket CORS settings.',
          ),
        )
      }

      xhr.onabort = () => {
        aborted = true
        settle(new Error('ABORTED'))
      }

      xhr.send(request.file)
    }

    run()
  })
}

export function UploadsProvider({ children }: { children: ReactNode }) {
  const [batches, setBatches] = useState<Array<UploadBatch>>([])
  const [panelOpen, setPanelOpen] = useState(true)
  const batchesRef = useRef(batches)
  batchesRef.current = batches

  const runningRef = useRef(new Set<string>())
  const finalizingRef = useRef(new Set<string>())
  const xhrRef = useRef(new Map<string, XhrHandle>())
  const stagedRef = useRef(new Map<string, StagedFile>())
  const onCompleteRef = useRef(new Map<string, () => Promise<void> | void>())
  const pollGenerationRef = useRef(0)

  const updateTask = useCallback(
    (batchId: string, taskId: string, patch: Partial<UploadTask>) => {
      setBatches((previous) =>
        previous.map((batch) =>
          batch.id !== batchId
            ? batch
            : {
                ...batch,
                tasks: batch.tasks.map((task) =>
                  task.id === taskId ? { ...task, ...patch } : task,
                ),
              },
        ),
      )
    },
    [],
  )

  const deleteStagingForKey = useCallback(async (taskId: string) => {
    const staged = stagedRef.current.get(taskId)
    if (!staged) return
    stagedRef.current.delete(taskId)
    try {
      const response = await fetch(
        `/api/projects/${staged.projectId}/uploads/staging-cancel`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: staged.key, uploadId: staged.uploadId }),
        },
      )
      if (!response.ok) {
        // The hourly pg-boss sweep removes orphaned staging objects.
      }
    } catch {
      // Best-effort cleanup; the sweep is the safety net.
    }
  }, [])

  const dismissBatch = useCallback(
    (batchId: string) => {
      const batch = batchesRef.current.find((item) => item.id === batchId)
      for (const task of batch?.tasks ?? []) {
        if (task.state === 'uploading') {
          xhrRef.current.get(task.id)?.abort()
          void deleteStagingForKey(task.id)
        }
        runningRef.current.delete(task.id)
      }
      onCompleteRef.current.delete(batchId)
      setBatches((previous) => previous.filter((item) => item.id !== batchId))
    },
    [deleteStagingForKey],
  )

  const uploadOne = useCallback(
    async (input: {
      batchId: string
      projectId: string
      sheetId: string | undefined
      task: UploadTask
    }) => {
      const direct = await fetch(
        `/api/projects/${input.projectId}/uploads/staging-url`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: input.task.name,
            contentType: input.task.contentType,
            size: input.task.size,
          }),
        },
      )

      if (direct.ok) {
        const payload = (await direct.json()) as {
          url?: string
          key: string
          method?: 'PUT'
          headers?: Record<string, string>
          uploadId?: string
          partSize?: number
        }
        stagedRef.current.set(input.task.id, {
          key: payload.key,
          projectId: input.projectId,
          uploadId: payload.uploadId,
        })
        const handle: XhrHandle = {
          current: null,
          aborted: false,
          abort: () => undefined,
        }
        xhrRef.current.set(input.task.id, handle)
        try {
          if (payload.uploadId && payload.partSize) {
            const parts: Array<{ partNumber: number; etag: string }> = []
            let loadedBeforePart = 0
            for (
              let start = 0, partNumber = 1;
              start < input.task.file.size;
              start += payload.partSize, partNumber += 1
            ) {
              const end = Math.min(
                start + payload.partSize,
                input.task.file.size,
              )
              const signed = await fetch(
                `/api/projects/${input.projectId}/uploads/staging-multipart`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    action: 'sign',
                    key: payload.key,
                    uploadId: payload.uploadId,
                    partNumber,
                  }),
                },
              )
              if (!signed.ok) throw new Error(await readError(signed))
              if (handle.aborted) throw new Error('ABORTED')
              const signedPayload = (await signed.json()) as { url: string }
              const etag = await uploadWithRetry(
                {
                  method: 'PUT',
                  url: signedPayload.url,
                  headers: {},
                  file: input.task.file.slice(start, end),
                  onProgress: (loaded) =>
                    updateTask(input.batchId, input.task.id, {
                      loaded: loadedBeforePart + loaded,
                    }),
                  responseValue: (xhr) => xhr.getResponseHeader('ETag') ?? '',
                },
                handle,
                () => undefined,
              )
              if (!etag) {
                throw new Error(
                  'R2 CORS must expose the ETag response header for multipart uploads',
                )
              }
              parts.push({ partNumber, etag })
              loadedBeforePart = end
            }

            const completed = await fetch(
              `/api/projects/${input.projectId}/uploads/staging-multipart`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'complete',
                  key: payload.key,
                  uploadId: payload.uploadId,
                  parts,
                }),
              },
            )
            if (handle.aborted) throw new Error('ABORTED')
            if (!completed.ok) throw new Error(await readError(completed))
            return payload.key
          }

          if (!payload.url || !payload.method) {
            throw new Error('Invalid direct upload response')
          }
          await uploadWithRetry(
            {
              method: payload.method,
              url: payload.url,
              headers: {
                'Content-Type': input.task.contentType,
                ...(payload.headers ?? {}),
              },
              file: input.task.file,
              onProgress: (loaded) =>
                updateTask(input.batchId, input.task.id, { loaded }),
            },
            handle,
            () =>
              updateTask(input.batchId, input.task.id, {
                state: 'uploading',
                loaded: 0,
                error: undefined,
              }),
          )
          return payload.key
        } finally {
          xhrRef.current.delete(input.task.id)
        }
      }

      if (direct.status === 400) {
        const payload = (await direct.json().catch(() => null)) as {
          error?: string
        } | null
        if (payload?.error === 'DIRECT_UPLOAD_NOT_SUPPORTED') {
          const handle: XhrHandle = {
            current: null,
            aborted: false,
            abort: () => undefined,
          }
          xhrRef.current.set(input.task.id, handle)
          try {
            const responseText = await uploadWithRetry(
              {
                method: 'POST',
                url: `/api/projects/${input.projectId}/upload-stream`,
                headers: {
                  'X-Tailtag-Filename': encodeURIComponent(input.task.name),
                  'X-Tailtag-Relative-Path': encodeURIComponent(
                    input.task.relativePath,
                  ),
                  'X-Tailtag-Content-Type': input.task.contentType,
                  ...(input.sheetId
                    ? { 'X-Tailtag-Sheet-Id': input.sheetId }
                    : {}),
                },
                file: input.task.file,
                onProgress: (loaded) =>
                  updateTask(input.batchId, input.task.id, { loaded }),
              },
              handle,
              () => undefined,
            )
            const uploaded = JSON.parse(responseText) as { key: string }
            stagedRef.current.set(input.task.id, {
              key: uploaded.key,
              projectId: input.projectId,
            })
            return uploaded.key
          } finally {
            xhrRef.current.delete(input.task.id)
          }
        }
      }

      throw new Error(await readError(direct))
    },
    [updateTask],
  )

  const startUpload = useCallback(
    (
      batchId: string,
      projectId: string,
      sheetId: string | undefined,
      task: UploadTask,
    ) => {
      runningRef.current.add(task.id)
      updateTask(batchId, task.id, { state: 'uploading', loaded: 0 })

      void (async () => {
        try {
          const key = await uploadOne({ batchId, projectId, sheetId, task })
          updateTask(batchId, task.id, {
            state: 'processing',
            loaded: task.size,
            key,
            error: undefined,
          })
        } catch (error) {
          const message = errorMessage(error)
          updateTask(batchId, task.id, {
            state: message === 'ABORTED' ? 'cancelled' : 'error',
            error: message === 'ABORTED' ? undefined : readableError(message),
          })
          await deleteStagingForKey(task.id)
        } finally {
          runningRef.current.delete(task.id)
        }
      })()
    },
    [updateTask, uploadOne, deleteStagingForKey],
  )

  const maybeFinalize = useCallback(
    async (batchId: string) => {
      const batch = batchesRef.current.find((item) => item.id === batchId)
      if (!batch || finalizingRef.current.has(batchId)) return
      if (
        batch.tasks.some(
          (task) => task.state === 'queued' || task.state === 'uploading',
        )
      ) {
        return
      }

      const ready = batch.tasks.filter(
        (task) => task.state === 'processing' && task.key,
      )
      finalizingRef.current.add(batchId)

      try {
        if (ready.length > 0) {
          const response = await fetch(
            `/api/projects/${batch.projectId}/uploads/finalize`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                sheetId: batch.sheetId,
                files: ready.map((task) => ({
                  key: task.key,
                  filename: task.name,
                  relativePath: task.relativePath,
                  contentType: task.contentType,
                  size: task.size,
                })),
              }),
            },
          )

          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
              error?: string
            } | null
            throw new Error(payload?.error ?? 'Processing failed')
          }

          const payload = (await response.json()) as FinalizeResponse
          const stubs = new Map(
            payload.accepted.map((asset) => [asset.bundleKey, asset]),
          )
          const byBundle = new Map<string, Array<UploadTask>>()

          for (const task of ready) {
            const bundleKey = bundleKeyFor(task.name, task.relativePath)
            const list = byBundle.get(bundleKey) ?? []
            list.push(task)
            byBundle.set(bundleKey, list)
          }

          for (const [bundleKey, tasks] of byBundle) {
            const stub = stubs.get(bundleKey)
            if (!stub) {
              for (const task of tasks) {
                stagedRef.current.delete(task.id)
                updateTask(batchId, task.id, {
                  state: 'error',
                  error: 'Upload was not accepted',
                })
              }
              continue
            }
            const state =
              stub.processingState === 'ready'
                ? 'done'
                : stub.processingState === 'failed'
                  ? 'error'
                  : 'processing'
            for (const task of tasks) {
              updateTask(batchId, task.id, {
                state,
                assetId: stub.id,
                key: task.key,
                error: state === 'error' ? 'Processing failed' : undefined,
              })
            }
          }

          toast.info(
            `Queued ${ready.length} photo${ready.length === 1 ? '' : 's'} for processing`,
          )
        }
        await onCompleteRef.current.get(batchId)?.()
      } catch (error) {
        for (const task of ready) {
          updateTask(batchId, task.id, {
            state: 'error',
            error: readableError(errorMessage(error)),
          })
        }
      } finally {
        finalizingRef.current.delete(batchId)
      }
    },
    [updateTask],
  )

  useEffect(() => {
    for (const batch of batches) {
      void maybeFinalize(batch.id)
    }
  }, [batches, maybeFinalize])

  // Poll asset state for tasks that are waiting on the worker so the upload
  // panel mirrors the grid and can offer a retry once processing fails.
  useEffect(() => {
    const generation = ++pollGenerationRef.current
    let timer: ReturnType<typeof setTimeout> | undefined

    const poll = async () => {
      if (generation !== pollGenerationRef.current) return
      const pending = batches.flatMap((batch) =>
        batch.tasks
          .filter((task) => task.state === 'processing' && task.assetId)
          .map((task) => ({
            batchId: batch.id,
            projectId: batch.projectId,
            task,
          })),
      )
      if (pending.length === 0) return

      const byProject = new Map<string, Array<(typeof pending)[number]>>()
      for (const entry of pending) {
        const projectEntries = byProject.get(entry.projectId) ?? []
        projectEntries.push(entry)
        byProject.set(entry.projectId, projectEntries)
      }

      await Promise.all(
        Array.from(byProject, async ([projectId, projectEntries]) => {
          const assetIds = Array.from(
            new Set(projectEntries.map((entry) => entry.task.assetId!)),
          )
          try {
            const status = await getUploadStatus({
              data: { projectId, assetIds },
            })
            if (generation !== pollGenerationRef.current) return
            const states = new Map(
              status.map((row) => [row.assetId, row.processingState]),
            )
            for (const { batchId, task } of projectEntries) {
              const state = states.get(task.assetId!)
              if (state === 'ready') {
                updateTask(batchId, task.id, { state: 'done' })
              } else if (state === 'failed') {
                updateTask(batchId, task.id, {
                  state: 'error',
                  error: 'Processing failed',
                })
              }
            }
          } catch {
            // The asset query is the source of truth; keep polling.
          }
        }),
      )

      if (generation === pollGenerationRef.current) {
        timer = setTimeout(poll, STATUS_POLL_MS)
      }
    }

    void poll()
    return () => {
      pollGenerationRef.current += 1
      if (timer) clearTimeout(timer)
    }
  }, [batches, updateTask])

  const pump = useCallback(() => {
    const slots = MAX_CONCURRENT - runningRef.current.size
    if (slots <= 0) return

    const queued: Array<{ batch: UploadBatch; task: UploadTask }> = []
    for (const batch of batches) {
      for (const task of batch.tasks) {
        if (task.state === 'queued' && !runningRef.current.has(task.id)) {
          queued.push({ batch, task })
        }
      }
    }

    for (const { batch, task } of queued.slice(0, slots)) {
      startUpload(batch.id, batch.projectId, batch.sheetId, task)
    }
  }, [batches, startUpload])

  useEffect(() => {
    pump()
  }, [pump])

  const enqueue = useCallback((input: EnqueueInput) => {
    if (input.files.length === 0) return
    const batchId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `batch-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const tasks: Array<UploadTask> = input.files.map(
      ({ file, relativePath }) => ({
        id:
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `task-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        name: file.name,
        relativePath,
        size: file.size,
        loaded: 0,
        state: 'queued',
        contentType: contentTypeFor(file.name),
      }),
    )

    onCompleteRef.current.set(batchId, input.onComplete ?? (() => {}))
    setPanelOpen(true)
    setBatches((previous) => [
      ...previous,
      {
        id: batchId,
        projectId: input.projectId,
        sheetId: input.sheetId,
        tasks,
      },
    ])
  }, [])

  const cancelTask = useCallback((taskId: string) => {
    xhrRef.current.get(taskId)?.abort()
  }, [])

  const retryTask = useCallback(
    async (batchId: string, projectId: string, task: UploadTask) => {
      if (!task.assetId) return
      updateTask(batchId, task.id, { state: 'processing', error: undefined })
      try {
        await retryAsset({
          data: { projectId, assetId: task.assetId },
        })
      } catch (error) {
        updateTask(batchId, task.id, {
          state: 'error',
          error: readableError(errorMessage(error)),
        })
      }
    },
    [updateTask],
  )

  return (
    <UploadsContext.Provider
      value={{ enqueue, dismissBatch, cancelTask, retryTask }}
    >
      {children}
      <UploadsPanel
        batches={batches}
        open={panelOpen}
        onToggle={() => setPanelOpen((value) => !value)}
        onDismiss={dismissBatch}
        onCancel={cancelTask}
        onRetry={retryTask}
      />
    </UploadsContext.Provider>
  )
}

function UploadsPanel({
  batches,
  open,
  onToggle,
  onDismiss,
  onCancel,
  onRetry,
}: {
  batches: Array<UploadBatch>
  open: boolean
  onToggle: () => void
  onDismiss: (batchId: string) => void
  onCancel: (taskId: string) => void
  onRetry: (
    batchId: string,
    projectId: string,
    task: UploadTask,
  ) => Promise<void>
}) {
  if (batches.length === 0) return null

  const tasks = batches.flatMap((batch) => batch.tasks)
  const rows = batches.flatMap((batch) =>
    batch.tasks.map((task) => ({
      batchId: batch.id,
      projectId: batch.projectId,
      task,
    })),
  )
  const totalBytes = tasks.reduce((sum, task) => sum + task.size, 0)
  const loadedBytes = tasks.reduce((sum, task) => sum + task.loaded, 0)
  const percent =
    totalBytes > 0
      ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
      : 0
  const active = tasks.filter(
    (task) => task.state === 'uploading' || task.state === 'processing',
  ).length
  const done = tasks.filter((task) => task.state === 'done').length

  return (
    <section
      aria-label="Upload progress"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-40 w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-card/95 shadow-2xl shadow-black/40 backdrop-blur-xl"
    >
      <div className="flex items-center gap-3 border-b border-border px-3 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent">
          <UploadCloud className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium">
              {active > 0
                ? `Processing ${active} file${active === 1 ? '' : 's'}`
                : done > 0
                  ? `${done} file${done === 1 ? '' : 's'} uploaded`
                  : 'Uploads'}
            </p>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {percent}%
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {formatFileSize(loadedBytes)} of {formatFileSize(totalBytes)}
          </p>
        </div>
        <button
          type="button"
          aria-label={open ? 'Collapse uploads panel' : 'Expand uploads panel'}
          onClick={onToggle}
          className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {open ? <X className="size-4" /> : <Clock3 className="size-4" />}
        </button>
      </div>

      <div className="h-1 w-full bg-muted">
        <div
          className="h-full bg-primary transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>

      {open ? (
        <>
          <div className="max-h-64 overflow-y-auto px-2 py-2">
            {rows.map(({ batchId, projectId, task }) => {
              const taskPercent =
                task.size > 0
                  ? Math.min(100, Math.round((task.loaded / task.size) * 100))
                  : 0
              return (
                <div
                  key={task.id}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center">
                    {task.state === 'done' ? (
                      <Check className="size-4 text-emerald-400" />
                    ) : task.state === 'error' || task.state === 'cancelled' ? (
                      <AlertCircle className="size-4 text-destructive" />
                    ) : task.state === 'queued' ? (
                      <Clock3 className="size-4 text-muted-foreground" />
                    ) : (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className="truncate text-xs font-medium"
                        title={task.relativePath}
                      >
                        {task.relativePath}
                      </p>
                      <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                        {task.state === 'processing'
                          ? 'Processing'
                          : task.state === 'done'
                            ? 'Done'
                            : task.state === 'error'
                              ? 'Failed'
                              : task.state === 'cancelled'
                                ? 'Cancelled'
                                : `${taskPercent}%`}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            'h-full rounded-full transition-[width] duration-200',
                            task.state === 'done'
                              ? 'bg-emerald-400'
                              : task.state === 'error'
                                ? 'bg-destructive'
                                : 'bg-primary',
                            task.state === 'processing' && 'animate-pulse',
                          )}
                          style={{
                            width:
                              task.state === 'processing'
                                ? '100%'
                                : `${taskPercent}%`,
                          }}
                        />
                      </div>
                      <span className="w-14 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                        {formatFileSize(task.size)}
                      </span>
                    </div>
                    {task.error ? (
                      <p className="mt-0.5 truncate text-[10px] text-destructive">
                        {task.error}
                      </p>
                    ) : null}
                  </div>
                  {task.state === 'uploading' ? (
                    <button
                      type="button"
                      aria-label={`Cancel ${task.name}`}
                      onClick={() => onCancel(task.id)}
                      className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                  {task.state === 'error' && task.assetId ? (
                    <button
                      type="button"
                      aria-label={`Retry processing ${task.name}`}
                      title="Retry processing"
                      onClick={() => onRetry(batchId, projectId, task)}
                      className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <RotateCcw className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>

          <div className="flex items-center justify-between border-t border-border px-3 py-2">
            <p className="text-[10px] text-muted-foreground">
              Uploads continue in the background.
            </p>
            <div className="flex items-center gap-1">
              {batches.map((batch) => (
                <button
                  key={batch.id}
                  type="button"
                  onClick={() => onDismiss(batch.id)}
                  className="rounded px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  Clear
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </section>
  )
}

export function useUploads() {
  const context = useContext(UploadsContext)
  if (!context) {
    throw new Error('useUploads must be used inside UploadsProvider')
  }
  return context
}
