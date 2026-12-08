import {
  CalendarDays,
  Heart,
  MessageSquare,
  RotateCcw,
  SlidersHorizontal,
  Star,
} from 'lucide-react'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { activeFilterCount, filtersAreActive } from '#/lib/search'
import type { AssetSearch, CULL_STATUSES } from '#/lib/search'
import type { CameraMapping, ProjectMember } from '#/lib/types'
import { cn } from '#/lib/utils'

const STATUS_LABELS: Record<(typeof CULL_STATUSES)[number], string> = {
  okay: 'Okay',
  needs_edit: 'Needs edit',
  delete: 'Delete',
  untagged: 'Untagged',
}

const BUNDLE_LABELS = {
  raw_raster: 'RAW + Raster',
  raster: 'Raster only',
  raw: 'RAW only',
  edited: 'Has edited version',
} as const

type Props = {
  search: AssetSearch
  members: Array<Pick<ProjectMember, 'userId' | 'name'>>
  cameras: Array<Pick<CameraMapping, 'id' | 'label'>>
  onPatch: (patch: Partial<AssetSearch>) => void
  onReset: () => void
  allowFavorites?: boolean
  allowAnnotations?: boolean
}

export function FilterBar({
  search,
  members,
  cameras,
  onPatch,
  onReset,
  allowFavorites = true,
  allowAnnotations = true,
}: Props) {
  const count = activeFilterCount(search)
  const active = filtersAreActive(search)

  function toggleRating(value: number) {
    const current = search.rating ?? []
    const next = current.includes(value)
      ? current.filter((rating) => rating !== value)
      : [...current, value]
    onPatch({ rating: next.length ? next : undefined })
  }

  function toggleStatus(value: (typeof CULL_STATUSES)[number]) {
    const current = search.status ?? []
    const next = current.includes(value)
      ? current.filter((status) => status !== value)
      : [...current, value]
    onPatch({ status: next.length ? next : undefined })
  }

  return (
    <div className="border-b border-border bg-card/20">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
        <div className="mr-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          <SlidersHorizontal className="size-3.5" />
          Filters
          {count > 0 ? (
            <Badge
              variant="secondary"
              className="h-5 min-w-5 justify-center px-1.5 text-[11px]"
            >
              {count}
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-1 rounded-md border border-input bg-transparent px-2">
          <CalendarDays className="size-3.5 text-muted-foreground" />
          <Input
            type="date"
            aria-label="Captured from"
            className="h-8 w-[8.2rem] border-0 px-1 text-xs shadow-none focus-visible:ring-0"
            value={search.from ?? ''}
            onChange={(event) =>
              onPatch({ from: event.target.value || undefined })
            }
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            type="date"
            aria-label="Captured to"
            className="h-8 w-[8.2rem] border-0 px-1 text-xs shadow-none focus-visible:ring-0"
            value={search.to ?? ''}
            onChange={(event) =>
              onPatch({ to: event.target.value || undefined })
            }
          />
        </div>

        <div className="flex items-center gap-0.5 rounded-md border border-input p-0.5">
          {[1, 2, 3, 4, 5].map((rating) => {
            const isOn = search.rating?.includes(rating) ?? false
            return (
              <button
                key={rating}
                type="button"
                title={`${rating} star${rating === 1 ? '' : 's'}`}
                onClick={() => toggleRating(rating)}
                className={cn(
                  'flex size-7 items-center justify-center rounded transition-colors',
                  isOn
                    ? 'bg-amber-400/15 text-amber-300'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <Star className={cn('size-3.5', isOn && 'fill-current')} />
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-1">
          {(
            Object.keys(STATUS_LABELS) as Array<keyof typeof STATUS_LABELS>
          ).map((status) => {
            const isOn = search.status?.includes(status) ?? false
            return (
              <button
                key={status}
                type="button"
                onClick={() => toggleStatus(status)}
                className={cn(
                  'rounded-md border px-2 py-1 text-xs transition-colors',
                  isOn
                    ? 'border-foreground/30 bg-accent text-foreground'
                    : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {STATUS_LABELS[status]}
              </button>
            )
          })}
        </div>

        <Select
          value={search.photographer?.[0] ?? 'any'}
          onValueChange={(value) =>
            onPatch({ photographer: value === 'any' ? undefined : [value] })
          }
        >
          <SelectTrigger className="h-8 w-[10.5rem] text-xs">
            <SelectValue placeholder="Photographer" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any photographer</SelectItem>
            {members.map((member) => (
              <SelectItem key={member.userId} value={member.userId}>
                {member.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={search.camera?.[0] ?? 'any'}
          onValueChange={(value) =>
            onPatch({ camera: value === 'any' ? undefined : [value] })
          }
        >
          <SelectTrigger className="h-8 w-[9.5rem] text-xs">
            <SelectValue placeholder="Camera" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any camera</SelectItem>
            {cameras.map((camera) => (
              <SelectItem key={camera.id} value={camera.id}>
                {camera.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={search.bundle ?? 'any'}
          onValueChange={(value) =>
            onPatch({
              bundle:
                value === 'any'
                  ? undefined
                  : (value as NonNullable<AssetSearch['bundle']>),
            })
          }
        >
          <SelectTrigger className="h-8 w-[10.5rem] text-xs">
            <SelectValue placeholder="Bundle format" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any bundle</SelectItem>
            {Object.entries(BUNDLE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {allowAnnotations ? (
          <Button
            type="button"
            size="sm"
            variant={search.annotations ? 'secondary' : 'ghost'}
            className="h-8 gap-1.5 text-xs"
            onClick={() =>
              onPatch({ annotations: search.annotations ? undefined : true })
            }
          >
            <MessageSquare className="size-3.5" />
            Open notes
          </Button>
        ) : null}

        {allowFavorites ? (
          <Button
            type="button"
            size="sm"
            variant={search.favorites ? 'secondary' : 'ghost'}
            className="h-8 gap-1.5 text-xs"
            onClick={() =>
              onPatch({ favorites: search.favorites ? undefined : true })
            }
          >
            <Heart
              className={cn('size-3.5', search.favorites && 'fill-current')}
            />
            Favorites
          </Button>
        ) : null}

        {active ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto h-8 gap-1.5 text-xs text-muted-foreground"
            onClick={onReset}
          >
            <RotateCcw className="size-3.5" />
            Reset
          </Button>
        ) : null}
      </div>
    </div>
  )
}
