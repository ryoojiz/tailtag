import { ChevronDown, Download, FileArchive, Lock } from 'lucide-react'
import { useState } from 'react'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import type { SheetSummary } from '#/lib/types'

type Format = 'web_jpg' | 'raster_original' | 'raw_plus_originals'

type Props = {
  allCount: number
  activeSheet: SheetSummary | null
  filtersActive: boolean
  filteredCount: number
  canDownloadRaw: boolean
  canDownloadRaster: boolean
  hideRawOption?: boolean
  onRequestDownload: (scope: 'all' | 'filtered', format: Format) => void
}

export function DownloadSplitButton({
  allCount,
  activeSheet,
  filtersActive,
  filteredCount,
  canDownloadRaw,
  canDownloadRaster,
  hideRawOption = false,
  onRequestDownload,
}: Props) {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<'all' | 'filtered'>('all')
  const [format, setFormat] = useState<Format>('web_jpg')

  const split = filtersActive || Boolean(activeSheet)
  const filteredLabel = filtersActive
    ? 'Download Filtered'
    : activeSheet
      ? `Download “${activeSheet.name}”`
      : 'Download Filtered'
  const filteredTotal = filtersActive
    ? filteredCount
    : (activeSheet?.count ?? allCount)

  function request(nextScope: 'all' | 'filtered') {
    setScope(nextScope)
    setOpen(true)
  }

  return (
    <>
      {split ? (
        <div className="flex items-center">
          <Button
            size="sm"
            className="rounded-r-none border-r border-primary-foreground/20"
            onClick={() => request('filtered')}
          >
            <Download className="size-4" />
            {filteredLabel} ({filteredTotal.toLocaleString()})
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="rounded-l-none px-2">
                <ChevronDown className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Download scope</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => request('filtered')}>
                {filteredLabel} ({filteredTotal.toLocaleString()})
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => request('all')}>
                Download All ({allCount.toLocaleString()})
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            size="sm"
            variant="outline"
            className="ml-2"
            onClick={() => request('all')}
          >
            Download All ({allCount.toLocaleString()})
          </Button>
        </div>
      ) : (
        <Button size="sm" onClick={() => request('all')}>
          <Download className="size-4" />
          Download Project ({allCount.toLocaleString()})
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create download</DialogTitle>
            <DialogDescription>
              {scope === 'all'
                ? `All photos in this project (${allCount.toLocaleString()}).`
                : activeSheet && !filtersActive
                  ? `Sheet “${activeSheet.name}” (${filteredTotal.toLocaleString()}).`
                  : `Current filtered view (${filteredTotal.toLocaleString()}).`}{' '}
              Archives are organized into one folder per sheet.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-2 space-y-2">
            <FormatOption
              selected={format === 'web_jpg'}
              onSelect={() => setFormat('web_jpg')}
              title="Web preview"
              description="1600px WebP previews. Fastest for client review."
              disabled={!canDownloadRaster}
            />
            <FormatOption
              selected={format === 'raster_original'}
              onSelect={() => setFormat('raster_original')}
              title="Original high-res raster"
              description="Full-resolution JPEG/TIFF originals plus edited versions."
              disabled={!canDownloadRaster}
            />
            {!hideRawOption ? (
              <FormatOption
                selected={format === 'raw_plus_originals'}
                onSelect={() => setFormat('raw_plus_originals')}
                title="RAW + originals"
                description="Every original file, including RAW captures."
                disabled={!canDownloadRaw}
                locked={!canDownloadRaw}
              />
            ) : null}
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <FileArchive className="mr-1.5 inline size-3.5" />
            Archives are built on demand and download once ready. Large projects
            can take a minute.
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                onRequestDownload(scope, format)
                setOpen(false)
              }}
              disabled={
                format === 'web_jpg' || format === 'raster_original'
                  ? !canDownloadRaster
                  : !canDownloadRaw
              }
            >
              <Download className="size-4" />
              Start export
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function FormatOption({
  selected,
  onSelect,
  title,
  description,
  disabled,
  locked,
}: {
  selected: boolean
  onSelect: () => void
  title: string
  description: string
  disabled?: boolean
  locked?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={`flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
        selected
          ? 'border-foreground/30 bg-accent'
          : 'border-border hover:bg-accent/50'
      } disabled:cursor-not-allowed disabled:opacity-50`}
    >
      <span
        className={`mt-1 flex size-4 shrink-0 items-center justify-center rounded-full border ${
          selected
            ? 'border-foreground bg-foreground'
            : 'border-muted-foreground'
        }`}
      >
        {selected ? (
          <span className="size-1.5 rounded-full bg-background" />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium">
          {title}
          {locked ? (
            <Badge variant="muted" className="gap-1 text-[10px]">
              <Lock className="size-2.5" />
              No permission
            </Badge>
          ) : null}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {description}
        </span>
      </span>
    </button>
  )
}
