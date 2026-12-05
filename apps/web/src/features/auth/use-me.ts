import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { components } from '@/api/schema'

export type Me = components['schemas']['Me']

export const ME_QUERY_KEY = ['auth', 'me'] as const

/** The signed-in user, or `null` when there is no valid session (401). */
export function useMe() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async (): Promise<Me | null> => {
      const { data, response } = await api.GET('/api/v1/auth/me')
      if (response.status === 401) return null
      if (!data) throw new Error(`GET /auth/me failed: ${response.status}`)
      return data
    },
    retry: false,
    staleTime: 60_000,
  })
}

export function useLogout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { response } = await api.POST('/api/v1/auth/logout')
      if (!response.ok) throw new Error(`POST /auth/logout failed: ${response.status}`)
    },
    onSuccess: () => {
      queryClient.setQueryData(ME_QUERY_KEY, null)
    },
  })
}
