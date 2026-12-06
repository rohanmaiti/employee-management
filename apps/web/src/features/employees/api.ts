import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { components } from '@/api/schema'

export type Employment = components['schemas']['EmploymentOut']
export type EmploymentDetail = components['schemas']['EmploymentDetail']
export type EmploymentPage = components['schemas']['EmploymentPage']
export type EmployeeMatch = components['schemas']['EmployeeMatch']
export type EmployeeConflict = components['schemas']['EmployeeConflict']
export type EmployeeCreate = components['schemas']['EmployeeCreate']
export type EmployeeLink = components['schemas']['EmployeeLink']
export type EmploymentUpdate = components['schemas']['EmploymentUpdate']
export type EmploymentStatus = Employment['status']

export interface EmployeeListParams {
  search?: string
  status?: EmploymentStatus
  /** A group id, or "none" for people in no group. */
  group?: string
  page?: number
  pageSize?: number
}

export const PAGE_SIZE = 100

export const employeeKeys = {
  all: ['employees'] as const,
  list: (params: EmployeeListParams) => ['employees', 'list', params] as const,
  detail: (id: number) => ['employees', 'detail', id] as const,
}

/** A saved employee, a 409 "already in the system", or 422 invalid input. */
export type SaveResult =
  | { kind: 'saved'; employment: Employment }
  | { kind: 'conflict'; conflict: EmployeeConflict }
  | { kind: 'invalid' }

export type UpdateResult =
  | { kind: 'saved'; employment: EmploymentDetail }
  | { kind: 'conflict'; conflict: EmployeeConflict }
  | { kind: 'invalid' }

function failed(what: string, response: Response): Error {
  return new Error(`${what} failed: ${response.status}`)
}

export function useEmployees(params: EmployeeListParams) {
  return useQuery({
    queryKey: employeeKeys.list(params),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/employees', {
        params: {
          query: {
            search: params.search || undefined,
            status: params.status,
            group_id: params.group,
            page: params.page ?? 1,
            page_size: params.pageSize ?? PAGE_SIZE,
          },
        },
      })
      if (!data) throw failed('GET /employees', response)
      return data
    },
    placeholderData: keepPreviousData,
  })
}

/** One of my employees, or `null` when there is no such employee for me (404). */
export function useEmployee(id: number) {
  return useQuery({
    queryKey: employeeKeys.detail(id),
    queryFn: async (): Promise<EmploymentDetail | null> => {
      const { data, response } = await api.GET('/api/v1/employees/{employment_id}', {
        params: { path: { employment_id: id } },
      })
      if (response.status === 404) return null
      if (!data) throw failed('GET /employees/{id}', response)
      return data
    },
    enabled: Number.isInteger(id),
  })
}

/** Is someone with this phone already in the system? `invalid` when the number can't be read. */
export async function lookupEmployee(
  phone: string,
): Promise<{ kind: 'match'; match: EmployeeMatch | null } | { kind: 'invalid' }> {
  const { data, response } = await api.GET('/api/v1/employees/lookup', {
    params: { query: { phone } },
  })
  if (response.status === 422) return { kind: 'invalid' }
  if (!data) throw failed('GET /employees/lookup', response)
  return { kind: 'match', match: data.match ?? null }
}

/** After any change to who is in which group, or to terms, these all go stale. */
function invalidateAll(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: employeeKeys.all })
  void queryClient.invalidateQueries({ queryKey: ['groups'] })
  void queryClient.invalidateQueries({ queryKey: ['search'] })
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
}

export function useAddEmployee() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: EmployeeCreate | EmployeeLink): Promise<SaveResult> => {
      const { data, error, response } = await api.POST('/api/v1/employees', { body })
      if (data) return { kind: 'saved', employment: data }
      if (response.status === 409) return { kind: 'conflict', conflict: error as EmployeeConflict }
      if (response.status === 422) return { kind: 'invalid' }
      throw failed('POST /employees', response)
    },
    onSuccess: (result) => {
      if (result.kind === 'saved') invalidateAll(queryClient)
    },
  })
}

export function useUpdateEmployee(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: EmploymentUpdate): Promise<UpdateResult> => {
      const { data, error, response } = await api.PATCH('/api/v1/employees/{employment_id}', {
        params: { path: { employment_id: id } },
        body,
      })
      if (data) return { kind: 'saved', employment: data }
      if (response.status === 409) return { kind: 'conflict', conflict: error as EmployeeConflict }
      if (response.status === 422) return { kind: 'invalid' }
      throw failed('PATCH /employees/{id}', response)
    },
    onSuccess: (result) => {
      if (result.kind !== 'saved') return
      queryClient.setQueryData(employeeKeys.detail(id), result.employment)
      invalidateAll(queryClient)
    },
  })
}

export function useSetEmployeeStatus(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: 'deactivate' | 'reactivate') => {
      const path =
        action === 'deactivate'
          ? '/api/v1/employees/{employment_id}/deactivate'
          : '/api/v1/employees/{employment_id}/reactivate'
      const { data, response } = await api.POST(path, {
        params: { path: { employment_id: id } },
      })
      if (!data) throw failed(`POST /employees/{id}/${action}`, response)
      return data
    },
    onSuccess: (employment) => {
      queryClient.setQueryData(employeeKeys.detail(id), employment)
      invalidateAll(queryClient)
    },
  })
}
