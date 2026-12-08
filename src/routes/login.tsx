import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { Camera, Keyboard, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Brand } from '#/components/layout/brand'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { signIn } from '#/lib/auth-client'
import { sessionQueryOptions } from '#/lib/queries'

const loginSearchSchema = z.object({
  redirect: z.string().optional(),
})

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context }) => {
    const session =
      await context.queryClient.ensureQueryData(sessionQueryOptions)
    if (session) throw redirect({ to: '/' })
  },
  component: LoginPage,
})

function safeRedirect(value: string | undefined) {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/'
  return value
}

function LoginPage() {
  const { redirect: redirectTarget } = Route.useSearch()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signupPasswordKey, setSignupPasswordKey] = useState('')
  const [pending, setPending] = useState(false)

  const target = safeRedirect(redirectTarget)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)

    try {
      if (mode === 'signup') {
        const response = await fetch('/api/auth/sign-up/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            name,
            passwordKey: signupPasswordKey,
          }),
        })
        const result: { error?: { message?: string } } = await response.json()

        if (!response.ok) {
          throw new Error(result.error?.message ?? 'Account creation failed')
        }
      } else {
        const result = await signIn.email({ email, password })

        if (result.error) {
          throw new Error(result.error.message ?? 'Authentication failed')
        }
      }

      await queryClient.invalidateQueries({ queryKey: ['session'] })
      toast.success(mode === 'signup' ? 'Account created' : 'Welcome back')
      window.location.assign(target)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Authentication failed',
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]">
      <div className="relative hidden overflow-hidden border-r border-border bg-card/30 p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 [background-image:radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.08)_1px,transparent_0)] [background-size:22px_22px]" />
        <Brand className="relative" />

        <div className="relative max-w-md">
          <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight">
            Cull fast. Annotate precisely. Deliver confidently.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            One workbook per shoot. Sheet tabs for every day and segment. RAW
            and raster bundles stay together, clients only ever see light
            previews.
          </p>

          <div className="mt-10 space-y-4">
            {[
              [
                Keyboard,
                'Keyboard-first culling',
                '1–5 tagging, arrows, zero-latency previews.',
              ],
              [
                Camera,
                'Camera-aware credits',
                'EXIF serial matching and clock-offset normalization.',
              ],
              [
                ShieldCheck,
                'Granular delivery',
                'Sheet-scoped share links, PIN gates, RAW stays private.',
              ],
            ].map(([Icon, title, copy]) => {
              const FeatureIcon = Icon as typeof Keyboard
              return (
                <div key={String(title)} className="flex gap-3">
                  <div className="mt-0.5 flex size-8 items-center justify-center rounded-lg border border-border bg-background/60">
                    <FeatureIcon className="size-4 text-muted-foreground" />
                  </div>
                  <div>
                    <div className="text-sm font-medium">{String(title)}</div>
                    <div className="text-xs text-muted-foreground">
                      {String(copy)}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <Brand className="mb-10 lg:hidden" />

          <div className="mb-6">
            <h2 className="text-2xl font-semibold tracking-tight">
              {mode === 'signin' ? 'Sign in to Tailtag' : 'Create your account'}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {mode === 'signin'
                ? 'Continue to your project workbooks.'
                : 'Start a project and invite your team.'}
            </p>
          </div>

          <div className="mb-5 grid grid-cols-2 rounded-lg border border-border bg-card p-1 text-sm">
            <button
              type="button"
              onClick={() => setMode('signin')}
              className={`rounded-md px-3 py-1.5 transition-colors ${mode === 'signin' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`rounded-md px-3 py-1.5 transition-colors ${mode === 'signup' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' ? (
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@studio.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete={
                  mode === 'signup' ? 'new-password' : 'current-password'
                }
                placeholder="At least 8 characters"
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>

            {mode === 'signup' ? (
              <div className="space-y-2">
                <Label htmlFor="signup-password-key">Password key</Label>
                <Input
                  id="signup-password-key"
                  type="password"
                  autoComplete="off"
                  value={signupPasswordKey}
                  onChange={(event) => setSignupPasswordKey(event.target.value)}
                  required
                />
              </div>
            ) : null}

            <Button type="submit" className="w-full" disabled={pending}>
              {pending
                ? 'Please wait…'
                : mode === 'signin'
                  ? 'Sign in'
                  : 'Create account'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
