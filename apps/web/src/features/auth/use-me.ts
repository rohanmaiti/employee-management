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

/**
 * Whether this employer has group features. An admin turns them off per employer
 * (`app.cli employer groups <email> off`); then every group tab, filter and action is hidden.
 */
export function useGroupsEnabled() {
  return useMe().data?.enable_group_features !== false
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

export type ProfileUpdate = components['schemas']['ProfileUpdate']

/** PATCH /auth/me. Resolves to the updated user, or `{ invalid: true }` on a 422. */
export function useUpdateMe() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: ProfileUpdate): Promise<Me | { invalid: true }> => {
      const { data, response } = await api.PATCH('/api/v1/auth/me', { body })
      if (response.status === 422) return { invalid: true }
      if (!data) throw new Error(`PATCH /auth/me failed: ${response.status}`)
      return data
    },
    onSuccess: (result) => {
      if (!('invalid' in result)) queryClient.setQueryData(ME_QUERY_KEY, result)
    },
  })
}
