import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { assetsQueryOptions } from '#/lib/queries'
import type { AssetSearch } from '#/lib/search'
import type { AssetCullPatch, AssetListItem } from '#/lib/types'
import { errorMessage } from '#/lib/utils'
import { setAssetCull } from '#/server/fns/assets'

export function useCullAssets(projectId: string, search: AssetSearch) {
  const queryClient = useQueryClient()
  const queryKey = assetsQueryOptions(projectId, search).queryKey

  return useMutation({
    mutationFn: (input: { assetIds: Array<string>; patch: AssetCullPatch }) =>
      setAssetCull({
        data: {
          projectId,
          assetIds: input.assetIds,
          ...input.patch,
        },
      }),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<Array<AssetListItem>>(queryKey)
      queryClient.setQueryData<Array<AssetListItem>>(queryKey, (current) =>
        current?.map((asset) =>
          input.assetIds.includes(asset.id)
            ? { ...asset, ...input.patch }
            : asset,
        ),
      )
      return { previous }
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous)
      }
      toast.error(errorMessage(error))
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'assets'],
      })
    },
  })
}
