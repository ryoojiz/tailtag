import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Image as ImageIcon,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { TAB_COLORS } from '#/lib/colors'
import type { SheetSummary } from '#/lib/types'
import { cn, errorMessage } from '#/lib/utils'
import {
  createSheet,
  deleteSheet,
  reorderSheets,
  updateSheet,
} from '#/server/fns/sheets'

type Props = {
  projectId: string
  sheets: Array<SheetSummary>
  allCount: number
  activeSheetId: string
  canManage: boolean
  isReadOnly?: boolean
  hideAllTab?: boolean
  onSelect: (sheetId: string) => void
  onShareSheet?: (sheetId: string) => void
}

export function SheetTabs({
  projectId,
  sheets,
  allCount,
  activeSheetId,
  canManage,
  isReadOnly = false,
  hideAllTab = false,
  onSelect,
  onShareSheet,
}: Props) {
  const canEditSheets = canManage && !isReadOnly
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [newSheetName, setNewSheetName] = useState('')
  const [renameSheet, setRenameSheet] = useState<SheetSummary | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<SheetSummary | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [assetAction, setAssetAction] = useState<'move' | 'delete'>('move')
  const [orderedIds, setOrderedIds] = useState<Array<string> | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['project', projectId] })

  const createMutation = useMutation({
    mutationFn: () => createSheet({ data: { projectId, name: newSheetName } }),
    onSuccess: async (sheet) => {
      toast.success('Sheet created')
      setCreateOpen(false)
      setNewSheetName('')
      await invalidate()
      onSelect(sheet.id)
    },
    onError: (error) => toast.error(readableSheetError(error)),
  })

  const updateMutation = useMutation({
    mutationFn: (input: {
      sheetId: string
      name?: string
      accentColor?: string | null
    }) => updateSheet({ data: { projectId, ...input } }),
    onSuccess: async () => {
      await invalidate()
    },
    onError: (error) => toast.error(readableSheetError(error)),
  })

  const reorderMutation = useMutation({
    mutationFn: (ids: Array<string>) =>
      reorderSheets({ data: { projectId, orderedIds: ids } }),
    onSuccess: async () => {
      setOrderedIds(null)
      await invalidate()
    },
    onError: async (error) => {
      setOrderedIds(null)
      await invalidate()
      toast.error(errorMessage(error))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (target: SheetSummary) =>
      deleteSheet({
        data: {
          projectId,
          sheetId: target.id,
          confirmName: deleteConfirm,
          assetAction,
        },
      }),
    onSuccess: async () => {
      toast.success('Sheet deleted')
      const deletedId = deleteTarget?.id
      setDeleteTarget(null)
      setDeleteConfirm('')
      setAssetAction('move')
      await invalidate()
      if (deletedId && activeSheetId === deletedId) onSelect('all')
    },
    onError: (error) => toast.error(readableSheetError(error)),
  })

  const localSheetOrder = orderedIds
    ? orderedIds
        .map((id) => sheets.find((sheet) => sheet.id === id))
        .filter((sheet): sheet is SheetSummary => Boolean(sheet))
    : sheets

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) {
      setOrderedIds(null)
      return
    }

    const activeIndex = sheets.findIndex((sheet) => sheet.id === active.id)
    const overIndex = sheets.findIndex((sheet) => sheet.id === over.id)
    if (activeIndex === -1 || overIndex === -1) return

    const next = [...sheets]
    const [moved] = next.splice(activeIndex, 1)
    next.splice(overIndex, 0, moved)
    const ids = next.map((sheet) => sheet.id)
    setOrderedIds(ids)
    reorderMutation.mutate(ids)
  }

  return (
    <div className="border-b border-border bg-background/60">
      <div className="mx-auto flex w-full max-w-[1600px] items-center gap-1 overflow-x-auto px-4 no-scrollbar sm:px-6">
        {!hideAllTab ? (
          <>
            <button
              type="button"
              onClick={() => onSelect('all')}
              className={cn(
                'group relative flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm transition-colors',
                activeSheetId === 'all'
                  ? 'border-foreground text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ImageIcon className="size-4" />
              <span className="font-medium">All Photos</span>
              <Badge
                variant="muted"
                className="h-5 min-w-5 justify-center px-1.5 text-[11px]"
              >
                {allCount.toLocaleString()}
              </Badge>
            </button>

            <div className="mx-1 h-5 w-px shrink-0 bg-border" />
          </>
        ) : null}

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={localSheetOrder.map((sheet) => sheet.id)}
            strategy={horizontalListSortingStrategy}
          >
            <div className="flex items-center gap-1">
              {localSheetOrder.map((sheet) => (
                <SortableSheetTab
                  key={sheet.id}
                  sheet={sheet}
                  active={activeSheetId === sheet.id}
                  canManage={canEditSheets}
                  onSelect={() => onSelect(sheet.id)}
                  onRename={() => {
                    setRenameSheet(sheet)
                    setRenameValue(sheet.name)
                  }}
                  onColor={(color) =>
                    updateMutation.mutate({
                      sheetId: sheet.id,
                      accentColor: color,
                    })
                  }
                  onDelete={() => {
                    setDeleteTarget(sheet)
                    setDeleteConfirm('')
                    setAssetAction('move')
                  }}
                  onShare={
                    onShareSheet ? () => onShareSheet(sheet.id) : undefined
                  }
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>

        {canEditSheets ? (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex h-11 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <Plus className="size-4" />
            New sheet
          </button>
        ) : null}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!newSheetName.trim()) return
              createMutation.mutate()
            }}
          >
            <DialogHeader>
              <DialogTitle>New sheet</DialogTitle>
              <DialogDescription>
                Sheets organize a project into segments. Keep them single-level,
                like an Excel workbook.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 space-y-2">
              <Label htmlFor="sheet-name">Sheet name</Label>
              <Input
                id="sheet-name"
                autoFocus
                placeholder="Day 1"
                value={newSheetName}
                onChange={(event) => setNewSheetName(event.target.value)}
              />
            </div>
            <DialogFooter className="mt-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!newSheetName.trim() || createMutation.isPending}
              >
                {createMutation.isPending ? 'Creating…' : 'Create sheet'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(renameSheet)}
        onOpenChange={(open) => {
          if (!open) setRenameSheet(null)
        }}
      >
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!renameSheet || !renameValue.trim()) return
              updateMutation.mutate(
                { sheetId: renameSheet.id, name: renameValue },
                {
                  onSuccess: async () => {
                    toast.success('Sheet renamed')
                    setRenameSheet(null)
                  },
                },
              )
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename sheet</DialogTitle>
              <DialogDescription>
                Counts and links remain attached to the sheet.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 space-y-2">
              <Label htmlFor="rename-sheet">Sheet name</Label>
              <Input
                id="rename-sheet"
                autoFocus
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
              />
            </div>
            <DialogFooter className="mt-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameSheet(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!renameValue.trim() || updateMutation.isPending}
              >
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{deleteTarget?.name}”</DialogTitle>
            <DialogDescription>
              This cannot be undone. Choose what happens to the{' '}
              {deleteTarget?.count.toLocaleString() ?? 0} photos on this sheet.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-2 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="delete-sheet-confirm">
                Type{' '}
                <span className="font-semibold text-foreground">
                  {deleteTarget?.name}
                </span>{' '}
                to confirm
              </Label>
              <Input
                id="delete-sheet-confirm"
                autoComplete="off"
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Photos on this sheet</Label>
              <Select
                value={assetAction}
                onValueChange={(value) =>
                  setAssetAction(value as 'move' | 'delete')
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="move">
                    Move to Unfiled (recommended)
                  </SelectItem>
                  <SelectItem value="delete">
                    Delete all photos on this sheet
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="mt-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                !deleteTarget ||
                deleteConfirm !== deleteTarget.name ||
                deleteMutation.isPending
              }
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget)
              }}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete sheet'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function readableSheetError(error: unknown) {
  const message = errorMessage(error)
  if (message.includes('SHEET_NAME_TAKEN'))
    return 'A sheet with that name already exists.'
  if (message.includes('RESERVED_SHEET_NAME'))
    return '“All” and “Unfiled” are reserved names.'
  if (message.includes('CONFIRMATION_MISMATCH'))
    return 'Sheet name did not match.'
  return message
}

type SortableSheetTabProps = {
  sheet: SheetSummary
  active: boolean
  canManage: boolean
  onSelect: () => void
  onRename: () => void
  onColor: (color: string | null) => void
  onDelete: () => void
  onShare?: () => void
}

function SortableSheetTab({
  sheet,
  active,
  canManage,
  onSelect,
  onRename,
  onColor,
  onDelete,
  onShare,
}: SortableSheetTabProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: sheet.id,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    zIndex: isDragging ? 20 : undefined,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'group relative flex h-11 shrink-0 items-center border-b-2 border-transparent',
        active && 'border-foreground',
        isDragging && 'shadow-lg',
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          'flex h-full items-center gap-2 rounded-t-md px-3 text-sm transition-colors',
          active
            ? 'text-foreground'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <span
          className="size-2 rounded-full"
          style={{
            backgroundColor: sheet.accentColor ?? 'transparent',
            border: sheet.accentColor ? 'none' : '1px solid currentColor',
            opacity: sheet.accentColor ? 1 : 0.35,
          }}
        />
        <span className="max-w-36 truncate font-medium">{sheet.name}</span>
        <Badge
          variant="muted"
          className="h-5 min-w-5 justify-center px-1.5 text-[11px]"
        >
          {sheet.count.toLocaleString()}
        </Badge>
      </button>

      {canManage ? (
        <>
          <span
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${sheet.name}`}
            className="mr-0.5 hidden h-6 w-3 cursor-grab items-center justify-center text-muted-foreground/50 group-hover:flex active:cursor-grabbing"
          >
            <span className="h-3 w-0.5 rounded bg-current" />
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`${sheet.name} options`}
                className="mr-1 flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
              >
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>{sheet.name}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={onRename}>
                <Pencil className="size-4" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Palette className="size-4" />
                  Tab color
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onSelect={() => onColor(null)}>
                    <span className="size-3 rounded-full border border-muted-foreground" />
                    No color
                  </DropdownMenuItem>
                  {TAB_COLORS.map((color) => (
                    <DropdownMenuItem
                      key={color.value}
                      onSelect={() => onColor(color.value)}
                    >
                      <span
                        className="size-3 rounded-full"
                        style={{ backgroundColor: color.value }}
                      />
                      {color.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {onShare ? (
                <DropdownMenuItem onSelect={onShare}>
                  <Share2 className="size-4" />
                  Share only this sheet
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 className="size-4" />
                Delete sheet
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : null}
    </div>
  )
}
