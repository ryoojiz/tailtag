import {
  Calendar,
  Camera,
  ChartNoAxesColumnIncreasing,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal,
  FileStack,
  Heart,
  ImageOff,
  Info,
  Loader2,
  MapPin,
  RotateCcw,
  RotateCw,
  Star,
  Sun,
  User,
  X,
  ZoomIn,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, PointerEvent, WheelEvent } from 'react'
import { AssetDownloadMenu } from '#/components/assets/asset-download-menu'
import type { AssetDownloadFormat } from '#/components/assets/asset-download-menu'
import { UserAvatar } from '#/components/common/user-avatar'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '#/components/ui/tooltip'
import type { AssetSearch } from '#/lib/search'
import type { AssetListItem, CullStatus } from '#/lib/types'
import { cn } from '#/lib/utils'
import { CULL_STATUS_META } from './cull-status'
import { useCullAssets } from './use-cull-assets'

type Props = {
  assets: Array<AssetListItem>
  activeId: string | null
  projectId: string
  search: AssetSearch
  canTag: boolean
  isReadOnly?: boolean
  allowFavorite?: boolean
  allowAnnotations?: boolean
  canDownloadRaw?: boolean
  canDownloadRaster?: boolean
  onDownloadAsset?: (assetId: string, format: AssetDownloadFormat) => void
  favoritePending?: boolean
  onToggleFavorite?: () => void
  onAddAnnotation?: (position: { xPct: number; yPct: number }) => void
  onClose: () => void
}

/**
 * Full-screen photo preview with edge navigation. It walks the same filtered
 * asset list as the culling grid, so arrows/buttons always stay in sync with
 * what the photographer is currently viewing.
 */
export function CullingLightbox({
  assets,
  activeId,
  projectId,
  search,
  canTag,
  isReadOnly = false,
  allowFavorite = false,
  allowAnnotations = false,
  canDownloadRaw = false,
  canDownloadRaster = false,
  onDownloadAsset,
  favoritePending = false,
  onToggleFavorite,
  onAddAnnotation,
  onClose,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const clippingCanvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{
    pointerId: number
    x: number
    y: number
    panX: number
    panY: number
    moved: boolean
  } | null>(null)
  const draggedSincePointerDownRef = useRef(false)
  const pointerPositionRef = useRef<{ x: number; y: number } | null>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 })
  const [zoomScale, setZoomScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [rotation, setRotation] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [fitMode, setFitMode] = useState<'fit' | 'fill'>('fit')
  const [histogramOpen, setHistogramOpen] = useState(false)
  const [clippingEnabled, setClippingEnabled] = useState(false)
  const [annotationMode, setAnnotationMode] = useState(false)
  const [analysis, setAnalysis] = useState<ImageAnalysis | null>(null)
  const [analysisError, setAnalysisError] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [localActiveId, setLocalActiveId] = useState(activeId)
  const [displayedAsset, setDisplayedAsset] = useState<AssetListItem | null>(
    null,
  )
  const [previousDisplayedAsset, setPreviousDisplayedAsset] =
    useState<AssetListItem | null>(null)
  const displayedAssetRef = useRef<AssetListItem | null>(null)
  const previousDisplayedAssetRef = useRef<AssetListItem | null>(null)
  const displayedImageRef = useRef<HTMLImageElement | null>(null)
  const previewCacheRef = useRef(new Map<string, Promise<HTMLImageElement>>())
  const cullMutation = useCullAssets(projectId, search)
  const index = assets.findIndex((item) => item.id === localActiveId)
  const asset = index >= 0 ? assets[index] : null
  const transitioning = Boolean(
    asset && displayedAsset && asset.id !== displayedAsset.id,
  )
  const isOpen = Boolean(asset)
  const baseSize = getDisplaySize(naturalSize, stageSize, fitMode, rotation)
  const zoomed = Math.abs(zoomScale - 1) > 0.001
  const loupeScale =
    baseSize.width > 0 && naturalSize.width > 0
      ? naturalSize.width / baseSize.width
      : 1
  const scale = zoomScale

  useEffect(() => {
    setLocalActiveId(activeId)
  }, [activeId])

  const loadPreview = useCallback((previewAsset: AssetListItem) => {
    if (!previewAsset.previewUrl) {
      return Promise.resolve(new Image())
    }
    const cached = previewCacheRef.current.get(previewAsset.previewUrl)
    if (cached) return cached

    const image = new Image()
    image.decoding = 'async'
    image.src = previewAsset.previewUrl
    const decoded = image.decode().then(
      () => image,
      () => image,
    )
    previewCacheRef.current.set(previewAsset.previewUrl, decoded)
    return decoded
  }, [])

  const clampPan = useCallback(
    (x: number, y: number) =>
      clampImagePan(
        x,
        y,
        baseSize.width * scale,
        baseSize.height * scale,
        stageSize.width,
        stageSize.height,
        rotation,
      ),
    [
      baseSize.height,
      baseSize.width,
      rotation,
      scale,
      stageSize.height,
      stageSize.width,
    ],
  )

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const observer = new ResizeObserver(([entry]) => {
      setStageSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [isOpen])

  useEffect(() => {
    setZoomScale(1)
    setPan({ x: 0, y: 0 })
    setRotation(0)
    setFlipped(false)
    setFitMode('fit')
    setHistogramOpen(false)
    setClippingEnabled(false)
    setAnnotationMode(false)
    setAnalysis(null)
    setAnalysisError(false)
  }, [asset?.id])

  const loadAnalysis = useCallback(
    (image: HTMLImageElement, includeClipping: boolean) => {
      if (!image.naturalWidth || !image.naturalHeight) return
      setAnalysisError(false)
      try {
        const sampleCanvas = document.createElement('canvas')
        const sampleWidth = Math.min(128, image.naturalWidth)
        const sampleHeight = Math.max(
          1,
          Math.round((image.naturalHeight * sampleWidth) / image.naturalWidth),
        )
        sampleCanvas.width = sampleWidth
        sampleCanvas.height = sampleHeight
        const context = sampleCanvas.getContext('2d', {
          willReadFrequently: true,
        })
        if (!context) throw new Error('Canvas is unavailable')
        context.drawImage(image, 0, 0, sampleWidth, sampleHeight)
        const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight)
        const bins = createHistogram()
        let overlay: ImageData | undefined
        let clippingContext: CanvasRenderingContext2D | null = null
        if (includeClipping) {
          const clippingCanvas = document.createElement('canvas')
          clippingCanvas.width = sampleWidth
          clippingCanvas.height = sampleHeight
          clippingContext = clippingCanvas.getContext('2d')
          if (!clippingContext) throw new Error('Canvas is unavailable')
          overlay = clippingContext.createImageData(sampleWidth, sampleHeight)
        }

        for (let offset = 0; offset < pixels.data.length; offset += 4) {
          const red = pixels.data[offset]
          const green = pixels.data[offset + 1]
          const blue = pixels.data[offset + 2]
          bins.red[red] += 1
          bins.green[green] += 1
          bins.blue[blue] += 1
          bins.luminance[
            Math.round(0.2126 * red + 0.7152 * green + 0.0722 * blue)
          ] += 1

          if (overlay) {
            if (red >= 253 || green >= 253 || blue >= 253) {
              overlay.data[offset] = 239
              overlay.data[offset + 1] = 68
              overlay.data[offset + 2] = 68
              overlay.data[offset + 3] = 190
            } else if (red <= 2 && green <= 2 && blue <= 2) {
              overlay.data[offset] = 59
              overlay.data[offset + 1] = 130
              overlay.data[offset + 2] = 246
              overlay.data[offset + 3] = 190
            }
          }
        }

        if (overlay) clippingContext?.putImageData(overlay, 0, 0)
        setAnalysis({ bins, clippingPixels: overlay })
      } catch {
        setAnalysis(null)
        setAnalysisError(true)
      }
    },
    [],
  )

  useEffect(() => {
    if (
      !asset ||
      !displayedAsset ||
      asset.id !== displayedAsset.id ||
      (!histogramOpen && !clippingEnabled)
    ) {
      return
    }

    const image = displayedImageRef.current
    if (!image) return

    const timeoutId = window.setTimeout(
      () => loadAnalysis(image, clippingEnabled),
      32,
    )
    return () => window.clearTimeout(timeoutId)
  }, [
    asset?.id,
    clippingEnabled,
    displayedAsset?.id,
    histogramOpen,
    loadAnalysis,
  ])

  useEffect(() => {
    if (!asset) {
      displayedImageRef.current = null
      displayedAssetRef.current = null
      previousDisplayedAssetRef.current = null
      setPreviousDisplayedAsset(null)
      setDisplayedAsset(null)
      return
    }

    if (!asset.previewUrl) {
      displayedImageRef.current = null
      const previous =
        previousDisplayedAssetRef.current ?? displayedAssetRef.current
      previousDisplayedAssetRef.current = previous
      setPreviousDisplayedAsset(previous)
      displayedAssetRef.current = asset
      setDisplayedAsset(asset)
      return
    }

    let cancelled = false
    const display = (image: HTMLImageElement) => {
      if (cancelled) return
      if (!image.naturalWidth || !image.naturalHeight) {
        setAnalysis(null)
        setAnalysisError(true)
        const previous =
          previousDisplayedAssetRef.current ?? displayedAssetRef.current
        previousDisplayedAssetRef.current = previous
        setPreviousDisplayedAsset(previous)
        displayedAssetRef.current = asset
        setDisplayedAsset(asset)
        return
      }
      displayedImageRef.current = image
      const previous =
        previousDisplayedAssetRef.current ?? displayedAssetRef.current
      previousDisplayedAssetRef.current = previous
      setPreviousDisplayedAsset(previous)
      displayedAssetRef.current = asset
      setNaturalSize({ width: image.naturalWidth, height: image.naturalHeight })
      setDisplayedAsset(asset)
    }
    void loadPreview(asset).then(display)

    return () => {
      cancelled = true
    }
  }, [asset?.id, asset?.previewUrl, loadPreview])

  useEffect(() => {
    if (!isOpen) return
    const cachedUrls = new Set<string>()
    for (const neighborIndex of [index - 1, index + 1, index + 2]) {
      if (neighborIndex < 0 || neighborIndex >= assets.length) continue
      const neighbor = assets[neighborIndex]
      if (!neighbor.previewUrl) continue
      cachedUrls.add(neighbor.previewUrl)
      void loadPreview(neighbor)
    }
    if (asset?.previewUrl) cachedUrls.add(asset.previewUrl)
    for (const cachedUrl of previewCacheRef.current.keys()) {
      if (!cachedUrls.has(cachedUrl)) previewCacheRef.current.delete(cachedUrl)
    }
  }, [asset?.id, assets, index, isOpen, loadPreview])

  useEffect(() => {
    const canvas = clippingCanvasRef.current
    if (!canvas || !analysis?.clippingPixels || !clippingEnabled) return
    canvas.width = analysis.clippingPixels.width
    canvas.height = analysis.clippingPixels.height
    const context = canvas.getContext('2d')
    if (!context) return
    context.putImageData(analysis.clippingPixels, 0, 0)
  }, [analysis, clippingEnabled])

  useEffect(() => {
    setPan((current) => clampPan(current.x, current.y))
  }, [clampPan])

  function toggleLoupe(clientX?: number, clientY?: number) {
    if (zoomed) {
      resetView()
      return
    }

    zoomTo(loupeScale, clientX, clientY)
  }

  function zoomTo(nextScale: number, clientX?: number, clientY?: number) {
    const stage = stageRef.current
    const rect = stage?.getBoundingClientRect()
    if (!rect || !baseSize.width || !baseSize.height) {
      setZoomScale(nextScale)
      return
    }
    const centerX = rect.width / 2
    const centerY = rect.height / 2
    const pointX = (clientX ?? rect.left + centerX) - rect.left
    const pointY = (clientY ?? rect.top + centerY) - rect.top
    const localX = pointX - centerX
    const localY = pointY - centerY
    const unrotated = rotatePoint(localX - pan.x, localY - pan.y, -rotation)
    const imageX = (flipped ? -unrotated.x : unrotated.x) / scale
    const imageY = unrotated.y / scale
    const transformed = rotatePoint(
      imageX * nextScale * (flipped ? -1 : 1),
      imageY * nextScale,
      rotation,
    )
    setPan(
      clampImagePan(
        pointX - centerX - transformed.x,
        pointY - centerY - transformed.y,
        baseSize.width * nextScale,
        baseSize.height * nextScale,
        stageSize.width,
        stageSize.height,
        rotation,
      ),
    )
    setZoomScale(nextScale)
  }

  function resetView() {
    setZoomScale(1)
    setPan({ x: 0, y: 0 })
  }

  function toggleFitMode() {
    setFitMode((current) => (current === 'fit' ? 'fill' : 'fit'))
    resetView()
  }

  function panStart(event: PointerEvent<HTMLDivElement>) {
    if (annotationMode || scale <= 1.001 || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    }
    draggedSincePointerDownRef.current = false
    setDragging(true)
  }

  function panMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const deltaX = event.clientX - drag.x
    const deltaY = event.clientY - drag.y
    if (Math.abs(deltaX) + Math.abs(deltaY) > 3) {
      drag.moved = true
      draggedSincePointerDownRef.current = true
    }
    setPan(clampPan(drag.panX + deltaX, drag.panY + deltaY))
  }

  function panEnd(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
    setDragging(false)
  }

  function handlePreviewClick(event: MouseEvent<HTMLDivElement>) {
    if (draggedSincePointerDownRef.current) {
      draggedSincePointerDownRef.current = false
      return
    }
    if (annotationMode) {
      const stage = stageRef.current?.getBoundingClientRect()
      if (!stage || !baseSize.width || !baseSize.height) return
      const local = rotatePoint(
        (event.clientX - stage.left - stage.width / 2 - pan.x) / scale,
        (event.clientY - stage.top - stage.height / 2 - pan.y) / scale,
        -rotation,
      )
      const imageX = flipped ? -local.x : local.x
      const xPct = (imageX / baseSize.width + 0.5) * 100
      const yPct = (local.y / baseSize.height + 0.5) * 100
      if (xPct >= 0 && xPct <= 100 && yPct >= 0 && yPct <= 100) {
        onAddAnnotation?.({ xPct, yPct })
      }
      setAnnotationMode(false)
      return
    }
    toggleLoupe(event.clientX, event.clientY)
  }

  function handlePreviewWheel(event: WheelEvent<HTMLDivElement>) {
    if (!baseSize.width) return
    event.preventDefault()
    const minScale = 1
    const maxScale = Math.max(12, loupeScale)
    const nextScale = Math.max(
      minScale,
      Math.min(maxScale, scale * Math.exp(-event.deltaY * 0.002)),
    )
    if (Math.abs(nextScale - scale) > 0.001) {
      zoomTo(nextScale, event.clientX, event.clientY)
    }
  }

  function goTo(target: number) {
    if (target < 0 || target >= assets.length) return
    const nextId = assets[target].id
    setLocalActiveId(nextId)
    resetView()
  }

  function patch(patchValue: { rating?: number; cullStatus?: CullStatus }) {
    if (!asset || !canTag) return
    cullMutation.mutate({ assetIds: [asset.id], patch: patchValue })
  }

  useEffect(() => {
    if (!isOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    containerRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return

    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return

      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        resetView()
        goTo(index - 1)
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        resetView()
        goTo(index + 1)
        return
      }

      if (
        (event.target as HTMLElement | null)?.closest(
          'input, textarea, select, [contenteditable="true"], [role="textbox"]',
        )
      ) {
        return
      }

      const lower = event.key.toLowerCase()
      if (lower === 'z') {
        event.preventDefault()
        toggleLoupe(
          pointerPositionRef.current?.x,
          pointerPositionRef.current?.y,
        )
        return
      }
      if (lower === 'h') {
        event.preventDefault()
        setHistogramOpen((current) => !current)
        return
      }
      if (lower === 'j') {
        event.preventDefault()
        setClippingEnabled((current) => !current)
        return
      }
      if (lower === 'r') {
        event.preventDefault()
        setRotation((current) => current + (event.shiftKey ? -90 : 90))
        return
      }
      if (lower === 'f') {
        event.preventDefault()
        setFlipped((current) => !current)
        return
      }

      if (!canTag) return
      if (/^[0-5]$/.test(event.key)) {
        event.preventDefault()
        patch({ rating: Number(event.key) })
        return
      }
      if (lower === 'x' || event.key === 'Delete') {
        event.preventDefault()
        patch({ cullStatus: 'delete' })
      } else if (lower === 'e') {
        event.preventDefault()
        patch({ cullStatus: 'needs_edit' })
      } else if (lower === 'o') {
        event.preventDefault()
        patch({ cullStatus: 'okay' })
      } else if (lower === 'u') {
        event.preventDefault()
        patch({ cullStatus: 'untagged' })
      }
    }

    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  })

  if (!asset) return null

  const hasPrevious = index > 0
  const hasNext = index < assets.length - 1

  function handleContainerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return
    const focusable = containerRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    )
    if (!focusable?.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (
      event.shiftKey &&
      (document.activeElement === first ||
        document.activeElement === containerRef.current)
    ) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Photo preview: ${asset.displayName}`}
      tabIndex={-1}
      onKeyDown={handleContainerKeyDown}
      className="fixed inset-0 z-50 flex flex-col bg-black/75 text-white outline-none backdrop-blur-sm"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{asset.displayName}</p>
          <p className="truncate text-xs text-white/55">
            {asset.sheetName} · {index + 1} of {assets.length}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {displayedAsset?.previewUrl ? (
            <a
              href={displayedAsset.previewUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden text-xs text-white/60 underline-offset-4 hover:text-white hover:underline sm:inline"
            >
              Open original
            </a>
          ) : null}
          {onDownloadAsset ? (
            <AssetDownloadMenu
              count={1}
              canDownloadRaster={canDownloadRaster}
              canDownloadRaw={canDownloadRaw}
              onDownload={(format) => onDownloadAsset(asset.id, format)}
            />
          ) : null}
          {allowFavorite ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={favoritePending}
              aria-label={
                asset.isFavorite ? 'Remove from favorites' : 'Add to favorites'
              }
              aria-pressed={asset.isFavorite}
              onClick={onToggleFavorite}
              className="size-9 text-white hover:bg-white/10 hover:text-rose-300"
            >
              <Heart
                className={cn(
                  'size-4',
                  asset.isFavorite && 'fill-rose-400 text-rose-400',
                )}
              />
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            aria-label="Close preview"
            className="size-9 text-white hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div
          ref={stageRef}
          onPointerMove={(event) => {
            pointerPositionRef.current = {
              x: event.clientX,
              y: event.clientY,
            }
          }}
          className="relative flex min-h-[45vh] flex-1 items-center justify-center overflow-hidden"
        >
          <div className="absolute left-2 right-2 top-2 z-20 flex flex-wrap items-center justify-center gap-1 rounded-lg border border-white/10 bg-black/70 p-1 backdrop-blur sm:left-1/2 sm:right-auto sm:-translate-x-1/2">
            <TooltipProvider delayDuration={250}>
              <ToolButton
                label={zoomed ? 'Fit to Screen' : '100% Loupe'}
                shortcut="Z"
                active={zoomed}
                onClick={() => toggleLoupe()}
                icon={ZoomIn}
              />
              <ToolButton
                label={fitMode === 'fit' ? 'Zoom to Fill' : 'Zoom to Fit'}
                shortcut=""
                active={fitMode === 'fill'}
                onClick={toggleFitMode}
                icon={ChartNoAxesColumnIncreasing}
              />
              <ToolButton
                label="Rotate Counterclockwise"
                shortcut="Shift+R"
                onClick={() => setRotation((current) => current - 90)}
                icon={RotateCcw}
              />
              <ToolButton
                label="Rotate Clockwise"
                shortcut="R"
                onClick={() => setRotation((current) => current + 90)}
                icon={RotateCw}
              />
              <ToolButton
                label="Flip Horizontal"
                shortcut="F"
                active={flipped}
                onClick={() => setFlipped((current) => !current)}
                icon={FlipHorizontal}
              />
              <ToolButton
                label="Toggle Histogram"
                shortcut="H"
                active={histogramOpen}
                onClick={() => setHistogramOpen((current) => !current)}
                icon={ChartNoAxesColumnIncreasing}
              />
              <ToolButton
                label="Toggle Clipping"
                shortcut="J"
                active={clippingEnabled}
                onClick={() => setClippingEnabled((current) => !current)}
                icon={Sun}
              />
              {allowAnnotations ? (
                <ToolButton
                  label={annotationMode ? 'Cancel Pin' : 'Add Pin'}
                  shortcut=""
                  active={annotationMode}
                  onClick={() => setAnnotationMode((current) => !current)}
                  icon={MapPin}
                />
              ) : null}
            </TooltipProvider>
          </div>

          {displayedAsset?.previewUrl ? (
            <div
              className={cn(
                'absolute left-1/2 top-1/2 select-none',
                annotationMode
                  ? 'cursor-crosshair'
                  : scale > 1.001
                    ? dragging
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : 'cursor-zoom-in',
                !dragging && 'transition-transform duration-100 ease-out',
                baseSize.width === 0 && 'pointer-events-none opacity-0',
                transitioning && 'pointer-events-none',
              )}
              style={{
                width: baseSize.width || 1,
                height: baseSize.height || 1,
                transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scaleX(${flipped ? -1 : 1}) scale(${scale})`,
                touchAction: 'none',
              }}
              onPointerDown={panStart}
              onPointerMove={panMove}
              onPointerUp={panEnd}
              onPointerCancel={panEnd}
              onClick={handlePreviewClick}
              onWheel={handlePreviewWheel}
            >
              {previousDisplayedAsset?.previewUrl ? (
                <img
                  src={previousDisplayedAsset.previewUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="pointer-events-none absolute inset-0 size-full"
                />
              ) : null}
              <img
                src={displayedAsset.previewUrl}
                alt={displayedAsset.displayName}
                draggable={false}
                onLoad={(event) => {
                  const expectedSrc = displayedAsset.previewUrl
                    ? new URL(displayedAsset.previewUrl, window.location.href)
                        .href
                    : null
                  if (
                    expectedSrc &&
                    event.currentTarget.currentSrc === expectedSrc
                  ) {
                    previousDisplayedAssetRef.current = null
                    setPreviousDisplayedAsset(null)
                  }
                }}
                className={cn(
                  'pointer-events-none size-full',
                  previousDisplayedAsset && 'absolute inset-0',
                )}
              />
              {clippingEnabled && analysis?.clippingPixels ? (
                <canvas
                  ref={clippingCanvasRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 size-full"
                />
              ) : null}
              {asset.annotations?.map((annotation) => (
                <span
                  key={annotation.id}
                  className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full text-amber-300 drop-shadow"
                  style={{
                    left: `${annotation.xPct}%`,
                    top: `${annotation.yPct}%`,
                  }}
                  aria-label="Client pin annotation"
                >
                  <MapPin className="size-6 fill-black/50" />
                </span>
              ))}
            </div>
          ) : null}
          {asset.previewUrl && !displayedAsset ? (
            <div className="flex flex-col items-center gap-2 text-white/50">
              <Loader2 className="size-6 animate-spin" />
              <span className="text-xs">Preparing preview…</span>
            </div>
          ) : null}
          {!asset.previewUrl ? (
            <div className="flex flex-col items-center gap-2 text-white/50">
              <ImageOff className="size-8" />
              <span className="text-xs">Preview unavailable</span>
            </div>
          ) : null}

          <div className="absolute left-2 top-2 flex gap-1">
            {asset.hasRaw && !isReadOnly ? (
              <Badge variant="muted">RAW</Badge>
            ) : null}
            {asset.hasRaster ? <Badge variant="muted">JPG</Badge> : null}
            {asset.hasEdited ? <Badge variant="muted">Edited</Badge> : null}
          </div>

          {analysisError && clippingEnabled ? (
            <p className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-md border border-white/10 bg-black/75 px-3 py-1.5 text-center text-xs text-white/70">
              Pixel overlays unavailable: the image host blocks canvas access.
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => {
              resetView()
              goTo(index - 1)
            }}
            disabled={!hasPrevious}
            aria-label="Previous photo"
            aria-keyshortcuts="ArrowLeft"
            className="absolute left-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur transition-colors hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-25 sm:left-4"
          >
            <ChevronLeft className="size-6" />
          </button>
          <button
            type="button"
            onClick={() => {
              resetView()
              goTo(index + 1)
            }}
            disabled={!hasNext}
            aria-label="Next photo"
            aria-keyshortcuts="ArrowRight"
            className="absolute right-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur transition-colors hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-25 sm:right-4"
          >
            <ChevronRight className="size-6" />
          </button>
        </div>

        <aside className="w-full shrink-0 overflow-y-auto border-t border-white/10 bg-black/40 p-5 lg:w-80 lg:border-l lg:border-t-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {asset.displayName}
              </p>
              <p className="mt-0.5 truncate text-xs text-white/50">
                {asset.sheetName}
              </p>
            </div>
            <Badge
              variant="outline"
              className={cn(
                'shrink-0 border',
                CULL_STATUS_META[asset.cullStatus].className,
              )}
            >
              {CULL_STATUS_META[asset.cullStatus].label}
            </Badge>
          </div>

          {histogramOpen ? (
            <section className="mt-5 rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-medium uppercase tracking-wide text-white/55">
                  RGB / Luminance
                </h2>
                <span className="text-[10px] text-white/40">
                  {analysis ? 'Preview pixels' : 'Analyzing…'}
                </span>
              </div>
              {analysis?.bins ? (
                <HistogramWidget bins={analysis.bins} />
              ) : analysisError ? (
                <p className="py-4 text-center text-xs text-white/50">
                  Pixel analysis unavailable. The image host may block canvas
                  access.
                </p>
              ) : (
                <div className="flex h-24 items-center justify-center">
                  <Loader2 className="size-4 animate-spin text-white/50" />
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-white/55">
                <span className="text-red-400">Red</span>
                <span className="text-emerald-400">Green</span>
                <span className="text-blue-400">Blue</span>
                <span className="text-white">Luminance</span>
              </div>
            </section>
          ) : null}

          <div className="mt-5 space-y-5">
            {!isReadOnly ? (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-medium uppercase tracking-wide text-white/50">
                    Rating
                  </h2>
                  {asset.rating > 0 && canTag ? (
                    <button
                      type="button"
                      className="text-xs text-white/50 hover:text-white"
                      onClick={() => patch({ rating: 0 })}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <Button
                      key={value}
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-white hover:bg-white/10 hover:text-white"
                      disabled={!canTag}
                      aria-label={`Rate ${value} star${value === 1 ? '' : 's'}`}
                      onClick={() =>
                        patch({ rating: asset.rating === value ? 0 : value })
                      }
                    >
                      <Star
                        className={cn(
                          'size-4',
                          value <= asset.rating &&
                            'fill-amber-300 text-amber-300',
                        )}
                      />
                    </Button>
                  ))}
                  <span className="ml-1 text-xs text-white/50">
                    {asset.rating > 0 ? `${asset.rating} / 5` : 'Unrated'}
                  </span>
                </div>
              </section>
            ) : null}

            {!isReadOnly ? (
              <section className="space-y-2">
                <h2 className="text-xs font-medium uppercase tracking-wide text-white/50">
                  Cull status
                </h2>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['okay', 'Okay'],
                      ['needs_edit', 'Needs edit'],
                      ['delete', 'Delete'],
                      ['untagged', 'Untagged'],
                    ] as const
                  ).map(([status, label]) => (
                    <Button
                      key={status}
                      type="button"
                      size="sm"
                      variant={
                        asset.cullStatus === status ? 'secondary' : 'outline'
                      }
                      disabled={!canTag}
                      onClick={() => patch({ cullStatus: status })}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <p className="text-[11px] text-white/45">
                  {canTag
                    ? '← → navigate · 1–5 rating · E edit · O okay · X delete · U clear'
                    : 'Your role is read-only for culling.'}
                </p>
              </section>
            ) : null}

            <section className="space-y-2">
              <h2 className="text-xs font-medium uppercase tracking-wide text-white/50">
                Capture
              </h2>
              <dl className="space-y-1.5 text-xs">
                <MetadataRow
                  icon={Calendar}
                  label="Captured"
                  value={formatDate(asset.capturedAt)}
                />
                <MetadataRow
                  icon={Camera}
                  label="Camera"
                  value={
                    asset.cameraLabel ||
                    [asset.make, asset.model].filter(Boolean).join(' ') ||
                    'Unknown'
                  }
                />
                <MetadataRow
                  icon={Info}
                  label="Exposure"
                  value={
                    [
                      asset.iso ? `ISO ${asset.iso}` : null,
                      asset.aperture,
                      asset.shutterSpeed,
                      asset.focalLength,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'No exposure data'
                  }
                />
                <MetadataRow label="Lens" value={asset.lens ?? 'Unknown'} />
                <MetadataRow
                  label="Dimensions"
                  value={
                    asset.width && asset.height
                      ? `${asset.width.toLocaleString()} × ${asset.height.toLocaleString()}`
                      : 'Unknown'
                  }
                />
                <div className="flex items-start gap-2">
                  <dt className="flex w-24 shrink-0 items-center gap-1.5 text-white/50">
                    <User className="size-3.5" />
                    Photographer
                  </dt>
                  <dd className="flex min-w-0 items-center gap-2 break-words">
                    <UserAvatar
                      name={asset.photographerName ?? 'Unassigned'}
                      image={asset.photographerImage}
                      className="size-5"
                    />
                    <span className="min-w-0 break-words">
                      {asset.photographerName ?? 'Unassigned'}
                    </span>
                  </dd>
                </div>
                <MetadataRow
                  icon={FileStack}
                  label="Bundle"
                  value={`${asset.fileCount} file${asset.fileCount === 1 ? '' : 's'}`}
                />
              </dl>
            </section>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-3 text-xs text-white/50">
            <span className="inline-flex items-center gap-1.5 capitalize">
              {cullMutation.isPending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : null}
              Processing: {asset.processingState}
            </span>
            {hasNext ? (
              <button
                type="button"
                className="underline-offset-4 hover:text-white hover:underline"
                onClick={() => goTo(index + 1)}
              >
                Next photo
              </button>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  )
}

function MetadataRow({
  icon: Icon,
  label,
  value,
}: {
  icon?: typeof Camera
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-2">
      <dt className="flex w-24 shrink-0 items-center gap-1.5 text-white/50">
        {Icon ? <Icon className="size-3.5" /> : null}
        {label}
      </dt>
      <dd className="min-w-0 break-words text-white/90">{value}</dd>
    </div>
  )
}

function ToolButton({
  label,
  shortcut,
  icon: Icon,
  active = false,
  onClick,
}: {
  label: string
  shortcut: string
  icon: LucideIcon
  active?: boolean
  onClick: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={shortcut ? `${label} (${shortcut})` : label}
          aria-pressed={active}
          onClick={onClick}
          className={cn(
            'size-8 text-white hover:bg-white/15 hover:text-white',
            active && 'bg-white/15 text-white',
          )}
        >
          <Icon className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {shortcut ? `${label} (${shortcut})` : label}
      </TooltipContent>
    </Tooltip>
  )
}

function HistogramWidget({ bins }: { bins: HistogramBins }) {
  const max = Math.max(
    1,
    ...bins.red,
    ...bins.green,
    ...bins.blue,
    ...bins.luminance,
  )

  return (
    <svg
      role="img"
      aria-label="RGB and luminance pixel histogram"
      viewBox="0 0 256 64"
      preserveAspectRatio="none"
      className="h-24 w-full overflow-visible"
    >
      <path d="M0 62H256" stroke="white" strokeOpacity="0.15" />
      <path
        d={histogramPath(bins.red, max, true)}
        fill="#ef4444"
        fillOpacity="0.22"
        stroke="#f87171"
        strokeOpacity="0.9"
        strokeWidth="0.8"
      />
      <path
        d={histogramPath(bins.green, max, true)}
        fill="#22c55e"
        fillOpacity="0.2"
        stroke="#4ade80"
        strokeOpacity="0.9"
        strokeWidth="0.8"
      />
      <path
        d={histogramPath(bins.blue, max, true)}
        fill="#3b82f6"
        fillOpacity="0.22"
        stroke="#60a5fa"
        strokeOpacity="0.9"
        strokeWidth="0.8"
      />
      <path
        d={histogramPath(bins.luminance, max, false)}
        fill="none"
        stroke="#f4f4f5"
        strokeWidth="1.2"
      />
    </svg>
  )
}

function histogramPath(values: Array<number>, max: number, close: boolean) {
  const points = values.map((value, index) => ({
    x: index,
    y: 61 - (value / max) * 58,
  }))
  const first = points[0]

  let path = close ? `M0 62 L${first.x} ${first.y}` : `M${first.x} ${first.y}`
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const point = points[index]
    const midpoint = (previous.x + point.x) / 2
    path += ` Q${midpoint} ${previous.y} ${point.x} ${point.y}`
  }
  if (close) path += ' L255 62 Z'
  return path
}

function createHistogram(): HistogramBins {
  return {
    red: Array<number>(256).fill(0),
    green: Array<number>(256).fill(0),
    blue: Array<number>(256).fill(0),
    luminance: Array<number>(256).fill(0),
  }
}

function getDisplaySize(
  natural: { width: number; height: number },
  stage: { width: number; height: number },
  mode: 'fit' | 'fill',
  rotation: number,
) {
  if (!natural.width || !natural.height || !stage.width || !stage.height) {
    return { width: 0, height: 0 }
  }
  const quarterTurn = Math.abs(rotation % 180) === 90
  const orientedWidth = quarterTurn ? natural.height : natural.width
  const orientedHeight = quarterTurn ? natural.width : natural.height
  const scaleX = stage.width / orientedWidth
  const scaleY = stage.height / orientedHeight
  const fitScale =
    mode === 'fit' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY)
  return {
    width: natural.width * fitScale,
    height: natural.height * fitScale,
  }
}

function rotatePoint(x: number, y: number, degrees: number) {
  const radians = (degrees * Math.PI) / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return { x: x * cosine - y * sine, y: x * sine + y * cosine }
}

function clampImagePan(
  x: number,
  y: number,
  imageWidth: number,
  imageHeight: number,
  stageWidth: number,
  stageHeight: number,
  rotation: number,
) {
  const radians = (rotation * Math.PI) / 180
  const rotatedWidth =
    Math.abs(imageWidth * Math.cos(radians)) +
    Math.abs(imageHeight * Math.sin(radians))
  const rotatedHeight =
    Math.abs(imageWidth * Math.sin(radians)) +
    Math.abs(imageHeight * Math.cos(radians))
  const maxX = Math.max(0, (rotatedWidth - stageWidth) / 2)
  const maxY = Math.max(0, (rotatedHeight - stageHeight) / 2)
  return {
    x: Math.max(-maxX, Math.min(maxX, x)),
    y: Math.max(-maxY, Math.min(maxY, y)),
  }
}

type HistogramBins = {
  red: Array<number>
  green: Array<number>
  blue: Array<number>
  luminance: Array<number>
}
type ImageAnalysis = {
  bins: HistogramBins | null
  clippingPixels?: ImageData
}

function formatDate(value: string | null) {
  if (!value) return 'Unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
