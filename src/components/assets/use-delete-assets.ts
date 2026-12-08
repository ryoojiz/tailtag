import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { projectQueryOptions } from '#/lib/queries'
import { errorMessage } from '#/lib/utils'
import { deleteAssets } from '#/server/fns/assets'

export function useDeleteAssets(projectId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { assetIds?: Array<string>; deleteTagged?: boolean }) =>
      deleteAssets({
        data: {
          projectId,
          assetIds: input.assetIds,
          deleteTagged: input.deleteTagged,
        },
      }),
    onSuccess: async ({ deleted }) => {
      toast.success(`Deleted ${deleted} photo${deleted === 1 ? '' : 's'}`)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['project', projectId, 'assets'],
        }),
        queryClient.invalidateQueries({
          queryKey: projectQueryOptions(projectId).queryKey,
        }),
      ])
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}
