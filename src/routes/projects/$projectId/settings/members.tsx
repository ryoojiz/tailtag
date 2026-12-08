import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import {
  MoreHorizontal,
  Pencil,
  Plus,
  Shield,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '#/components/common/user-avatar'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardContent } from '#/components/ui/card'
import { Checkbox } from '#/components/ui/checkbox'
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
  DropdownMenuSeparator,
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
import {
  emptyCapabilities,
  fullCapabilities,
  PERMISSION_KEYS,
  PERMISSION_META,
  ROLE_LABELS,
} from '#/lib/permissions'
import type { ProjectCapabilities, ProjectRole } from '#/lib/permissions'
import { membersQueryOptions, projectQueryOptions } from '#/lib/queries'
import type { ProjectMember } from '#/lib/types'
import { cn, errorMessage } from '#/lib/utils'
import {
  addProjectMember,
  removeProjectMember,
  updateProjectMember,
} from '#/server/fns/members'

export const Route = createFileRoute('/projects/$projectId/settings/members')({
  component: MembersSettingsPage,
})

type DialogState =
  { mode: 'add' } | { mode: 'edit'; member: ProjectMember } | null

function MembersSettingsPage() {
  const { projectId } = Route.useParams()
  const queryClient = useQueryClient()
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))
  const { data: members } = useSuspenseQuery(membersQueryOptions(projectId))
  const [dialog, setDialog] = useState<DialogState>(null)
  const [removeTarget, setRemoveTarget] = useState<ProjectMember | null>(null)

  const canManage = project.capabilities.canManageProject

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: ['project', projectId, 'members'],
    })
  }

  const removeMutation = useMutation({
    mutationFn: (member: ProjectMember) =>
      removeProjectMember({ data: { projectId, userId: member.userId } }),
    onSuccess: async () => {
      toast.success('Member removed')
      setRemoveTarget(null)
      await refresh()
    },
    onError: (error) => toast.error(readableMemberError(error)),
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-medium">Collaborators</h2>
          <p className="text-sm text-muted-foreground">
            Granular scopes decide upload, tagging, download, and sharing
            rights.
          </p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setDialog({ mode: 'add' })}>
            <UserPlus className="size-4" />
            Add member
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="divide-y divide-border p-0">
          {members.map((member) => (
            <div
              key={member.userId}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
            >
              <UserAvatar
                name={member.name}
                image={member.image}
                className="size-9"
              />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium">
                    {member.name}
                  </span>
                  <Badge
                    variant={member.role === 'owner' ? 'default' : 'muted'}
                    className="capitalize"
                  >
                    {ROLE_LABELS[member.role]}
                  </Badge>
                  {member.isOwner ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Shield className="size-3" />
                      Full control
                    </span>
                  ) : null}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {member.email}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {member.role === 'admin' || member.isOwner ? (
                    <Badge variant="outline" className="text-[10px]">
                      All permissions
                    </Badge>
                  ) : (
                    PERMISSION_KEYS.filter(
                      (key) => member.capabilities[key],
                    ).map((key) => (
                      <Badge
                        key={key}
                        variant="outline"
                        className="text-[10px]"
                      >
                        {PERMISSION_META[key].label}
                      </Badge>
                    ))
                  )}
                </div>
              </div>

              {canManage && !member.isOwner ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Member options"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() => setDialog({ mode: 'edit', member })}
                    >
                      <Pencil className="size-4" />
                      Edit permissions
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setRemoveTarget(member)}
                    >
                      <Trash2 className="size-4" />
                      Remove from project
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <MemberDialog
        mode={dialog?.mode ?? 'add'}
        open={Boolean(dialog)}
        projectId={projectId}
        member={dialog?.mode === 'edit' ? dialog.member : undefined}
        onOpenChange={(open) => {
          if (!open) setDialog(null)
        }}
        onSaved={refresh}
      />

      <Dialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removeTarget?.name}?</DialogTitle>
            <DialogDescription>
              They will immediately lose access to this project. Their uploads
              and annotations stay intact.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={removeMutation.isPending}
              onClick={() => {
                if (removeTarget) removeMutation.mutate(removeTarget)
              }}
            >
              {removeMutation.isPending ? 'Removing…' : 'Remove member'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function MemberDialog({
  mode,
  open,
  projectId,
  member,
  onOpenChange,
  onSaved,
}: {
  mode: 'add' | 'edit'
  open: boolean
  projectId: string
  member?: ProjectMember
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<ProjectRole>('photographer')
  const [capabilities, setCapabilities] = useState<ProjectCapabilities>({
    ...emptyCapabilities(),
    canTag: true,
    canDownloadRaster: true,
  })

  const isEdit = mode === 'edit' && Boolean(member)
  const isAdmin = role === 'admin'

  useEffect(() => {
    if (!open) return
    setEmail(member?.email ?? '')
    setRole(
      member?.role === 'owner'
        ? 'photographer'
        : (member?.role ?? 'photographer'),
    )
    setCapabilities(
      member
        ? { ...member.capabilities }
        : { ...emptyCapabilities(), canTag: true, canDownloadRaster: true },
    )
  }, [open, member])

  const mutation = useMutation({
    mutationFn: async () => {
      if (isEdit && member) {
        return updateProjectMember({
          data: {
            projectId,
            userId: member.userId,
            role: role as Exclude<ProjectRole, 'owner'>,
            capabilities,
          },
        })
      }
      return addProjectMember({
        data: {
          projectId,
          email,
          role: role as Exclude<ProjectRole, 'owner'>,
          capabilities,
        },
      })
    },
    onSuccess: async () => {
      toast.success(isEdit ? 'Permissions updated' : 'Member added')
      await onSaved()
      onOpenChange(false)
    },
    onError: (error) => toast.error(readableMemberError(error)),
  })

  function handleOpenChange(next: boolean) {
    if (next) {
      setEmail(member?.email ?? '')
      setRole(
        member?.role === 'owner'
          ? 'photographer'
          : (member?.role ?? 'photographer'),
      )
      setCapabilities(
        member
          ? { ...member.capabilities }
          : { ...emptyCapabilities(), canTag: true, canDownloadRaster: true },
      )
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? `Edit ${member?.name}` : 'Add a collaborator'}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update their role and fine-grained project scopes.'
              : 'They must already have a Tailtag account. Invite them with the exact email.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 py-2">
          {!isEdit ? (
            <div className="space-y-2">
              <Label htmlFor="member-email">Email address</Label>
              <Input
                id="member-email"
                type="email"
                autoFocus
                placeholder="photographer@studio.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
          ) : null}

          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={role}
              onValueChange={(value) => {
                const next = value as ProjectRole
                setRole(next)
                if (next === 'admin') setCapabilities(fullCapabilities())
                if (next === 'viewer') setCapabilities(emptyCapabilities())
                if (next === 'photographer') {
                  setCapabilities({
                    ...emptyCapabilities(),
                    canTag: true,
                    canDownloadRaster: true,
                  })
                }
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="photographer">Photographer</SelectItem>
                <SelectItem value="viewer">Viewer</SelectItem>
                <SelectItem value="admin">Admin — all permissions</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Project scopes</Label>
              {isAdmin ? (
                <span className="text-xs text-muted-foreground">
                  Admins automatically receive every scope
                </span>
              ) : null}
            </div>
            <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
              {PERMISSION_KEYS.map((key) => (
                <label
                  key={key}
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-md p-2 transition-colors hover:bg-accent/60',
                    isAdmin && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <Checkbox
                    checked={capabilities[key]}
                    disabled={isAdmin}
                    onCheckedChange={(checked) =>
                      setCapabilities((previous) => ({
                        ...previous,
                        [key]: checked === true,
                      }))
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-sm">
                      {PERMISSION_META[key].label}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {PERMISSION_META[key].description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={mutation.isPending || (isEdit ? false : !email.trim())}
            onClick={() => mutation.mutate()}
          >
            <Plus className="size-4" />
            {mutation.isPending
              ? 'Saving…'
              : isEdit
                ? 'Save permissions'
                : 'Add member'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function readableMemberError(error: unknown) {
  const message = errorMessage(error)
  if (message.includes('USER_NOT_FOUND')) {
    return 'No account found with that email. Ask them to sign up first.'
  }
  if (message.includes('ALREADY_OWNER'))
    return 'That user already owns this project.'
  if (message.includes('CANNOT_EDIT_OWNER'))
    return 'The project owner cannot be edited.'
  if (message.includes('CANNOT_REMOVE_OWNER'))
    return 'The project owner cannot be removed.'
  return message
}
