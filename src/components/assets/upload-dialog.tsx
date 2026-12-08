import { FileImage, FolderOpen, UploadCloud, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { useUploads } from '#/components/uploads/upload-manager'
import type { SheetSummary } from '#/lib/types'
import { cn, formatFileSize } from '#/lib/utils'

const ACCEPT =
  '.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif,.avif,.bmp,.gif,.arw,.cr2,.cr3,.nef,.raf,.orf,.rw2,.dng,.3fr,.erf,.iiq,.mef,.mos,.pef,.rwl,.sr2,.srf,.srw,.x3f'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  sheets: Array<SheetSummary>
  onUploaded: () => Promise<void>
}

export function UploadDialog({
  open,
  onOpenChange,
  projectId,
  sheets,
  onUploaded,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const { enqueue } = useUploads()
  const [files, setFiles] = useState<Array<File>>([])
  const [sheetId, setSheetId] = useState('unfiled')
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '')
    folderInputRef.current?.setAttribute('directory', '')
  }, [])

  useEffect(() => {
    if (!open) return
    setFiles([])
    setSheetId('unfiled')
    setDragging(false)
    setError(null)
  }, [open])

  function addFiles(incoming: FileList | Array<File>) {
    const next = Array.from(incoming).filter((file) =>
      supportedExtension(file.name),
    )
    if (next.length === 0) {
      setError('No supported RAW or raster files were selected.')
      return
    }
    setError(null)
    setFiles((previous) => dedupeFiles([...previous, ...next]))
  }

  function startUpload() {
    if (files.length === 0) return

    enqueue({
      projectId,
      sheetId: sheetId === 'unfiled' ? undefined : sheetId,
      files: files.map((file) => ({
        file,
        relativePath: relativePathFor(file),
      })),
      onComplete: onUploaded,
    })

    setFiles([])
    setError(null)
    onOpenChange(false)
    toast.success(
      `Uploading ${files.length} file${files.length === 1 ? '' : 's'}`,
      {
        description: 'Keep working — progress is shown in the corner.',
      },
    )
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload photos</DialogTitle>
          <DialogDescription>
            RAW and raster files with the same base name are bundled into one
            asset. Previews are generated automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label>Destination sheet</Label>
            <Select value={sheetId} onValueChange={setSheetId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unfiled">Unfiled (default)</SelectItem>
                {sheets.map((sheet) => (
                  <SelectItem key={sheet.id} value={sheet.id}>
                    {sheet.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              addFiles(event.dataTransfer.files)
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              dragging
                ? 'border-foreground/40 bg-accent/70'
                : 'border-border bg-background/40 hover:bg-accent/40',
            )}
          >
            <UploadCloud className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">
              Drop files here or click to browse
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              JPEG, PNG, WebP, TIFF, HEIC, and common RAW formats
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => {
                  event.stopPropagation()
                  fileInputRef.current?.click()
                }}
              >
                <FileImage className="size-4" />
                Add files
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => {
                  event.stopPropagation()
                  folderInputRef.current?.click()
                }}
              >
                <FolderOpen className="size-4" />
                Add folder
              </Button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files)
              event.target.value = ''
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files)
              event.target.value = ''
            }}
          />

          {files.length > 0 ? (
            <div className="rounded-lg border border-border">
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">
                    {files.length.toLocaleString()} file
                    {files.length === 1 ? '' : 's'}
                  </span>
                  <Badge variant="muted">{formatFileSize(totalBytes)}</Badge>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setFiles([])}
                >
                  Clear
                </Button>
              </div>
              <div className="max-h-36 overflow-y-auto p-1">
                {files.slice(0, 30).map((file) => (
                  <div
                    key={`${file.name}-${file.lastModified}-${file.size}`}
                    className="flex items-center gap-2 rounded px-2 py-1 text-xs text-muted-foreground"
                  >
                    <FileImage className="size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {relativePathFor(file)}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatFileSize(file.size)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      className="rounded p-0.5 hover:bg-accent hover:text-foreground"
                      onClick={() =>
                        setFiles((previous) =>
                          previous.filter((item) => item !== file),
                        )
                      }
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
                {files.length > 30 ? (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    +{files.length - 30} more
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={startUpload} disabled={files.length === 0}>
            <UploadCloud className="size-4" />
            {`Upload ${files.length > 0 ? files.length.toLocaleString() : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function supportedExtension(filename: string) {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  return ACCEPT.split(',').includes(`.${extension}`)
}

function dedupeFiles(files: Array<File>) {
  const seen = new Set<string>()
  return files.filter((file) => {
    const key = `${relativePathFor(file)}:${file.size}:${file.lastModified}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function relativePathFor(file: File) {
  return (
    (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
    file.name
  )
}
