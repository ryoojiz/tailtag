import { Avatar, AvatarFallback, AvatarImage } from '#/components/ui/avatar'
import { cn, initials } from '#/lib/utils'

/**
 * One avatar treatment everywhere a user is shown: navbar, member lists,
 * photographer credits, and annotation pins. Always falls back to initials.
 */
export function UserAvatar({
  name,
  image,
  className,
}: {
  name: string
  image?: string | null
  className?: string
}) {
  return (
    <Avatar className={cn('size-8', className)}>
      {image ? <AvatarImage src={image} alt={name} /> : null}
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
