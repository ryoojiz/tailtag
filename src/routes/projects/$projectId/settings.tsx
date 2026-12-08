import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { Camera, Link2, Settings, Users } from 'lucide-react'
import { projectQueryOptions } from '#/lib/queries'

export const Route = createFileRoute('/projects/$projectId/settings')({
  component: SettingsLayout,
})

const tabs = [
  {
    to: '/projects/$projectId/settings',
    label: 'General',
    icon: Settings,
    exact: true,
  },
  {
    to: '/projects/$projectId/settings/members',
    label: 'Members',
    icon: Users,
  },
  {
    to: '/projects/$projectId/settings/cameras',
    label: 'Cameras',
    icon: Camera,
  },
  {
    to: '/projects/$projectId/settings/share-links',
    label: 'Share links',
    icon: Link2,
  },
] as const

function SettingsLayout() {
  const { projectId } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-8 sm:px-6">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
          Project settings
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {project.project.name}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage access, camera credits, and delivery links.
        </p>
      </div>

      <nav className="mt-6 flex flex-wrap gap-1 border-b border-border pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon
          return (
            <Link
              key={tab.to}
              to={tab.to}
              params={{ projectId }}
              activeOptions={{ exact: 'exact' in tab ? tab.exact : false }}
              className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              activeProps={{ className: 'bg-accent text-foreground' }}
            >
              <Icon className="size-4" />
              {tab.label}
            </Link>
          )
        })}
      </nav>

      <div className="mt-8">
        <Outlet />
      </div>
    </div>
  )
}
