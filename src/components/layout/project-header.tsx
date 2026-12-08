import { Link } from '@tanstack/react-router'
import { ChevronRight, Images, Settings } from 'lucide-react'
import type { ProjectDetail } from '#/lib/types'
import { cn } from '#/lib/utils'
import { Brand } from './brand'
import { UserMenu } from './user-menu'

export function ProjectHeader({ project }: { project: ProjectDetail }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center gap-3 px-4 sm:px-6">
        <Brand compact />
        <div className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
          <Link
            to="/"
            className="truncate text-muted-foreground transition-colors hover:text-foreground"
          >
            Projects
          </Link>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />
          <span className="max-w-56 truncate font-medium">
            {project.project.name}
          </span>
        </div>

        <nav className="ml-2 flex items-center gap-1">
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.project.id }}
            activeOptions={{ exact: true }}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            activeProps={{ className: 'bg-accent text-foreground' }}
          >
            <Images className="size-4" />
            <span className="hidden sm:inline">Photos</span>
          </Link>
          <Link
            to="/projects/$projectId/settings"
            params={{ projectId: project.project.id }}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            activeProps={{ className: 'bg-accent text-foreground' }}
          >
            <Settings className="size-4" />
            <span className="hidden sm:inline">Settings</span>
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <span
            className={cn(
              'hidden items-center rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground md:inline-flex',
            )}
          >
            {project.role}
          </span>
          <UserMenu />
        </div>
      </div>
    </header>
  )
}
