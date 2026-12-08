import { queryOptions } from '@tanstack/react-query'
import type { AssetSearch } from '#/lib/search'
import { listAssets } from '#/server/fns/assets'
import { listCameras } from '#/server/fns/cameras'
import { listProjectMembers } from '#/server/fns/members'
import { getProject, listProjects } from '#/server/fns/projects'
import { listShareLinks } from '#/server/fns/share-links'
import { fetchSession } from '#/server/fns/session'

export const sessionQueryOptions = queryOptions({
  queryKey: ['session'],
  queryFn: () => fetchSession(),
  staleTime: 60_000,
})

export const projectsQueryOptions = queryOptions({
  queryKey: ['projects'],
  queryFn: () => listProjects(),
})

export function projectQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ['project', projectId],
    queryFn: () => getProject({ data: { projectId } }),
  })
}

export function membersQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ['project', projectId, 'members'],
    queryFn: () => listProjectMembers({ data: { projectId } }),
  })
}

export function camerasQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ['project', projectId, 'cameras'],
    queryFn: () => listCameras({ data: { projectId } }),
  })
}

export function assetsQueryOptions(projectId: string, search: AssetSearch) {
  return queryOptions({
    queryKey: ['project', projectId, 'assets', search],
    queryFn: () => listAssets({ data: { projectId, search } }),
  })
}

export function shareLinksQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ['project', projectId, 'share-links'],
    queryFn: () => listShareLinks({ data: { projectId } }),
  })
}
