import { Link } from '@tanstack/react-router'
import { cn } from '#/lib/utils'

export function Brand({
  className,
  compact = false,
}: {
  className?: string
  compact?: boolean
}) {
  return (
    <Link
      to="/"
      className={cn(
        'flex items-center gap-2.5 text-foreground transition-opacity hover:opacity-90',
        className,
      )}
    >
      <span className="flex size-8 items-center justify-center overflow-hidden rounded-lg bg-foreground text-background">
        <img
          src="/icon-512.png"
          alt="Tailtag"
          className=" size-full object-contain"
        />
      </span>
      {!compact && (
        <span className="text-lg font-semibold">
          Tailtag
        </span>
      )}
    </Link>
  )
}