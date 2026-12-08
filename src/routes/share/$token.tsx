import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { CullingLightbox } from '#/components/assets/culling-lightbox'
import type { AssetDownloadFormat } from '#/components/assets/asset-download-menu'
import { PhotoGrid } from '#/components/assets/photo-grid'
import { DownloadSplitButton } from '#/components/filters/download-split-button'
import { FilterBar } from '#/components/filters/filter-bar'
import { Brand } from '#/components/layout/brand'
import { ProjectBanner } from '#/components/projects/project-banner'
import { SheetTabs } from '#/components/sheets/sheet-tabs'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { assetSearchSchema, filtersAreActive } from '#/lib/search'
import type { AssetSearch } from '#/lib/search'
import type { AssetListItem } from '#/lib/types'
import {
  addSharedAnnotation,
  getSharedGallery,
  setSharedFavorite,
} from '#/server/fns/share-links'

export const Route = createFileRoute('/share/$token')({
  validateSearch: assetSearchSchema,
  component: SharedGalleryPage,
})

function SharedGalleryPage() {
  const { token } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const [passcode, setPasscode] = useState('')
  const [passcodeDraft, setPasscodeDraft] = useState('')
  const [guestToken, setGuestToken] = useState('')
  const [activeId, setActiveId] = useState<string | null>(search.asset ?? null)

  useEffect(() => {
    const key = `tailtag:share:${token}:guest`
    const existing = window.localStorage.getItem(key)
    const value = existing ?? window.crypto.randomUUID()
    if (!existing) window.localStorage.setItem(key, value)
    setGuestToken(value)
  }, [token])

  const galleryQuery = useQuery({
    queryKey: ['share', token, passcode, guestToken, search],
    queryFn: () =>
      getSharedGallery({
        data: {
          token,
          passcode: passcode || undefined,
          guestToken,
          search,
        },
      }),
    retry: false,
    enabled: Boolean(guestToken),
  })

  const gallery = galleryQuery.data
  const assets = gallery?.assets ?? []
  const sheets = gallery?.sheets?.filter((sheet) => !sheet.isSystem) ?? []
  const activeSheet =
    search.sheet === 'all'
      ? null
      : (sheets.find((sheet) => sheet.id === search.sheet) ?? null)
  const filtersActive = filtersAreActive(search)
  const allCount = gallery?.allCount ?? 0
  const activeAsset = assets.find((asset) => asset.id === activeId) ?? null
  const favoriteMutation = useMutation({
    mutationFn: (input: { assetId: string; favorite: boolean }) =>
      setSharedFavorite({
        data: {
          token,
          passcode: passcode || undefined,
          guestToken,
          ...input,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['share', token, passcode],
      })
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : 'Favorite update failed',
      ),
  })
  const annotationMutation = useMutation({
    mutationFn: (input: { assetId: string; xPct: number; yPct: number }) =>
      addSharedAnnotation({
        data: {
          token,
          passcode: passcode || undefined,
          guestToken,
          ...input,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['share', token, passcode],
      })
      toast.success('Pin added')
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Annotation could not be added',
      ),
  })

  useEffect(() => {
    setActiveId(search.asset ?? null)
  }, [search.asset])

  useEffect(() => {
    if (
      gallery?.status === 'ok' &&
      gallery.allTabVisible === false &&
      search.sheet === 'all' &&
      sheets.length > 0
    ) {
      void navigate({
        search: (previous) => ({
          ...previous,
          sheet: sheets[0].id,
          asset: undefined,
        }),
        replace: true,
      })
    }
  }, [gallery, navigate, search.sheet, sheets])

  function patchSearch(patch: Partial<AssetSearch>) {
    void navigate({
      search: (previous) => ({ ...previous, ...patch, asset: undefined }),
      replace: true,
    })
  }

  function resetFilters() {
    void navigate({
      search: { sheet: search.sheet, sort: search.sort },
      replace: true,
    })
  }

  function openAsset(asset: AssetListItem | string) {
    const assetId = typeof asset === 'string' ? asset : asset.id
    setActiveId(assetId)
  }

  function closeAsset() {
    setActiveId(null)
    clearLightboxUrl()
  }

  async function downloadArchive(
    scope: 'all' | 'filtered',
    format: 'web_jpg' | 'raster_original',
    assetIds?: Array<string>,
  ) {
    const params = new URLSearchParams({
      format: format === 'web_jpg' ? 'web' : 'original',
    })
    if (assetIds) params.set('assetIds', assetIds.join(','))
    if (scope === 'filtered' && !assetIds) {
      if (search.sheet !== 'all') params.set('sheet', search.sheet)
      if (search.from) params.set('from', search.from)
      if (search.to) params.set('to', search.to)
      if (search.status?.length) params.set('status', search.status.join(','))
      if (search.rating?.length) params.set('rating', search.rating.join(','))
      if (search.photographer?.length)
        params.set('photographer', search.photographer.join(','))
      if (search.camera?.length) params.set('camera', search.camera.join(','))
      if (search.bundle) params.set('bundle', search.bundle)
      if (search.annotations) params.set('annotations', 'true')
      if (search.favorites) params.set('favorites', 'true')
      if (search.favorites) params.set('guestToken', guestToken)
    }

    try {
      const response = await fetch(
        `/api/share/${token}/download?${params.toString()}`,
        {
          method: passcode ? 'POST' : 'GET',
          headers: passcode
            ? { 'content-type': 'application/json' }
            : undefined,
          body: passcode ? JSON.stringify({ passcode }) : undefined,
        },
      )
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          code?: string
        } | null
        toast.error(
          body?.code === 'WRONG_PASSCODE'
            ? 'That passcode did not match.'
            : body?.code === 'SHEET_NOT_SHARED'
              ? 'That sheet is not included in this link.'
              : 'Download failed. Try again.',
        )
        return
      }

      const filename =
        downloadName(response.headers.get('content-disposition')) ??
        'gallery.zip'
      const objectUrl = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch {
      toast.error('Download failed. Try again.')
    }
  }

  function downloadAssets(
    assetIds: Array<string>,
    downloadFormat: AssetDownloadFormat,
  ) {
    if (downloadFormat === 'raw_plus_originals') return
    void downloadArchive(
      'all',
      downloadFormat === 'web_jpg' ? 'web_jpg' : 'raster_original',
      assetIds,
    )
  }

  if (!guestToken || galleryQuery.isLoading) {
    return (
      <PageFrame>
        <StatePanel title="Loading gallery" copy="Preparing previews…" />
      </PageFrame>
    )
  }

  if (gallery?.status === 'pin_required' || gallery?.status === 'wrong_pin') {
    return (
      <PageFrame>
        <PinGate
          wrong={gallery.status === 'wrong_pin'}
          value={passcodeDraft}
          onChange={setPasscodeDraft}
          onSubmit={() => setPasscode(passcodeDraft.trim())}
        />
      </PageFrame>
    )
  }

  if (gallery?.status !== 'ok') {
    return (
      <PageFrame>
        <StatePanel
          title={statusTitle(gallery?.status)}
          copy={statusCopy(gallery?.status)}
        />
      </PageFrame>
    )
  }

  return (
    <PageFrame>
      <SheetTabs
        projectId=""
        sheets={sheets}
        allCount={allCount}
        activeSheetId={activeSheet?.id ?? 'all'}
        canManage={false}
        isReadOnly
        hideAllTab={gallery.allTabVisible === false}
        onSelect={(sheetId) => patchSearch({ sheet: sheetId })}
      />

      <FilterBar
        search={search}
        members={gallery.members ?? []}
        cameras={gallery.cameras ?? []}
        onPatch={patchSearch}
        onReset={resetFilters}
        allowFavorites={gallery.allowFavorites}
        allowAnnotations={gallery.allowAnnotations}
      />

      <main className="mx-auto w-full max-w-[1600px] px-4 pb-24 pt-6 sm:px-6">
        <ProjectBanner
          name={gallery.projectName ?? 'Shared gallery'}
          bannerUrl={gallery.projectBannerUrl}
          subtitle={
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="font-medium text-white">
                {activeSheet ? activeSheet.name : 'All Photos'}
              </span>
              <Badge className="border-white/20 bg-black/45 text-white backdrop-blur">
                {assets.length.toLocaleString()} photo
                {assets.length === 1 ? '' : 's'}
              </Badge>
              {filtersActive ? (
                <Badge variant="secondary">Filtered</Badge>
              ) : null}
            </span>
          }
        >
          {gallery.allowDownload ? (
            <DownloadSplitButton
              allCount={allCount}
              activeSheet={activeSheet}
              filtersActive={filtersActive}
              filteredCount={assets.length}
              canDownloadRaw={false}
              canDownloadRaster
              hideRawOption
              onRequestDownload={(scope, format) =>
                void downloadArchive(
                  scope,
                  format === 'web_jpg' ? 'web_jpg' : 'raster_original',
                )
              }
            />
          ) : null}
        </ProjectBanner>

        {activeSheet?.accentColor ? (
          <div
            className="mt-4 h-0.5 w-24 rounded-full"
            style={{ backgroundColor: activeSheet.accentColor }}
          />
        ) : null}

        <div className="mt-6">
          <PhotoGrid
            projectId=""
            search={search}
            assets={assets}
            canTag={false}
            canDeleteAny={false}
            canManageProject={false}
            lightboxOpen={Boolean(activeId)}
            canDownloadRaster={gallery.allowDownload}
            onDownloadSelected={
              gallery.allowDownload ? downloadAssets : undefined
            }
            isReadOnly
            sheets={sheets}
            defaultCullMode="stars"
            loading={galleryQuery.isFetching}
            filtersActive={filtersActive}
            onUpload={() => undefined}
            onClearFilters={resetFilters}
            onOpenAsset={openAsset}
            allowFavorites={gallery.allowFavorites}
            favoritePending={favoriteMutation.isPending}
            onToggleFavorite={(assetId, favorite) =>
              favoriteMutation.mutate({ assetId, favorite })
            }
          />
        </div>
      </main>

      <CullingLightbox
        assets={assets}
        activeId={activeId}
        projectId=""
        search={search}
        canTag={false}
        isReadOnly
        allowFavorite={gallery.allowFavorites}
        allowAnnotations={gallery.allowAnnotations}
        canDownloadRaster={gallery.allowDownload}
        onDownloadAsset={
          gallery.allowDownload
            ? (assetId, format) => downloadAssets([assetId], format)
            : undefined
        }
        favoritePending={favoriteMutation.isPending}
        onToggleFavorite={() => {
          if (activeAsset) {
            favoriteMutation.mutate({
              assetId: activeAsset.id,
              favorite: !activeAsset.isFavorite,
            })
          }
        }}
        onAddAnnotation={(position) => {
          if (activeAsset) {
            annotationMutation.mutate({
              assetId: activeAsset.id,
              ...position,
            })
          }
        }}
        onClose={closeAsset}
      />
    </PageFrame>
  )
}

function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Brand />
        </div>
      </header>
      {children}
    </div>
  )
}

function downloadName(header: string | null) {
  if (!header) return null
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1])
    } catch {
      return encoded[1]
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header)
  return plain ? plain[1] : null
}

function PinGate({
  wrong,
  value,
  onChange,
  onSubmit,
}: {
  wrong: boolean
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  const [reveal, setReveal] = useState(false)
  const trimmed = value.trim()
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-sm flex-col justify-center px-4">
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-background/60">
          <Lock className="size-4 text-muted-foreground" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">
          This gallery is protected
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the passcode shared with you to view these photos.
        </p>
        <form
          className="mt-5 space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <div className="relative">
            <Input
              type={reveal ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              maxLength={128}
              placeholder="Passcode"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              className="pr-20"
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="absolute right-1 top-1/2 size-7 -translate-y-1/2"
              onClick={() => setReveal((previous) => !previous)}
              aria-label={reveal ? 'Hide passcode' : 'Show passcode'}
            >
              {reveal ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </Button>
          </div>
          {wrong ? (
            <p className="text-xs text-destructive">
              That passcode did not match. Try again.
            </p>
          ) : null}
          <Button
            type="submit"
            className="w-full"
            disabled={trimmed.length === 0}
          >
            Unlock gallery
          </Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">
          Passcodes are case sensitive.
        </p>
      </div>
    </div>
  )
}

function StatePanel({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-center justify-center px-4 text-center">
      <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-card">
        <ArrowLeft className="size-5 text-muted-foreground" />
      </div>
      <h2 className="mt-4 text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{copy}</p>
    </div>
  )
}

function statusTitle(status?: string) {
  if (status === 'revoked') return 'This link was revoked'
  if (status === 'expired') return 'This link has expired'
  if (status === 'scope_denied') return 'That sheet is not shared'
  if (status === 'permission_denied') return 'This gallery does not allow that'
  return 'Gallery not found'
}

function statusCopy(status?: string) {
  if (status === 'revoked')
    return 'The photographer turned off access. Ask them for a new link.'
  if (status === 'expired')
    return 'The delivery window for this gallery has closed.'
  if (status === 'scope_denied')
    return 'This share link does not include the requested sheet.'
  if (status === 'permission_denied')
    return 'The photographer has disabled this gallery feature.'
  return 'Check the URL, or ask the photographer to share the gallery again.'
}

function clearLightboxUrl() {
  const url = new URL(window.location.href)
  url.searchParams.delete('asset')
  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  )
}
