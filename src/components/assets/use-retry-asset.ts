import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { retryAsset } from '#/server/fns/assets'
import { errorMessage } from '#/lib/utils'

export function useRetryAsset(projectId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (assetId: string) =>
      retryAsset({ data: { projectId, assetId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'assets'],
      })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}
