import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#/components/ui/alert-dialog'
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
import { Checkbox } from '#/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { projectQueryOptions, shareLinksQueryOptions } from '#/lib/queries'
import type { ShareAccessMode, ShareLinkSummary } from '#/lib/types'
import { errorMessage } from '#/lib/utils'
import {
  createShareLink,
  revokeShareLink,
  rotateShareLink,
  updateShareLinkScope,
} from '#/server/fns/share-links'

export const Route = createFileRoute(
  '/projects/$projectId/settings/share-links',
)({
  component: ShareLinksSettingsPage,
})

function ShareLinksSettingsPage() {
  const { projectId } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))
  const { data: links, isLoading } = useQuery(shareLinksQueryOptions(projectId))
  const canManage = project.capabilities.canManageLinks

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-background/60">
                <Link2 className="size-4 text-muted-foreground" />
              </div>
              <div>
                <CardTitle>Client delivery links</CardTitle>
                <CardDescription>
                  Revocable galleries with optional PIN and download access.
                </CardDescription>
              </div>
            </div>
            {canManage ? (
              <CreateShareLinkDialog
                projectId={projectId}
                sheets={project.sheets.filter((sheet) => !sheet.isSystem)}
              />
            ) : (
              <Badge variant="muted">View only</Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading links…</p>
          ) : !links || links.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center">
              <p className="text-sm font-medium">No delivery links yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Create a link to send a client a gallery of previews, with or
                without a PIN. Downloads follow the link setting.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {links.map((link) => (
                <ShareLinkRow
                  key={link.id}
                  link={link}
                  projectId={projectId}
                  canManage={canManage}
                  sheets={project.sheets.filter((sheet) => !sheet.isSystem)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">How delivery works</CardTitle>
          <CardDescription>
            Links only expose previews and files from the sheets you choose.
            Photos marked “Delete” during culling are never delivered.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-3">
          <div>
            <p className="font-medium text-foreground">Anyone with the link</p>
            <p className="mt-1 text-xs">
              No login. Best for quick client reviews.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Passcode protected</p>
            <p className="mt-1 text-xs">
              Share the passcode separately over chat or email.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Downloads</p>
            <p className="mt-1 text-xs">
              When enabled, clients get a ZIP of edited/high-res files.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function ShareLinkRow({
  link,
  projectId,
  canManage,
  sheets,
}: {
  link: ShareLinkSummary
  projectId: string
  canManage: boolean
  sheets: Array<{ id: string; name: string }>
}) {
  const queryClient = useQueryClient()
  const [revealedUrl, setRevealedUrl] = useState<string | null>(null)
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const [scopeOpen, setScopeOpen] = useState(false)
  const [scopeIds, setScopeIds] = useState<Array<string> | null>(null)

  const rotate = useMutation({
    mutationFn: () => rotateShareLink({ data: { projectId, linkId: link.id } }),
    onSuccess: async (result) => {
      setRevealedUrl(result.url)
      await queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'share-links'],
      })
      toast.success('New link generated — copy it now')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const revoke = useMutation({
    mutationFn: () => revokeShareLink({ data: { projectId, linkId: link.id } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'share-links'],
      })
      toast.success('Link revoked')
      setConfirmRevoke(false)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const updateScope = useMutation({
    mutationFn: () =>
      updateShareLinkScope({
        data: {
          projectId,
          linkId: link.id,
          allowedSheetIds: scopeIds ?? [],
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'share-links'],
      })
      setScopeOpen(false)
      toast.success('Link sheet scope updated')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const expired = link.expiresAt ? new Date(link.expiresAt) < new Date() : false
  const status = link.revokedAt ? 'Revoked' : expired ? 'Expired' : 'Active'
  const scopeLabel = link.allowedSheetIds
    ? link.sheetNames.length
      ? link.sheetNames.join(', ')
      : 'No available sheets'
    : 'Every sheet'

  return (
    <div className="flex flex-wrap items-center gap-4 p-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium">{link.label}</p>
          <Badge
            variant={
              status === 'Active'
                ? 'default'
                : status === 'Expired'
                  ? 'muted'
                  : 'destructive'
            }
          >
            {status}
          </Badge>
          <Badge variant="outline">
            {link.accessMode === 'pin'
              ? 'Passcode'
              : link.accessMode === 'login_required'
                ? 'Login required'
                : 'Open link'}
          </Badge>
          {link.allowDownload ? (
            <Badge variant="secondary">Downloads</Badge>
          ) : null}
          {link.allowFavorites ? (
            <Badge variant="outline">Favorites</Badge>
          ) : null}
          {link.allowAnnotations ? (
            <Badge variant="outline">Pin annotations</Badge>
          ) : null}
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {scopeLabel} · {link.assetCount.toLocaleString()} photo
          {link.assetCount === 1 ? '' : 's'} · token {link.tokenPrefix}…{' '}
          {link.expiresAt
            ? `· expires ${new Date(link.expiresAt).toLocaleDateString()}`
            : '· no expiry'}
        </p>
        {revealedUrl ? (
          <CopyField value={revealedUrl} />
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            The full URL is only shown right after creation or rotation.
          </p>
        )}
      </div>

      {canManage ? (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setScopeIds(
                link.allowedSheetIds?.filter((id) =>
                  sheets.some((sheet) => sheet.id === id),
                ) ?? null,
              )
              setScopeOpen(true)
            }}
          >
            Edit sheets
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={rotate.isPending}
            onClick={() => rotate.mutate()}
          >
            {rotate.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            New link
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={Boolean(link.revokedAt) || revoke.isPending}
            onClick={() => setConfirmRevoke(true)}
          >
            <Trash2 className="size-4" />
            Revoke
          </Button>
        </div>
      ) : null}

      <Dialog
        open={scopeOpen}
        onOpenChange={(open) => {
          setScopeOpen(open)
          if (!open) updateScope.reset()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit shared sheets</DialogTitle>
            <DialogDescription>
              Choose All Sheets or one or more sheets available through this
              link.
            </DialogDescription>
          </DialogHeader>
          <SheetScopePicker
            sheets={sheets}
            selectedSheetIds={scopeIds}
            onChange={setScopeIds}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setScopeOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                (scopeIds !== null && scopeIds.length === 0) ||
                updateScope.isPending
              }
              onClick={() => updateScope.mutate()}
            >
              {updateScope.isPending ? 'Saving…' : 'Save scope'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmRevoke} onOpenChange={setConfirmRevoke}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke “{link.label}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Anyone with the current URL loses access immediately. Photos stay
              in the project.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => revoke.mutate()}
              disabled={revoke.isPending}
            >
              Revoke link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Copy failed — select the text manually')
    }
  }

  return (
    <div className="mt-2 flex items-center gap-2">
      <Input readOnly value={value} className="h-8 font-mono text-xs" />
      <Button size="sm" variant="outline" onClick={() => void copy()}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}

function CreateShareLinkDialog({
  projectId,
  sheets,
}: {
  projectId: string
  sheets: Array<{ id: string; name: string }>
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('Client gallery')
  const [allowedSheetIds, setAllowedSheetIds] = useState<Array<string> | null>(
    null,
  )
  const [accessMode, setAccessMode] = useState<ShareAccessMode>('guest')
  const [passcode, setPasscode] = useState('')
  const [showPasscode, setShowPasscode] = useState(false)
  const [allowDownload, setAllowDownload] = useState(true)
  const [allowFavorites, setAllowFavorites] = useState(true)
  const [allowAnnotations, setAllowAnnotations] = useState(false)
  const [expiry, setExpiry] = useState('30')
  const [createdUrl, setCreatedUrl] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () =>
      createShareLink({
        data: {
          projectId,
          label,
          allowedSheetIds: allowedSheetIds ?? [],
          accessMode,
          passcode: accessMode === 'pin' ? passcode : undefined,
          allowDownload,
          allowFavorites,
          allowAnnotations,
          expiresInDays: expiry === 'never' ? 0 : Number(expiry),
        },
      }),
    onSuccess: async (result) => {
      setCreatedUrl(result.url)
      await queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'share-links'],
      })
      toast.success('Delivery link created')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  function reset() {
    setLabel('Client gallery')
    setAllowedSheetIds(null)
    setAccessMode('guest')
    setPasscode('')
    setShowPasscode(false)
    setAllowDownload(true)
    setAllowFavorites(true)
    setAllowAnnotations(false)
    setExpiry('30')
    setCreatedUrl(null)
    create.reset()
  }

  const passcodeValue = passcode.trim()
  const valid =
    label.trim().length > 0 &&
    (accessMode !== 'pin' ||
      (passcodeValue.length >= 8 && passcodeValue.length <= 128))

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) reset()
      }}
    >
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        New link
      </Button>
      <DialogContent>
        {createdUrl ? (
          <>
            <DialogHeader>
              <DialogTitle>Link ready to send</DialogTitle>
              <DialogDescription>
                Copy it now — for security only a hash is stored, so this URL
                cannot be shown again. You can rotate it later to get a new one.
              </DialogDescription>
            </DialogHeader>
            <div className="py-2">
              <CopyField value={createdUrl} />
            </div>
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>New delivery link</DialogTitle>
              <DialogDescription>
                Clients see previews only; downloads follow the toggle below.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-2">
              <div className="grid gap-2">
                <Label htmlFor="share-label">Link label</Label>
                <Input
                  id="share-label"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Wedding preview for the couple"
                  maxLength={120}
                />
              </div>

              <div className="grid gap-2">
                <Label>Sheet scope</Label>
                <SheetScopePicker
                  sheets={sheets}
                  selectedSheetIds={allowedSheetIds}
                  onChange={setAllowedSheetIds}
                />
              </div>

              <div className="grid gap-2">
                <Label>Access</Label>
                <Select
                  value={accessMode}
                  onValueChange={(value) =>
                    setAccessMode(value as ShareAccessMode)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="guest">Anyone with the link</SelectItem>
                    <SelectItem value="pin">Passcode protected</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {accessMode === 'pin' ? (
                <div className="grid gap-2">
                  <Label htmlFor="share-passcode">Passcode</Label>
                  <div className="relative">
                    <Input
                      id="share-passcode"
                      type={showPasscode ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={128}
                      value={passcode}
                      onChange={(event) => setPasscode(event.target.value)}
                      placeholder="8 or more characters"
                      className="pr-20"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="absolute right-1 top-1/2 size-7 -translate-y-1/2"
                      onClick={() => setShowPasscode((previous) => !previous)}
                      aria-label={
                        showPasscode ? 'Hide passcode' : 'Show passcode'
                      }
                    >
                      {showPasscode ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    At least 8 characters. Send this separately from the link.
                  </p>
                </div>
              ) : null}

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Allow downloads</p>
                  <p className="text-xs text-muted-foreground">
                    Clients can export a ZIP of edited/high-res files.
                  </p>
                </div>
                <Switch
                  checked={allowDownload}
                  onCheckedChange={setAllowDownload}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Allow pin annotations</p>
                  <p className="text-xs text-muted-foreground">
                    Clients can add pins to shared photos.
                  </p>
                </div>
                <Switch
                  checked={allowAnnotations}
                  onCheckedChange={setAllowAnnotations}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Allow client favorites</p>
                  <p className="text-xs text-muted-foreground">
                    Clients can save favorites for this gallery.
                  </p>
                </div>
                <Switch
                  checked={allowFavorites}
                  onCheckedChange={setAllowFavorites}
                />
              </div>

              <div className="grid gap-2">
                <Label>Expires</Label>
                <Select value={expiry} onValueChange={setExpiry}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7">In 7 days</SelectItem>
                    <SelectItem value="30">In 30 days</SelectItem>
                    <SelectItem value="90">In 90 days</SelectItem>
                    <SelectItem value="never">Never</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => create.mutate()}
                disabled={
                  !valid ||
                  (allowedSheetIds !== null && allowedSheetIds.length === 0) ||
                  create.isPending
                }
              >
                {create.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Link2 className="size-4" />
                )}
                Create link
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SheetScopePicker({
  sheets,
  selectedSheetIds,
  onChange,
}: {
  sheets: Array<{ id: string; name: string }>
  selectedSheetIds: Array<string> | null
  onChange: (sheetIds: Array<string> | null) => void
}) {
  return (
    <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
      <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 text-sm">
        <Checkbox
          checked={selectedSheetIds === null}
          onCheckedChange={(checked) => {
            if (checked) onChange(null)
            else onChange([])
          }}
        />
        All Sheets
      </label>
      {sheets.map((sheet) => (
        <label
          key={sheet.id}
          className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 text-sm"
        >
          <Checkbox
            checked={selectedSheetIds?.includes(sheet.id) ?? false}
            onCheckedChange={(checked) => {
              const next = new Set(selectedSheetIds ?? [])
              if (checked) next.add(sheet.id)
              else next.delete(sheet.id)
              onChange(Array.from(next))
            }}
          />
          {sheet.name}
        </label>
      ))}
    </div>
  )
}
