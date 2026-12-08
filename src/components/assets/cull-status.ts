import type { CullStatus } from '#/lib/types'

export const CULL_STATUS_META: Record<
  CullStatus,
  { label: string; className: string }
> = {
  untagged: {
    label: 'Untagged',
    className: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  },
  okay: {
    label: 'Okay',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  needs_edit: {
    label: 'Needs edit',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  delete: {
    label: 'Delete',
    className: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
}
