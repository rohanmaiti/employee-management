import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { components } from '@/api/schema'
import { useGroupsEnabled } from '@/features/auth/use-me'

export type GroupListItem = components['schemas']['GroupListItem']
export type GroupDetail = components['schemas']['GroupDetail']
export type GroupEvent = components['schemas']['GroupEventOut']
export type GroupCreate = components['schemas']['GroupCreate']
export type GroupUpdate = components['schemas']['GroupUpdate']

export const groupKeys = {
  all: ['groups'] as const,
  list: ['groups', 'list'] as const,
  detail: (id: number) => ['groups', 'detail', id] as const,
  events: (id: number) => ['groups', 'events', id] as const,
}

function failed(what: string, response: Response): Error {
  return new Error(`${what} failed: ${response.status}`)
}

/** Anything about groups changed: groups, employees' terms and search all go stale. */
function invalidateAll(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: groupKeys.all })
  void queryClient.invalidateQueries({ queryKey: ['employees'] })
  void queryClient.invalidateQueries({ queryKey: ['search'] })
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
}

/** My groups; never fetched (and so `undefined`) when group features are off. */
export function useGroups() {
  const enabled = useGroupsEnabled()
  return useQuery({
    queryKey: groupKeys.list,
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/groups')
      if (!data) throw failed('GET /groups', response)
      return data
    },
    enabled,
  })
}

/** One of my groups, or `null` for 404 (missing, or another employer's). */
export function useGroup(id: number) {
  const groupsEnabled = useGroupsEnabled()
  return useQuery({
    queryKey: groupKeys.detail(id),
    queryFn: async (): Promise<GroupDetail | null> => {
      const { data, response } = await api.GET('/api/v1/groups/{group_id}', {
        params: { path: { group_id: id } },
      })
      if (response.status === 404) return null
      if (!data) throw failed('GET /groups/{id}', response)
      return data
    },
    enabled: groupsEnabled && Number.isInteger(id),
  })
}

export function useGroupEvents(id: number, enabled: boolean) {
  const groupsEnabled = useGroupsEnabled()
  return useQuery({
    queryKey: groupKeys.events(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/groups/{group_id}/events', {
        params: { path: { group_id: id } },
      })
      if (!data) throw failed('GET /groups/{id}/events', response)
      return data
    },
    enabled: groupsEnabled && enabled,
  })
}

/** 409 means the name is taken or someone picked is already in a group. */
export type GroupSaveResult<T> = { kind: 'saved'; group: T } | { kind: 'conflict' }

export function useCreateGroup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (
      body: GroupCreate,
    ): Promise<GroupSaveResult<components['schemas']['GroupOut']>> => {
      const { data, response } = await api.POST('/api/v1/groups', { body })
      if (data) return { kind: 'saved', group: data }
      if (response.status === 409) return { kind: 'conflict' }
      throw failed('POST /groups', response)
    },
    onSuccess: () => invalidateAll(queryClient),
  })
}

export function useUpdateGroup(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: GroupUpdate) => {
      const { data, response } = await api.PATCH('/api/v1/groups/{group_id}', {
        params: { path: { group_id: id } },
        body,
      })
      if (!data) throw failed('PATCH /groups/{id}', response)
      return data
    },
    onSuccess: () => invalidateAll(queryClient),
  })
}

export function useAddMembers(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (employmentIds: number[]) => {
      const { data, response } = await api.POST('/api/v1/groups/{group_id}/members', {
        params: { path: { group_id: id } },
        body: { employment_ids: employmentIds },
      })
      if (!data) throw failed('POST /groups/{id}/members', response)
      return data
    },
    onSuccess: () => invalidateAll(queryClient),
  })
}

export function useRemoveMember(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (employmentId: number) => {
      const { response } = await api.DELETE(
        '/api/v1/groups/{group_id}/members/{employment_id}',
        { params: { path: { group_id: id, employment_id: employmentId } } },
      )
      if (!response.ok) throw failed('DELETE /groups/{id}/members/{eid}', response)
    },
    onSuccess: () => invalidateAll(queryClient),
  })
}
