import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AlertTriangle, ImagePlus, Loader2, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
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
import { Separator } from '#/components/ui/separator'
import { Textarea } from '#/components/ui/textarea'
import { projectQueryOptions } from '#/lib/queries'
import { formatDate, errorMessage } from '#/lib/utils'
import { deleteProject, updateProject } from '#/server/fns/projects'

export const Route = createFileRoute('/projects/$projectId/settings/')({
  component: GeneralSettingsPage,
})

function GeneralSettingsPage() {
  const { projectId } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [name, setName] = useState(project.project.name)
  const [description, setDescription] = useState(
    project.project.description ?? '',
  )
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [bannerPreview, setBannerPreview] = useState<string | null>(null)
  const [bannerBusy, setBannerBusy] = useState(false)

  useEffect(() => {
    setName(project.project.name)
    setDescription(project.project.description ?? '')
  }, [project.project.name, project.project.description])

  useEffect(() => {
    return () => {
      if (bannerPreview) URL.revokeObjectURL(bannerPreview)
    }
  }, [bannerPreview])

  async function refreshProject() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['projects'] }),
    ])
  }

  async function uploadBanner() {
    if (!bannerFile) return
    setBannerBusy(true)
    try {
      const body = new FormData()
      body.append('file', bannerFile)
      const response = await fetch(`/api/projects/${projectId}/banner`, {
        method: 'POST',
        body,
      })
      if (!response.ok) throw new Error((await response.json()).error)
      toast.success('Cover banner updated')
      setBannerFile(null)
      setBannerPreview(null)
      await refreshProject()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBannerBusy(false)
    }
  }

  async function removeBanner() {
    setBannerBusy(true)
    try {
      const response = await fetch(`/api/projects/${projectId}/banner`, {
        method: 'DELETE',
      })
      if (!response.ok) throw new Error((await response.json()).error)
      toast.success('Cover banner removed')
      setBannerFile(null)
      setBannerPreview(null)
      await refreshProject()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBannerBusy(false)
    }
  }

  const updateMutation = useMutation({
    mutationFn: () =>
      updateProject({
        data: { projectId, name, description: description || null },
      }),
    onSuccess: async () => {
      toast.success('Project settings saved')
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const deleteMutation = useMutation({
    mutationFn: () =>
      deleteProject({ data: { projectId, confirmName: deleteConfirm } }),
    onSuccess: async () => {
      toast.success('Project deleted')
      queryClient.removeQueries({ queryKey: ['project', projectId] })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
      await navigate({ to: '/' })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const canManage = project.capabilities.canManageProject
  const dirty =
    name !== project.project.name ||
    description !== (project.project.description ?? '')

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
          <CardDescription>
            Name and describe the project workbook.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="settings-project-name">Project name</Label>
            <Input
              id="settings-project-name"
              value={name}
              disabled={!canManage}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="settings-project-description">Description</Label>
            <Textarea
              id="settings-project-description"
              value={description}
              disabled={!canManage}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Client, venue, deliverables, and shoot notes"
            />
          </div>
          {canManage ? (
            <div className="flex items-center justify-between pt-1">
              <p className="text-xs text-muted-foreground">
                Changes are visible to all project members.
              </p>
              <Button
                disabled={!dirty || !name.trim() || updateMutation.isPending}
                onClick={() => updateMutation.mutate()}
              >
                {updateMutation.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cover banner</CardTitle>
          <CardDescription>
            A wide image shown at the top of the project overview. Owners and
            admins can replace or remove it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative aspect-[8/3] w-full overflow-hidden rounded-xl border border-border bg-muted">
            {(bannerPreview ?? project.project.bannerUrl) ? (
              <img
                src={bannerPreview ?? project.project.bannerUrl ?? undefined}
                alt="Project cover banner preview"
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full items-center justify-center gap-2 bg-gradient-to-br from-muted to-background text-xs text-muted-foreground">
                <ImagePlus className="size-4" />
                No custom banner — using the default gradient
              </div>
            )}
          </div>
          {canManage &&
          (project.role === 'owner' || project.role === 'admin') ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="project-banner-file"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null
                  setBannerFile(file)
                  setBannerPreview(file ? URL.createObjectURL(file) : null)
                }}
              />
              <Button asChild size="sm" variant="outline" disabled={bannerBusy}>
                <label htmlFor="project-banner-file" className="cursor-pointer">
                  <ImagePlus className="size-4" />
                  Choose image
                </label>
              </Button>
              <Button
                size="sm"
                disabled={!bannerFile || bannerBusy}
                onClick={() => void uploadBanner()}
              >
                {bannerBusy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : null}
                Save banner
              </Button>
              {project.project.bannerUrl ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={bannerBusy}
                  onClick={() => void removeBanner()}
                >
                  <Trash2 className="size-4" />
                  Remove
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Cropped and resized to 1600×600 WebP on upload.
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Project metadata</CardTitle>
          <CardDescription>
            Read-only details for this workbook.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                Your role
              </dt>
              <dd className="mt-1">
                <Badge variant="muted" className="capitalize">
                  {project.role}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                Created
              </dt>
              <dd className="mt-1">{formatDate(project.project.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                Sheet tabs
              </dt>
              <dd className="mt-1">{project.sheets.length}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                Photos
              </dt>
              <dd className="mt-1">{project.counts.all.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                Unfiled photos
              </dt>
              <dd className="mt-1">
                {project.counts.unfiled.toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                Last updated
              </dt>
              <dd className="mt-1">{formatDate(project.project.updatedAt)}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {project.isOwner ? (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4" />
              Danger zone
            </CardTitle>
            <CardDescription>
              Deleting a project removes its sheets, assets, annotations, and
              share links.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Separator className="mb-4" />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                This action cannot be undone. Only the owner can delete the
                project.
              </p>
              <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
                Delete project
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this project?</DialogTitle>
            <DialogDescription>
              Type{' '}
              <span className="font-medium text-foreground">
                {project.project.name}
              </span>{' '}
              to confirm. Every sheet and asset in the workbook will be deleted.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="delete-project-confirm">Project name</Label>
            <Input
              id="delete-project-confirm"
              autoComplete="off"
              value={deleteConfirm}
              onChange={(event) => setDeleteConfirm(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={
                deleteConfirm !== project.project.name ||
                deleteMutation.isPending
              }
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete project'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
