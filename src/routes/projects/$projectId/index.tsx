import {
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { UploadCloud } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CullingLightbox } from '#/components/assets/culling-lightbox'
import type { AssetDownloadFormat } from '#/components/assets/asset-download-menu'
import { PhotoGrid } from '#/components/assets/photo-grid'
import { UploadDialog } from '#/components/assets/upload-dialog'
import { DownloadSplitButton } from '#/components/filters/download-split-button'
import { FilterBar } from '#/components/filters/filter-bar'
import { ProjectBanner } from '#/components/projects/project-banner'
import { SheetTabs } from '#/components/sheets/sheet-tabs'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  assetsQueryOptions,
  camerasQueryOptions,
  membersQueryOptions,
  projectQueryOptions,
  sessionQueryOptions,
} from '#/lib/queries'
import { filtersAreActive, assetSearchSchema } from '#/lib/search'
import type { AssetSearch } from '#/lib/search'
import type { AssetListItem } from '#/lib/types'

export const Route = createFileRoute('/projects/$projectId/')({
  validateSearch: assetSearchSchema,
  component: ProjectOverviewPage,
})

function ProjectOverviewPage() {
  const { projectId } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const [uploadOpen, setUploadOpen] = useState(false)
  const [lightboxAssetId, setLightboxAssetId] = useState<string | null>(
    search.asset ?? null,
  )
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))
  const { data: user } = useSuspenseQuery(sessionQueryOptions)
  const { data: members } = useQuery(membersQueryOptions(projectId))
  const { data: cameras } = useQuery(camerasQueryOptions(projectId))
  const { data: assets, isLoading: assetsLoading } = useQuery({
    ...assetsQueryOptions(projectId, search),
    refetchInterval: (query) => {
      const rows = query.state.data
      if (!rows) return false
      const hasActive = rows.some(
        (asset) =>
          asset.processingState === 'processing' ||
          asset.processingState === 'uploading',
      )
      return hasActive ? 2_000 : false
    },
  })

  const activeSheet =
    search.sheet === 'all'
      ? null
      : (project.sheets.find((sheet) => sheet.id === search.sheet) ?? null)
  const filtersActive = filtersAreActive(search)
  const visibleAssets = assets ?? []
  const filteredCount =
    assets?.length ??
    (filtersActive
      ? project.counts.all
      : (activeSheet?.count ?? project.counts.all))
  const uploadableSheets = project.sheets.filter((sheet) => !sheet.isSystem)

  useEffect(() => {
    setLightboxAssetId(search.asset ?? null)
  }, [search.asset])

  function patchSearch(patch: Partial<AssetSearch>) {
    void navigate({
      search: (previous) => ({ ...previous, ...patch, asset: undefined }),
      replace: true,
    })
  }

  function selectSheet(sheetId: string) {
    patchSearch({ sheet: sheetId })
  }

  function resetFilters() {
    void navigate({
      search: { sheet: search.sheet, sort: search.sort },
      replace: true,
    })
  }

  function openAsset(asset: AssetListItem | string) {
    const assetId = typeof asset === 'string' ? asset : asset.id
    setLightboxAssetId(assetId)
  }

  function closeAsset() {
    setLightboxAssetId(null)
    clearLightboxUrl()
  }

  function downloadAssets(
    assetIds: Array<string>,
    format: AssetDownloadFormat,
  ) {
    const params = new URLSearchParams({
      format:
        format === 'web_jpg'
          ? 'web'
          : format === 'raster_original'
            ? 'original'
            : 'everything',
      assetIds: assetIds.join(','),
    })
    toast.success('Building archive', {
      description: 'The download starts as soon as the ZIP is ready.',
    })
    window.location.href = `/api/projects/${projectId}/download?${params.toString()}`
  }

  async function refreshAfterUpload() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: projectQueryOptions(projectId).queryKey,
      }),
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'assets'],
      }),
    ])
  }

  return (
    <div>
      <SheetTabs
        projectId={projectId}
        sheets={project.sheets}
        allCount={project.counts.all}
        activeSheetId={activeSheet?.id ?? 'all'}
        canManage={project.capabilities.canManageProject}
        onSelect={selectSheet}
        onShareSheet={() =>
          void navigate({
            to: '/projects/$projectId/settings/share-links',
            params: { projectId },
          })
        }
      />

      <FilterBar
        search={search}
        members={members ?? []}
        cameras={cameras ?? []}
        onPatch={patchSearch}
        onReset={resetFilters}
      />

      <main className="mx-auto w-full max-w-[1600px] px-4 pb-24 pt-6 sm:px-6">
        <ProjectBanner
          name={project.project.name}
          bannerUrl={project.project.bannerUrl}
          subtitle={
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="font-medium text-white">
                {activeSheet ? activeSheet.name : 'All Photos'}
              </span>
              <Badge className="border-white/20 bg-black/45 text-white backdrop-blur">
                {filteredCount.toLocaleString()} photo
                {filteredCount === 1 ? '' : 's'}
              </Badge>
              {filtersActive ? (
                <Badge variant="secondary">Filtered</Badge>
              ) : null}
            </span>
          }
        >
          <Button
            size="sm"
            variant="outline"
            className="border-white/20 bg-black/45 text-white backdrop-blur hover:bg-black/70 hover:text-white"
            disabled={!project.capabilities.canUpload}
            onClick={() => setUploadOpen(true)}
          >
            <UploadCloud className="size-4" />
            Upload
          </Button>
          <DownloadSplitButton
            allCount={project.counts.all}
            activeSheet={activeSheet}
            filtersActive={filtersActive}
            filteredCount={filteredCount}
            canDownloadRaw={project.capabilities.canDownloadRaw}
            canDownloadRaster={project.capabilities.canDownloadRaster}
            onRequestDownload={(scope, format) => {
              const params = new URLSearchParams({
                format:
                  format === 'web_jpg'
                    ? 'web'
                    : format === 'raster_original'
                      ? 'original'
                      : 'everything',
              })

              if (scope === 'filtered') {
                if (search.sheet !== 'all') params.set('sheet', search.sheet)
                if (search.status?.length)
                  params.set('status', search.status.join(','))
                if (search.rating?.length)
                  params.set('rating', search.rating.join(','))
                if (search.photographer?.length)
                  params.set('photographer', search.photographer.join(','))
                if (search.camera?.length)
                  params.set('camera', search.camera.join(','))
                if (search.bundle) params.set('bundle', search.bundle)
              }

              toast.success('Building archive', {
                description: 'The download starts as soon as the ZIP is ready.',
              })
              window.location.href = `/api/projects/${projectId}/download?${params.toString()}`
            }}
          />
        </ProjectBanner>

        {activeSheet && activeSheet.accentColor ? (
          <div
            className="mt-4 h-0.5 w-24 rounded-full"
            style={{ backgroundColor: activeSheet.accentColor }}
          />
        ) : null}

        <div className="mt-6">
          <PhotoGrid
            projectId={projectId}
            search={search}
            assets={visibleAssets}
            canTag={project.capabilities.canTag}
            canDeleteAny={project.capabilities.canDeleteAny}
            canManageProject={project.capabilities.canManageProject}
            lightboxOpen={Boolean(lightboxAssetId)}
            canDownloadRaw={project.capabilities.canDownloadRaw}
            canDownloadRaster={project.capabilities.canDownloadRaster}
            onDownloadSelected={downloadAssets}
            sheets={project.sheets}
            defaultCullMode={user?.defaultCullMode ?? 'stars'}
            loading={assetsLoading}
            filtersActive={filtersActive}
            onUpload={() => setUploadOpen(true)}
            onClearFilters={resetFilters}
            onOpenAsset={openAsset}
          />
        </div>
      </main>

      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        projectId={projectId}
        sheets={uploadableSheets}
        onUploaded={refreshAfterUpload}
      />

      <CullingLightbox
        assets={visibleAssets}
        activeId={lightboxAssetId}
        projectId={projectId}
        search={search}
        canTag={project.capabilities.canTag}
        canDownloadRaw={project.capabilities.canDownloadRaw}
        canDownloadRaster={project.capabilities.canDownloadRaster}
        onDownloadAsset={(assetId, format) => downloadAssets([assetId], format)}
        onClose={closeAsset}
      />
    </div>
  )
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
