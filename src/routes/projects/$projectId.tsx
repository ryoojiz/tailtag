import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { ProjectHeader } from '#/components/layout/project-header'
import { projectQueryOptions, sessionQueryOptions } from '#/lib/queries'

export const Route = createFileRoute('/projects/$projectId')({
  beforeLoad: async ({ context, location, params }) => {
    const session =
      await context.queryClient.ensureQueryData(sessionQueryOptions)
    if (!session) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      })
    }
    await context.queryClient.ensureQueryData(
      projectQueryOptions(params.projectId),
    )
  },
  component: ProjectLayout,
})

function ProjectLayout() {
  const { projectId } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQueryOptions(projectId))

  return (
    <div className="min-h-screen">
      <ProjectHeader project={project} />
      <Outlet />
    </div>
  )
}
