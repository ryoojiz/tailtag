import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { ArrowUpRight, Images, Layers3, Plus } from 'lucide-react'
import { AppHeader } from '#/components/layout/app-header'
import { CreateProjectDialog } from '#/components/projects/create-project-dialog'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { ROLE_LABELS } from '#/lib/permissions'
import { projectsQueryOptions, sessionQueryOptions } from '#/lib/queries'
import { formatRelative } from '#/lib/utils'

export const Route = createFileRoute('/')({
  beforeLoad: async ({ context, location }) => {
    const session =
      await context.queryClient.ensureQueryData(sessionQueryOptions)
    if (!session) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      })
    }
    await context.queryClient.ensureQueryData(projectsQueryOptions)
  },
  component: DashboardPage,
})

function DashboardPage() {
  const { data: projects } = useSuspenseQuery(projectsQueryOptions)
  const totalPhotos = projects.reduce(
    (total, project) => total + project.assetCount,
    0,
  )

  return (
    <div className="min-h-screen">
      <AppHeader>
        <CreateProjectDialog
          trigger={
            <Button size="sm" variant="secondary">
              <Plus className="size-4" />
              New project
            </Button>
          }
        />
      </AppHeader>

      <main className="mx-auto w-full max-w-[1600px] px-4 pb-20 pt-10 sm:px-6">
        <div className="flex flex-col gap-6 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Workbook dashboard
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Projects
            </h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              {projects.length === 0
                ? 'Create your first project to start organizing and culling event photography.'
                : `${projects.length} project${projects.length === 1 ? '' : 's'} · ${totalPhotos.toLocaleString()} photos catalogued`}
            </p>
          </div>
          <CreateProjectDialog />
        </div>

        {projects.length === 0 ? (
          <div className="mt-16 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/30 px-6 py-20 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Layers3 className="size-6" />
            </div>
            <h2 className="mt-5 text-lg font-medium">No projects yet</h2>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              Projects hold sheet tabs for each day or segment of an event, plus
              every photo, annotation, and delivery link.
            </p>
            <div className="mt-6">
              <CreateProjectDialog
                trigger={
                  <Button>
                    <Plus className="size-4" />
                    Create your first project
                  </Button>
                }
              />
            </div>
          </div>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((project, index) => (
              <Link
                key={project.id}
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="group focus-visible:outline-none"
              >
                <Card className="h-full overflow-hidden transition-colors group-hover:border-foreground/25 group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <div
                    className="relative h-28 border-b border-border bg-cover bg-center"
                    style={{
                      background: project.bannerUrl
                        ? `linear-gradient(to top, oklch(0.18 0.006 285 / 0.7), oklch(0.18 0.006 285 / 0.05)), url("${project.bannerUrl.replace(/["\\]/g, '')}")`
                        : index % 3 === 0
                          ? 'linear-gradient(135deg, oklch(0.3 0.02 260), oklch(0.18 0.006 285))'
                          : index % 3 === 1
                            ? 'linear-gradient(135deg, oklch(0.32 0.035 35), oklch(0.18 0.006 285))'
                            : 'linear-gradient(135deg, oklch(0.3 0.03 155), oklch(0.18 0.006 285))',
                    }}
                  >
                    {!project.bannerUrl ? (
                      <div className="absolute inset-0 opacity-30 [background-image:radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.25)_1px,transparent_0)] [background-size:16px_16px]" />
                    ) : null}
                    <Badge
                      variant="muted"
                      className="absolute left-4 top-4 backdrop-blur"
                    >
                      {ROLE_LABELS[project.role]}
                    </Badge>
                    <ArrowUpRight className="absolute right-4 top-4 size-4 text-white/50 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </div>
                  <div className="p-5">
                    <h2 className="truncate text-base font-medium">
                      {project.name}
                    </h2>
                    <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted-foreground">
                      {project.description || 'No description yet.'}
                    </p>
                    <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Images className="size-3.5" />
                        {project.assetCount.toLocaleString()} photos
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Layers3 className="size-3.5" />
                        {project.sheetCount} sheets
                      </span>
                      <span className="ml-auto">
                        {formatRelative(project.updatedAt)}
                      </span>
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
