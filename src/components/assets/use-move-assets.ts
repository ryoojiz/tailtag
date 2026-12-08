import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { projectQueryOptions } from '#/lib/queries'
import { errorMessage } from '#/lib/utils'
import { moveAssetsToSheet } from '#/server/fns/assets'

export function useMoveAssets(projectId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { assetIds: Array<string>; sheetId: string }) =>
      moveAssetsToSheet({
        data: {
          projectId,
          assetIds: input.assetIds,
          sheetId: input.sheetId,
        },
      }),
    onSuccess: async ({ moved, sheetName }) => {
      toast.success(
        `Moved ${moved} photo${moved === 1 ? '' : 's'} to ${sheetName}`,
      )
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
