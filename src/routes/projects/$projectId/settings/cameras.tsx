import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
  useQuery,
} from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Camera, Clock, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardContent } from '#/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import {
  camerasQueryOptions,
  membersQueryOptions,
  projectQueryOptions,
} from '#/lib/queries'
import type { CameraMapping } from '#/lib/types'
import { errorMessage } from '#/lib/utils'
import { deleteCamera, saveCamera } from '#/server/fns/cameras'

export const Route = createFileRoute('/projects/$projectId/settings/cameras')({
  component: CamerasSettingsPage,
})

function CamerasSettingsPage() {
  const { projectId } = Route.useParams()
  const queryClient = useQueryClient()
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))
  const { data: cameras } = useSuspenseQuery(camerasQueryOptions(projectId))
  const { data: members } = useQuery(membersQueryOptions(projectId))
  const [dialog, setDialog] = useState<{ camera?: CameraMapping } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CameraMapping | null>(null)

  const canManage = project.capabilities.canManageProject

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: ['project', projectId, 'cameras'],
    })
  }

  const deleteMutation = useMutation({
    mutationFn: (camera: CameraMapping) =>
      deleteCamera({ data: { projectId, cameraId: camera.id } }),
    onSuccess: async () => {
      toast.success('Camera removed')
      setDeleteTarget(null)
      await refresh()
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-medium">Camera mapping</h2>
          <p className="text-sm text-muted-foreground">
            Match camera bodies to photographers and normalize out-of-sync
            clocks.
          </p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setDialog({})}>
            <Plus className="size-4" />
            Add camera
          </Button>
        ) : null}
      </div>

      {cameras.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/30 px-6 py-16 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Camera className="size-5" />
          </div>
          <h3 className="mt-4 text-sm font-medium">No cameras mapped</h3>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Add a camera by serial number. Uploads will be credited
            automatically to the linked photographer.
          </p>
        </div>
      ) : (
        <Card>
          <CardContent className="divide-y divide-border p-0">
            {cameras.map((camera) => (
              <div
                key={camera.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background/60">
                  <Camera className="size-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{camera.label}</span>
                    {camera.clockOffsetSeconds !== 0 ? (
                      <Badge variant="secondary" className="gap-1 text-[10px]">
                        <Clock className="size-2.5" />
                        {formatOffset(camera.clockOffsetSeconds)}
                      </Badge>
                    ) : (
                      <Badge variant="muted" className="text-[10px]">
                        Clock synced
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {[camera.make, camera.model].filter(Boolean).join(' ') ||
                      'Unknown body'}
                    {camera.serialNumber ? ` · SN ${camera.serialNumber}` : ''}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Credits{' '}
                    <span className="text-foreground">
                      {camera.linkedUserName ?? 'the uploader'}
                    </span>
                  </div>
                </div>
                {canManage ? (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Edit camera"
                      onClick={() => setDialog({ camera })}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Delete camera"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => setDeleteTarget(camera)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <CameraDialog
        open={Boolean(dialog)}
        projectId={projectId}
        camera={dialog?.camera}
        members={members ?? []}
        onOpenChange={(open) => {
          if (!open) setDialog(null)
        }}
        onSaved={refresh}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {deleteTarget?.label}?</DialogTitle>
            <DialogDescription>
              Future uploads from this body will fall back to the uploader
              credit. Existing asset credits are unchanged.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget)
              }}
            >
              Remove camera
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CameraDialog({
  open,
  projectId,
  camera,
  members,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  projectId: string
  camera?: CameraMapping
  members: Array<{ userId: string; name: string }>
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void>
}) {
  const [label, setLabel] = useState('')
  const [make, setMake] = useState('')
  const [model, setModel] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [linkedUserId, setLinkedUserId] = useState('unlinked')
  const [offsetSeconds, setOffsetSeconds] = useState('0')

  useEffect(() => {
    if (!open) return
    setLabel(camera?.label ?? '')
    setMake(camera?.make ?? '')
    setModel(camera?.model ?? '')
    setSerialNumber(camera?.serialNumber ?? '')
    setLinkedUserId(camera?.linkedUserId ?? 'unlinked')
    setOffsetSeconds(String(camera?.clockOffsetSeconds ?? 0))
  }, [open, camera])

  const mutation = useMutation({
    mutationFn: () =>
      saveCamera({
        data: {
          projectId,
          cameraId: camera?.id,
          label,
          make,
          model,
          serialNumber,
          linkedUserId: linkedUserId === 'unlinked' ? undefined : linkedUserId,
          clockOffsetSeconds: Number(offsetSeconds) || 0,
        },
      }),
    onSuccess: async () => {
      toast.success(camera ? 'Camera updated' : 'Camera added')
      await onSaved()
      onOpenChange(false)
    },
    onError: (error) => {
      const message = errorMessage(error)
      toast.error(
        message.includes('CAMERA_SERIAL_TAKEN')
          ? 'That serial number is already mapped in this project.'
          : message,
      )
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{camera ? 'Edit camera' : 'Map a camera'}</DialogTitle>
          <DialogDescription>
            Uploads are credited by serial number first, then make and model.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="camera-label">Label</Label>
            <Input
              id="camera-label"
              placeholder="Alex — A7 IV"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="camera-make">Make</Label>
            <Input
              id="camera-make"
              placeholder="SONY"
              value={make}
              onChange={(event) => setMake(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="camera-model">Model</Label>
            <Input
              id="camera-model"
              placeholder="ILCE-7M4"
              value={model}
              onChange={(event) => setModel(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="camera-serial">Serial number</Label>
            <Input
              id="camera-serial"
              placeholder="Optional but recommended"
              value={serialNumber}
              onChange={(event) => setSerialNumber(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Credited photographer</Label>
            <Select value={linkedUserId} onValueChange={setLinkedUserId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unlinked">Fallback to uploader</SelectItem>
                {members.map((member) => (
                  <SelectItem key={member.userId} value={member.userId}>
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="camera-offset">Clock offset (seconds)</Label>
            <Input
              id="camera-offset"
              type="number"
              step="1"
              value={offsetSeconds}
              onChange={(event) => setOffsetSeconds(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Added to EXIF DateTimeOriginal. Use -90 for a camera running 1m30s
              fast. Current:{' '}
              <span className="text-foreground">
                {formatOffset(Number(offsetSeconds) || 0)}
              </span>
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!label.trim() || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending
              ? 'Saving…'
              : camera
                ? 'Save camera'
                : 'Add camera'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function formatOffset(seconds: number) {
  if (seconds === 0) return '0s'
  const sign = seconds > 0 ? '+' : '−'
  const absolute = Math.abs(seconds)
  const hours = Math.floor(absolute / 3600)
  const minutes = Math.floor((absolute % 3600) / 60)
  const remainingSeconds = absolute % 60
  const parts = []
  if (hours) parts.push(`${hours}h`)
  if (minutes) parts.push(`${minutes}m`)
  if (remainingSeconds || parts.length === 0) parts.push(`${remainingSeconds}s`)
  return `${sign}${parts.join(' ')}`
}
