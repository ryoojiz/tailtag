import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import {
  Camera,
  ListChecks,
  Loader2,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '#/components/common/user-avatar'
import { AppHeader } from '#/components/layout/app-header'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import type { CullMode, SessionUser } from '#/lib/types'
import { sessionQueryOptions } from '#/lib/queries'
import { cn, errorMessage } from '#/lib/utils'
import { updateUserSettings } from '#/server/fns/user-settings'

export const Route = createFileRoute('/settings')({
  beforeLoad: async ({ context }) => {
    const session =
      await context.queryClient.ensureQueryData(sessionQueryOptions)
    if (!session) {
      throw redirect({ to: '/login', search: { redirect: '/settings' } })
    }
  },
  component: UserSettingsPage,
})

const modes: Array<{
  value: CullMode
  label: string
  description: string
  icon: typeof Star
}> = [
  {
    value: 'stars',
    label: '1–5 Stars',
    description: 'Rate each photo from one to five stars.',
    icon: Star,
  },
  {
    value: 'status',
    label: 'Delete / Needs Edit / Okay',
    description: 'Sort quickly into edit decisions.',
    icon: ListChecks,
  },
]

function UserSettingsPage() {
  const { data: user } = useSuspenseQuery(sessionQueryOptions)
  if (!user) return null
  return <UserSettingsForm user={user} />
}

function UserSettingsForm({ user }: { user: SessionUser }) {
  const queryClient = useQueryClient()

  const [name, setName] = useState(user.name)
  const [mode, setMode] = useState<CullMode>(user.defaultCullMode)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [avatarBusy, setAvatarBusy] = useState(false)

  useEffect(() => {
    setName(user.name)
    setMode(user.defaultCullMode)
  }, [user.name, user.defaultCullMode])

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview)
    }
  }, [avatarPreview])

  const saveMutation = useMutation({
    mutationFn: () =>
      updateUserSettings({ data: { name, defaultCullMode: mode } }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(sessionQueryOptions.queryKey, updated)
      toast.success('Preferences saved')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  async function saveAvatar() {
    if (!avatarFile) return
    setAvatarBusy(true)
    try {
      const body = new FormData()
      body.append('file', avatarFile)
      body.append('zoom', String(zoom))
      const response = await fetch('/api/user/avatar', { method: 'POST', body })
      const payload = (await response.json()) as {
        image?: string
        error?: string
      }
      if (!response.ok || !payload.image) {
        throw new Error(payload.error ?? 'AVATAR_UPLOAD_FAILED')
      }
      queryClient.setQueryData(sessionQueryOptions.queryKey, {
        ...user,
        image: payload.image,
      })
      setAvatarFile(null)
      setAvatarPreview(null)
      setZoom(1)
      toast.success('Profile picture updated')
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setAvatarBusy(false)
    }
  }

  async function removeAvatar() {
    setAvatarBusy(true)
    try {
      const response = await fetch('/api/user/avatar', { method: 'DELETE' })
      if (!response.ok) throw new Error('AVATAR_REMOVE_FAILED')
      queryClient.setQueryData(sessionQueryOptions.queryKey, {
        ...user,
        image: null,
      })
      setAvatarFile(null)
      setAvatarPreview(null)
      setZoom(1)
      toast.success('Profile picture removed')
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setAvatarBusy(false)
    }
  }

  const dirty = name !== user.name || mode !== user.defaultCullMode

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl px-4 pb-24 pt-10 sm:px-6">
        <div className="border-b border-border pb-6">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Account
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            User settings
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your profile, avatar, and culling defaults.
          </p>
        </div>

        <div className="mt-8 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Profile picture</CardTitle>
              <CardDescription>
                A square WebP avatar shown across projects, credits, and
                annotations.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-5">
                <div className="size-24 shrink-0 overflow-hidden rounded-full border border-border bg-muted">
                  {(avatarPreview ?? user.image) ? (
                    <img
                      src={avatarPreview ?? user.image ?? undefined}
                      alt="Profile preview"
                      className="size-full object-cover"
                      style={{ transform: `scale(${zoom})` }}
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center">
                      <UserAvatar
                        name={name || user.name}
                        className="size-full"
                      />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  <Input
                    id="avatar-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="max-w-xs text-xs"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null
                      setAvatarFile(file)
                      setAvatarPreview(file ? URL.createObjectURL(file) : null)
                      setZoom(1)
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      disabled={!avatarFile || avatarBusy}
                      onClick={() => void saveAvatar()}
                    >
                      {avatarBusy ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Camera className="size-4" />
                      )}
                      Save picture
                    </Button>
                    {user.image ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={avatarBusy}
                        onClick={() => void removeAvatar()}
                      >
                        <Trash2 className="size-4" />
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="max-w-xs space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="avatar-zoom">Crop zoom</Label>
                  <span className="text-muted-foreground">
                    {zoom.toFixed(1)}×
                  </span>
                </div>
                <Input
                  id="avatar-zoom"
                  type="range"
                  min="1"
                  max="2"
                  step="0.1"
                  value={zoom}
                  disabled={!avatarPreview}
                  onChange={(event) => setZoom(Number(event.target.value))}
                />
                <p className="text-xs text-muted-foreground">
                  Drag the slider to zoom into the center of your photo.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Account details</CardTitle>
              <CardDescription>
                How your name and culling defaults appear to your team.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="settings-name">Display name</Label>
                <Input
                  id="settings-name"
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="settings-email">Email</Label>
                <Input
                  id="settings-email"
                  value={user.email}
                  disabled
                  className="text-muted-foreground"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  Default culling mode
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {modes.map((option) => {
                    const Icon = option.icon
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={mode === option.value}
                        onClick={() => setMode(option.value)}
                        className={cn(
                          'flex items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                          mode === option.value
                            ? 'border-foreground/40 bg-accent'
                            : 'border-border bg-background/50 hover:border-foreground/20',
                        )}
                      >
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/60">
                          <Icon className="size-4 text-muted-foreground" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">
                            {option.label}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {option.description}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </fieldset>

              <div className="flex items-center justify-between border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  Preferences apply the next time you open a project.
                </p>
                <Button
                  disabled={!dirty || !name.trim() || saveMutation.isPending}
                  onClick={() => saveMutation.mutate()}
                >
                  {saveMutation.isPending ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <UserRound className="size-3.5" />
            Signed in as {user.email}
          </div>
        </div>
      </main>
    </div>
  )
}
