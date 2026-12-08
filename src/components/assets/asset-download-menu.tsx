import { Download } from 'lucide-react'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'

export type AssetDownloadFormat =
  'web_jpg' | 'raster_original' | 'raw_plus_originals'

type Props = {
  count: number
  canDownloadRaster: boolean
  canDownloadRaw: boolean
  onDownload: (format: AssetDownloadFormat) => void
}

export function AssetDownloadMenu({
  count,
  canDownloadRaster,
  canDownloadRaw,
  onDownload,
}: Props) {
  if (!canDownloadRaster && !canDownloadRaw) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          <Download className="size-3.5" />
          {count === 1 ? 'Download photo' : `Download Selected (${count})`}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Choose download format</DropdownMenuLabel>
        {canDownloadRaster ? (
          <>
            <DropdownMenuItem onSelect={() => onDownload('web_jpg')}>
              Web preview
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onDownload('raster_original')}>
              Original high-res raster
            </DropdownMenuItem>
          </>
        ) : null}
        {canDownloadRaw ? (
          <DropdownMenuItem onSelect={() => onDownload('raw_plus_originals')}>
            RAW + originals
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
