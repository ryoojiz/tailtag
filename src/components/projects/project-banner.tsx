import type { ReactNode } from 'react'

const FALLBACK_GRADIENT =
  'linear-gradient(135deg, oklch(0.31 0.04 260), oklch(0.18 0.006 285) 70%)'

/**
 * Shared hero treatment for a project. Works with a custom R2 banner and with
 * the gradient fallback; the overlay keeps titles and actions readable in both
 * cases.
 */
export function ProjectBanner({
  name,
  bannerUrl,
  subtitle,
  children,
}: {
  name: string
  bannerUrl?: string | null
  subtitle?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="relative mt-6 overflow-hidden rounded-2xl border border-border bg-card/30">
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={
          bannerUrl
            ? { backgroundImage: `url("${bannerUrl.replace(/["\\]/g, '')}")` }
            : { background: FALLBACK_GRADIENT }
        }
      />
      {!bannerUrl ? (
        <div className="absolute inset-0 opacity-30 [background-image:radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.22)_1px,transparent_0)] [background-size:18px_18px]" />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-background/10" />

      <div className="relative flex min-h-40 flex-wrap items-end justify-between gap-4 px-5 py-6 sm:min-h-52 sm:px-7">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-white/60">
            Project
          </p>
          <h1 className="mt-1.5 truncate text-2xl font-semibold tracking-tight text-white drop-shadow-sm sm:text-3xl">
            {name}
          </h1>
          {subtitle ? (
            <div className="mt-1.5 text-sm text-white/75">{subtitle}</div>
          ) : null}
        </div>
        {children ? (
          <div className="flex flex-wrap items-center gap-2">{children}</div>
        ) : null}
      </div>
    </div>
  )
}
