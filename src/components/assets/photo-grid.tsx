import { useVirtualizer } from '@tanstack/react-virtual'
import {
  FolderInput,
  Heart,
  ImageOff,
  Images,
  Loader2,
  RotateCcw,
  SearchX,
  Star,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { UserAvatar } from '#/components/common/user-avatar'
import { AssetDownloadMenu } from '#/components/assets/asset-download-menu'
import type { AssetDownloadFormat } from '#/components/assets/asset-download-menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#/components/ui/alert-dialog'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import type { AssetSearch } from '#/lib/search'
import type {
  AssetCullPatch,
  AssetListItem,
  CullMode,
  CullStatus,
  SheetSummary,
} from '#/lib/types'
import { cn } from '#/lib/utils'
import { CULL_STATUS_META } from './cull-status'
import { useDeleteAssets } from './use-delete-assets'
import { useMoveAssets } from './use-move-assets'
import { useRetryAsset } from './use-retry-asset'
import { useCullAssets } from './use-cull-assets'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'

const GAP = 12
const MIN_CARD_WIDTH = 208
const MAX_COLUMNS = 6

type Props = {
  projectId: string
  search: AssetSearch
  assets: Array<AssetListItem>
  canTag: boolean
  canDeleteAny: boolean
  canManageProject: boolean
  isReadOnly?: boolean
  lightboxOpen?: boolean
  allowFavorites?: boolean
  canDownloadRaw?: boolean
  canDownloadRaster?: boolean
  onDownloadSelected?: (
    assetIds: Array<string>,
    format: AssetDownloadFormat,
  ) => void
  onToggleFavorite?: (assetId: string, favorite: boolean) => void
  favoritePending?: boolean
  sheets: Array<SheetSummary>
  defaultCullMode: CullMode
  loading: boolean
  filtersActive: boolean
  onUpload: () => void
  onClearFilters: () => void
  onOpenAsset: (asset: AssetListItem) => void
}

export function PhotoGrid({
  projectId,
  search,
  assets,
  canTag,
  canDeleteAny,
  canManageProject,
  isReadOnly = false,
  lightboxOpen = false,
  allowFavorites = false,
  canDownloadRaw = false,
  canDownloadRaster = false,
  onDownloadSelected,
  onToggleFavorite,
  favoritePending = false,
  sheets,
  defaultCullMode,
  loading,
  filtersActive,
  onUpload,
  onClearFilters,
  onOpenAsset,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const savedScrollTopRef = useRef<number | null>(null)
  const savedWindowScrollYRef = useRef<number | null>(null)
  const [cullMode, setCullMode] = useState<CullMode>(defaultCullMode)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const selectionAnchorIndex = useRef<number | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<
    'selected' | 'tagged' | null
  >(null)
  const hasAssets = assets.length > 0
  // Re-observe the scroll container when the grid comes back from the empty
  // state so a stale/zero width never locks the layout to one column.
  const containerWidth = useElementWidth(scrollRef, hasAssets)
  const [focusedIndex, setFocusedIndex] = useState(0)
  const availableWidth = Math.max(0, containerWidth - 24)

  const columns = Math.max(
    1,
    Math.min(
      MAX_COLUMNS,
      Math.floor((availableWidth + GAP) / (MIN_CARD_WIDTH + GAP)),
    ),
  )
  const cardWidth = Math.max(
    MIN_CARD_WIDTH,
    Math.floor((availableWidth - GAP * (columns - 1)) / columns),
  )
  const imageHeight = Math.round((cardWidth * 3) / 4)
  const rowHeight = imageHeight + 60 + GAP
  const rowCount = Math.ceil(assets.length / columns)

  const cullMutation = useCullAssets(projectId, search)
  const deleteMutation = useDeleteAssets(projectId)
  const moveMutation = useMoveAssets(projectId)
  const retryMutation = useRetryAsset(projectId)
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set())
  const canSelectAssets =
    canDeleteAny || canManageProject || Boolean(onDownloadSelected)

  function retryAsset(assetId: string) {
    setRetryingIds((previous) => new Set(previous).add(assetId))
    retryMutation.mutate(assetId, {
      onSettled: () => {
        setRetryingIds((previous) => {
          const next = new Set(previous)
          next.delete(assetId)
          return next
        })
      },
    })
  }

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 5,
  })

  useEffect(() => {
    setFocusedIndex((current) =>
      assets.length === 0 ? 0 : Math.min(current, assets.length - 1),
    )
  }, [assets.length])

  useEffect(() => {
    setCullMode(defaultCullMode)
  }, [defaultCullMode])

  useEffect(() => {
    setSelectedIds(new Set())
    selectionAnchorIndex.current = null
  }, [search])

  // Row heights depend on the measured width. When the virtualizer remounts
  // after an empty filter result its cached measurements are stale, so force a
  // recalculation as soon as the column count/row height (re)settles.
  useLayoutEffect(() => {
    virtualizer.measure()
  }, [virtualizer, columns, rowHeight, hasAssets])

  useLayoutEffect(() => {
    if (lightboxOpen || savedScrollTopRef.current === null) return
    const scrollTop = savedScrollTopRef.current
    const windowScrollY = savedWindowScrollYRef.current
    const frame = window.requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollTop
      if (windowScrollY !== null) window.scrollTo(window.scrollX, windowScrollY)
      savedScrollTopRef.current = null
      savedWindowScrollYRef.current = null
    })
    return () => window.cancelAnimationFrame(frame)
  }, [lightboxOpen])

  useEffect(() => {
    if (
      lightboxOpen ||
      savedScrollTopRef.current !== null ||
      assets.length === 0
    )
      return
    virtualizer.scrollToIndex(Math.floor(focusedIndex / columns), {
      align: 'auto',
    })
  }, [focusedIndex, columns, virtualizer, assets.length, lightboxOpen])

  function patchAsset(ids: Array<string>, patch: AssetCullPatch) {
    if (!canTag) return
    cullMutation.mutate({ assetIds: ids, patch })
  }

  function toggleSelected(
    assetId: string,
    index: number,
    selected: boolean,
    shiftKey: boolean,
  ) {
    const anchorIndex = selectionAnchorIndex.current
    if (shiftKey && anchorIndex !== null) {
      const start = Math.min(anchorIndex, index)
      const end = Math.max(anchorIndex, index)
      setSelectedIds((previous) => {
        const next = new Set(previous)
        for (let rangeIndex = start; rangeIndex <= end; rangeIndex += 1) {
          const asset = assets[rangeIndex]
          next.add(asset.id)
        }
        return next
      })
      return
    }

    selectionAnchorIndex.current = index
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (selected) next.add(assetId)
      else next.delete(assetId)
      return next
    })
  }

  function selectAllVisible() {
    setSelectedIds((previous) =>
      previous.size === assets.length
        ? new Set()
        : new Set(assets.map((asset) => asset.id)),
    )
  }

  function openAsset(asset: AssetListItem) {
    savedScrollTopRef.current = scrollRef.current?.scrollTop ?? 0
    savedWindowScrollYRef.current = window.scrollY
    onOpenAsset(asset)
  }

  function moveAssets(assetIds: Array<string>, sheetId: string) {
    moveMutation.mutate(
      { assetIds, sheetId },
      {
        onSuccess: () => {
          setSelectedIds((previous) => {
            const next = new Set(previous)
            for (const assetId of assetIds) next.delete(assetId)
            return next
          })
        },
      },
    )
  }

  function confirmDelete() {
    if (deleteDialog === 'selected') {
      deleteMutation.mutate(
        { assetIds: Array.from(selectedIds) },
        {
          onSuccess: () => {
            setSelectedIds(new Set())
            setDeleteDialog(null)
          },
        },
      )
    } else if (deleteDialog === 'tagged') {
      deleteMutation.mutate(
        { deleteTagged: true },
        { onSuccess: () => setDeleteDialog(null) },
      )
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button, input, select')) return
    if (assets.length === 0 || focusedIndex >= assets.length) return

    const current = assets[focusedIndex]
    const key = event.key
    const lower = key.toLowerCase()

    if (key === 'ArrowRight') {
      event.preventDefault()
      setFocusedIndex((index) => Math.min(index + 1, assets.length - 1))
      return
    }
    if (key === 'ArrowLeft') {
      event.preventDefault()
      setFocusedIndex((index) => Math.max(index - 1, 0))
      return
    }
    if (key === 'ArrowDown') {
      event.preventDefault()
      setFocusedIndex((index) => Math.min(index + columns, assets.length - 1))
      return
    }
    if (key === 'ArrowUp') {
      event.preventDefault()
      setFocusedIndex((index) => Math.max(index - columns, 0))
      return
    }
    if (key === 'Home') {
      event.preventDefault()
      setFocusedIndex(0)
      return
    }
    if (key === 'End') {
      event.preventDefault()
      setFocusedIndex(Math.max(assets.length - 1, 0))
      return
    }

    if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      if (current.processingState === 'failed') {
        if (!isReadOnly) retryAsset(current.id)
        return
      }
      if (
        current.processingState === 'processing' ||
        current.processingState === 'uploading'
      ) {
        return
      }
      openAsset(current)
      return
    }

    if (!canTag) return

    if (/^[0-5]$/.test(key)) {
      event.preventDefault()
      patchAsset([current.id], { rating: Number(key) })
      return
    }

    if (lower === 'x' || key === 'Delete') {
      event.preventDefault()
      patchAsset([current.id], { cullStatus: 'delete' })
      return
    }
    if (lower === 'e') {
      event.preventDefault()
      patchAsset([current.id], { cullStatus: 'needs_edit' })
      return
    }
    if (lower === 'o') {
      event.preventDefault()
      patchAsset([current.id], { cullStatus: 'okay' })
      return
    }
    if (lower === 'u') {
      event.preventDefault()
      patchAsset([current.id], { cullStatus: 'untagged' })
    }
  }

  const showEmptyState = assets.length === 0 && !loading

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card/25">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Images className="size-3.5" />
          {assets.length.toLocaleString()} photo
          {assets.length === 1 ? '' : 's'} in view
          {loading ? <Loader2 className="size-3 animate-spin" /> : null}
          {!isReadOnly ? (
            <span className="ml-2 inline-flex items-center rounded-md border border-border bg-background p-0.5">
              {(['stars', 'status'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={cullMode === option}
                  onClick={() => setCullMode(option)}
                  className={cn(
                    'rounded px-2 py-0.5 text-[10px] capitalize transition-colors',
                    cullMode === option
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {option === 'stars' ? 'Stars' : 'Status'}
                </button>
              ))}
            </span>
          ) : null}
        </span>
        <span className="hidden items-center gap-2 sm:inline-flex">
          {!isReadOnly ? (
            <>
              <Kbd>←↑↓→</Kbd> move
              {cullMode === 'stars' ? (
                <>
                  <Kbd>1–5</Kbd> rating
                  <Kbd>0</Kbd> clear
                </>
              ) : (
                <>
                  <Kbd>E</Kbd> edit
                  <Kbd>O</Kbd> okay
                </>
              )}
              <Kbd>X</Kbd> delete
            </>
          ) : null}
          <Kbd>Enter</Kbd> preview
        </span>
      </div>

      {canSelectAssets ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={selectAllVisible}
            disabled={assets.length === 0}
          >
            {selectedIds.size === assets.length && assets.length > 0
              ? 'Clear selection'
              : 'Select all in view'}
          </Button>
          {selectedIds.size > 0 ? (
            <>
              {!onDownloadSelected ? (
                <span className="text-xs text-muted-foreground">
                  {selectedIds.size} selected
                </span>
              ) : null}
              {canManageProject ? (
                <SheetAssignmentMenu
                  sheets={sheets}
                  label="Move selected to"
                  disabled={moveMutation.isPending}
                  onAssign={(sheetId) =>
                    moveAssets(Array.from(selectedIds), sheetId)
                  }
                />
              ) : null}
              {canDeleteAny ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className={cn('h-7 text-xs', !canManageProject && 'ml-auto')}
                  onClick={() => setDeleteDialog('selected')}
                  disabled={deleteMutation.isPending}
                >
                  <Trash2 className="size-3.5" />
                  Delete selected
                </Button>
              ) : null}
            </>
          ) : null}
          {canDeleteAny ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className={cn(
                'h-7 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive',
                selectedIds.size === 0 && 'ml-auto',
              )}
              onClick={() => setDeleteDialog('tagged')}
              disabled={deleteMutation.isPending}
            >
              <Trash2 className="size-3.5" />
              Delete all tagged “Delete”
            </Button>
          ) : null}
        </div>
      ) : null}

      <div
        ref={scrollRef}
        role="grid"
        tabIndex={0}
        aria-label="Photo culling grid"
        onKeyDown={handleKeyDown}
        className="relative overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        style={{ height: 'max(420px, calc(100vh - 21rem))' }}
      >
        {showEmptyState ? (
          <div className="flex min-h-[420px] flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl border border-dashed border-border bg-background/50">
              {filtersActive ? (
                <SearchX className="size-7 text-muted-foreground" />
              ) : (
                <Images className="size-7 text-muted-foreground" />
              )}
            </div>
            <h2 className="mt-5 text-lg font-medium">
              {filtersActive
                ? 'No photos match these filters'
                : isReadOnly
                  ? 'No photos in this gallery'
                  : 'No photos yet'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              {filtersActive
                ? 'Reset the filters or switch sheets to see more of the project.'
                : isReadOnly
                  ? 'There are no deliverable photos in the shared sheets.'
                  : 'Drop RAW and JPEG files with matching base names to bundle them into one cull entry.'}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {filtersActive ? (
                <Button variant="outline" onClick={onClearFilters}>
                  Clear filters
                </Button>
              ) : !isReadOnly ? (
                <Button onClick={onUpload}>
                  <UploadCloud className="size-4" />
                  Upload photos
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div
            className="relative w-full px-3 py-3"
            style={{ height: virtualizer.getTotalSize() + 24 }}
          >
            {virtualizer.getVirtualItems().map((row) => {
              const start = row.index * columns
              const rowAssets = assets.slice(start, start + columns)

              return (
                <div
                  key={row.key}
                  className="absolute left-3 flex"
                  style={{
                    top: row.start + 12,
                    gap: GAP,
                  }}
                >
                  {rowAssets.map((asset, columnIndex) => {
                    const index = start + columnIndex
                    return (
                      <AssetCard
                        key={asset.id}
                        asset={asset}
                        width={cardWidth}
                        imageHeight={imageHeight}
                        focused={index === focusedIndex}
                        canTag={canTag}
                        canDeleteAny={canDeleteAny}
                        canManageProject={canManageProject}
                        isReadOnly={isReadOnly}
                        allowFavorites={allowFavorites}
                        favoritePending={favoritePending}
                        sheets={sheets}
                        canSelect={canSelectAssets}
                        selected={selectedIds.has(asset.id)}
                        mode={cullMode}
                        onFocus={() => {
                          setFocusedIndex(index)
                          scrollRef.current?.focus({ preventScroll: true })
                        }}
                        onOpen={() => {
                          openAsset(asset)
                        }}
                        onFavorite={() =>
                          onToggleFavorite?.(asset.id, !asset.isFavorite)
                        }
                        onRating={(rating) =>
                          patchAsset([asset.id], { rating })
                        }
                        onStatus={(cullStatus) =>
                          patchAsset([asset.id], { cullStatus })
                        }
                        onSelect={(selected, shiftKey) =>
                          toggleSelected(asset.id, index, selected, shiftKey)
                        }
                        onAssign={(sheetId) => moveAssets([asset.id], sheetId)}
                        onRetry={() => retryAsset(asset.id)}
                        retrying={retryingIds.has(asset.id)}
                        onDelete={() =>
                          deleteMutation.mutate({ assetIds: [asset.id] })
                        }
                      />
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}
      </div>
      <AlertDialog
        open={deleteDialog !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteDialog(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteDialog === 'tagged'
                ? 'Delete all photos tagged Delete?'
                : `Delete ${selectedIds.size} selected photo${selectedIds.size === 1 ? '' : 's'}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              These photos will be removed from the project. This can’t be
              undone from the current interface.
              {deleteDialog === 'tagged'
                ? ' This applies to every photo tagged Delete in the project, regardless of the current filters or sheet.'
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(event) => {
                event.preventDefault()
                confirmDelete()
              }}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {selectedIds.size > 0 && onDownloadSelected ? (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-border bg-background/95 px-3 py-2 shadow-xl backdrop-blur">
          <span className="text-xs text-muted-foreground">
            {selectedIds.size} selected
          </span>
          <AssetDownloadMenu
            count={selectedIds.size}
            canDownloadRaw={canDownloadRaw}
            canDownloadRaster={canDownloadRaster}
            onDownload={(format) =>
              onDownloadSelected(Array.from(selectedIds), format)
            }
          />
        </div>
      ) : null}
    </div>
  )
}

function AssetCard({
  asset,
  width,
  imageHeight,
  focused,
  canTag,
  canDeleteAny,
  canManageProject,
  isReadOnly,
  allowFavorites,
  favoritePending,
  sheets,
  canSelect,
  selected,
  mode,
  onFocus,
  onOpen,
  onFavorite,
  onRating,
  onStatus,
  onSelect,
  onAssign,
  onRetry,
  retrying,
  onDelete,
}: {
  asset: AssetListItem
  width: number
  imageHeight: number
  focused: boolean
  canTag: boolean
  canDeleteAny: boolean
  canManageProject: boolean
  isReadOnly: boolean
  allowFavorites: boolean
  favoritePending: boolean
  sheets: Array<SheetSummary>
  canSelect: boolean
  selected: boolean
  mode: CullMode
  onFocus: () => void
  onOpen: () => void
  onFavorite: () => void
  onRating: (rating: number) => void
  onStatus: (status: CullStatus) => void
  onSelect: (selected: boolean, shiftKey: boolean) => void
  onAssign: (sheetId: string) => void
  onRetry: () => void
  retrying: boolean
  onDelete: () => void
}) {
  const shiftClickRef = useRef(false)
  const isProcessing =
    asset.processingState === 'processing' ||
    asset.processingState === 'uploading'
  const isFailed = asset.processingState === 'failed'

  return (
    <div
      role="gridcell"
      aria-selected={focused}
      style={{ width }}
      onClick={() => {
        if (isProcessing || isFailed) return
        onFocus()
        onOpen()
      }}
      className={cn(
        'group cursor-pointer overflow-hidden rounded-xl border bg-background/60 transition-colors',
        focused
          ? 'border-foreground/40 ring-2 ring-foreground/25'
          : 'border-border hover:border-foreground/20',
        isProcessing && 'cursor-wait',
        (isProcessing || isFailed) && 'border-muted-foreground/30',
        asset.cullStatus === 'delete' && 'opacity-55',
      )}
    >
      <div
        className="relative overflow-hidden bg-muted"
        style={{ height: imageHeight }}
      >
        {isProcessing && !asset.thumbUrl ? (
          <div className="flex size-full animate-pulse flex-col items-center justify-center gap-2 bg-muted">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
            <span className="text-[10px] text-muted-foreground">
              Processing
            </span>
          </div>
        ) : asset.thumbUrl ? (
          <img
            src={asset.thumbUrl}
            alt={asset.displayName}
            loading="lazy"
            decoding="async"
            className={cn(
              'size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]',
              isProcessing && 'opacity-60',
            )}
          />
        ) : isFailed ? (
          <div className="flex size-full flex-col items-center justify-center gap-1 bg-muted text-muted-foreground">
            <ImageOff className="size-6" />
            <span className="text-[10px]">Preview unavailable</span>
          </div>
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <ImageOff className="size-6" />
          </div>
        )}

        {isProcessing || (isFailed && !isReadOnly) ? (
          <div className="absolute left-1/2 top-2 z-10 -translate-x-1/2">
            {isProcessing ? (
              <Badge className="border-black/30 bg-black/70 text-[9px] text-white backdrop-blur">
                <Loader2 className="mr-1 size-2.5 animate-spin" />
                Processing
              </Badge>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={retrying}
                aria-label={`Retry processing ${asset.displayName}`}
                onClick={(event) => {
                  event.stopPropagation()
                  onRetry()
                }}
                className="h-6 gap-1 border-black/30 bg-black/70 text-[9px] text-white backdrop-blur hover:bg-black/85 hover:text-white"
              >
                <RotateCcw
                  className={cn('size-3', retrying && 'animate-spin')}
                />
                {retrying ? 'Retrying' : 'Retry'}
              </Button>
            )}
          </div>
        ) : null}

        <div className="absolute left-2 top-2 flex gap-1">
          {asset.hasRaw && !isReadOnly ? (
            <Badge className="border-black/30 bg-black/65 text-[9px] text-white backdrop-blur">
              RAW
            </Badge>
          ) : null}
          {asset.hasRaster ? (
            <Badge className="border-black/30 bg-black/65 text-[9px] text-white backdrop-blur">
              JPG
            </Badge>
          ) : null}
          {asset.hasEdited ? (
            <Badge className="border-black/30 bg-black/65 text-[9px] text-white backdrop-blur">
              EDIT
            </Badge>
          ) : null}
        </div>

        <Badge
          variant="outline"
          className={cn(
            'absolute right-2 top-2 border text-[9px] backdrop-blur',
            CULL_STATUS_META[asset.cullStatus].className,
          )}
        >
          {CULL_STATUS_META[asset.cullStatus].label}
        </Badge>

        {asset.capturedAt ? (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2.5 pb-1.5 pt-6 text-[10px] text-white/80">
            {formatCaptureTime(asset.capturedAt)}
          </div>
        ) : null}
      </div>

      <div className="space-y-1 px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          {canSelect ? (
            <Checkbox
              checked={selected}
              aria-label={`Select ${asset.displayName}`}
              onPointerDown={(event) => {
                shiftClickRef.current = event.shiftKey
              }}
              onClick={(event) => event.stopPropagation()}
              onCheckedChange={(checked) => {
                onSelect(checked === true, shiftClickRef.current)
                shiftClickRef.current = false
              }}
              className="size-3.5"
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate text-xs font-medium">
            {asset.displayName}
          </span>
          {allowFavorites ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={
                asset.isFavorite ? 'Remove from favorites' : 'Add to favorites'
              }
              aria-pressed={asset.isFavorite}
              disabled={favoritePending}
              onClick={(event) => {
                event.stopPropagation()
                onFavorite()
              }}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-rose-400 disabled:opacity-50"
            >
              <Heart
                className={cn(
                  'size-3.5',
                  asset.isFavorite && 'fill-rose-400 text-rose-400',
                )}
              />
            </button>
          ) : null}
          {canManageProject ? (
            <SheetAssignmentMenu
              sheets={sheets}
              iconOnly
              disabledSheetId={asset.sheetId}
              label={`Move ${asset.displayName} to`}
              onAssign={onAssign}
            />
          ) : null}
          {canDeleteAny ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Quick delete ${asset.displayName}`}
              title="Quick delete"
              onClick={(event) => {
                event.stopPropagation()
                onDelete()
              }}
              className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
          {!isReadOnly ? (
            <div
              className={cn(
                'flex shrink-0 items-center',
                mode === 'stars'
                  ? 'rounded-md bg-accent/60 px-0.5'
                  : 'opacity-70',
              )}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  tabIndex={-1}
                  aria-label={`Rate ${value} star${value === 1 ? '' : 's'}`}
                  disabled={!canTag}
                  onClick={(event) => {
                    event.stopPropagation()
                    onFocus()
                    onRating(asset.rating === value ? 0 : value)
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                  className="rounded-sm p-0.5 text-muted-foreground disabled:cursor-default"
                >
                  <Star
                    className={cn(
                      'size-3',
                      value <= asset.rating && 'fill-amber-300 text-amber-300',
                    )}
                  />
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <UserAvatar
              name={asset.photographerName ?? 'Unassigned'}
              image={asset.photographerImage}
              className="size-4 shrink-0"
            />
            <span className="truncate">
              {asset.photographerName ?? asset.cameraLabel ?? 'Unassigned'}
            </span>
          </span>
          <div
            className={cn(
              'flex shrink-0 items-center gap-1',
              mode === 'status' ? 'rounded-md bg-accent/60 px-1' : '',
            )}
          >
            {canTag && !isReadOnly ? (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Mark needs edit"
                  onClick={(event) => {
                    event.stopPropagation()
                    onFocus()
                    onStatus('needs_edit')
                  }}
                  className="rounded px-1 hover:bg-accent hover:text-foreground"
                >
                  Edit
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Mark okay"
                  onClick={(event) => {
                    event.stopPropagation()
                    onFocus()
                    onStatus('okay')
                  }}
                  className="rounded px-1 hover:bg-accent hover:text-foreground"
                >
                  Okay
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Mark for deletion"
                  onClick={(event) => {
                    event.stopPropagation()
                    onFocus()
                    onStatus('delete')
                  }}
                  className="rounded px-1 hover:bg-destructive/20 hover:text-red-300"
                >
                  Del
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function SheetAssignmentMenu({
  sheets,
  label,
  onAssign,
  iconOnly = false,
  disabledSheetId,
  disabled = false,
}: {
  sheets: Array<SheetSummary>
  label: string
  onAssign: (sheetId: string) => void
  iconOnly?: boolean
  disabledSheetId?: string
  disabled?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant={iconOnly ? 'ghost' : 'outline'}
          aria-label={label}
          title={label}
          disabled={disabled}
          className={cn(
            iconOnly
              ? 'size-6 p-0 text-muted-foreground hover:text-foreground'
              : 'h-7 text-xs',
          )}
          onClick={(event) => event.stopPropagation()}
        >
          <FolderInput className="size-3.5" />
          {iconOnly ? null : label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Choose a sheet</DropdownMenuLabel>
        {sheets.map((sheet) => (
          <DropdownMenuItem
            key={sheet.id}
            disabled={sheet.id === disabledSheetId}
            onSelect={() => onAssign(sheet.id)}
          >
            {sheet.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-background px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
      {children}
    </kbd>
  )
}

function useElementWidth(ref: RefObject<HTMLElement | null>, active = true) {
  const [width, setWidth] = useState(1200)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !active) return

    const measure = () => {
      const next = element.clientWidth || element.getBoundingClientRect().width
      if (next > 0) setWidth(next)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, active])

  return width
}

function formatCaptureTime(value: string) {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}
