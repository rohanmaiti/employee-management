import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { components } from '@/api/schema'

export type PaymentSummary = components['schemas']['PaymentSummary']
export type SummaryRange = NonNullable<
  NonNullable<
    import('@/api/schema').paths['/api/v1/payments/summary']['get']['parameters']['query']
  >['range']
>
export type FeedItem = components['schemas']['PaymentFeed']['items'][number]
export type PaymentOut = components['schemas']['PaymentOut']
export type PaymentDetail = components['schemas']['PaymentDetail']
export type BatchDetail = components['schemas']['BatchDetail']
export type PaymentCreate = components['schemas']['PaymentCreate']
export type BatchCreate = components['schemas']['BatchCreate']
export type PaymentSaved = components['schemas']['PaymentSaved']
export type BatchSaved = components['schemas']['BatchSaved']
export type Notification = components['schemas']['NotificationOut']

export type FeedType = 'all' | 'individual' | 'group'

/** The feed's filters; empty strings mean "no limit". */
export interface FeedFilters {
  from: string
  to: string
  min: string
  max: string
  employmentIds: number[]
}

export interface RangeFilters {
  from: string
  to: string
  min: string
  max: string
}

export const paymentKeys = {
  all: ['payments'] as const,
  summary: (range: SummaryRange) => ['payments', 'summary', range] as const,
  feed: (type: FeedType, search: string, f: FeedFilters) =>
    ['payments', 'feed', type, search, f] as const,
  employee: (id: number, f: RangeFilters, page: number) =>
    ['payments', 'employee', id, f, page] as const,
  payouts: (groupId: number) => ['payments', 'payouts', groupId] as const,
  detail: (id: number) => ['payments', 'detail', id] as const,
  batch: (id: number) => ['payments', 'batch', id] as const,
}

function failed(what: string, response: Response) {
  return new Error(`${what} failed: ${response.status}`)
}

const orNone = (v: string) => (v.trim() === '' ? undefined : v.trim())

export function usePaymentSummary(range: SummaryRange) {
  return useQuery({
    queryKey: paymentKeys.summary(range),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/payments/summary', {
        params: { query: { range } },
      })
      if (!data) throw failed('GET /payments/summary', response)
      return data
    },
    placeholderData: keepPreviousData,
  })
}

export function usePaymentFeed(type: FeedType, search: string, f: FeedFilters) {
  return useQuery({
    queryKey: paymentKeys.feed(type, search, f),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/payments/feed', {
        params: {
          query: {
            type,
            search: orNone(search),
            from: orNone(f.from),
            to: orNone(f.to),
            min: orNone(f.min),
            max: orNone(f.max),
            employment_ids: f.employmentIds.length ? f.employmentIds.join(',') : undefined,
          },
        },
      })
      if (!data) throw failed('GET /payments/feed', response)
      return data
    },
    placeholderData: keepPreviousData,
  })
}

export const EMPLOYEE_PAGE_SIZE = 5

export function useEmployeePayments(id: number, f: RangeFilters, page: number) {
  return useQuery({
    queryKey: paymentKeys.employee(id, f, page),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/employees/{employment_id}/payments', {
        params: {
          path: { employment_id: id },
          query: {
            from: orNone(f.from),
            to: orNone(f.to),
            min: orNone(f.min),
            max: orNone(f.max),
            page,
            page_size: EMPLOYEE_PAGE_SIZE,
          },
        },
      })
      if (!data) throw failed('GET /employees/{id}/payments', response)
      return data
    },
    placeholderData: keepPreviousData,
  })
}

export function useGroupPayouts(groupId: number) {
  return useQuery({
    queryKey: paymentKeys.payouts(groupId),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/groups/{group_id}/payouts', {
        params: { path: { group_id: groupId } },
      })
      if (!data) throw failed('GET /groups/{id}/payouts', response)
      return data
    },
  })
}

/** While a receipt is still being sent, look again shortly. */
const POLL_MS = 1500
const hasPending = (list: Notification[] | undefined) => !!list?.some((n) => n.status === 'pending')

export function usePaymentDetail(id: number) {
  return useQuery({
    queryKey: paymentKeys.detail(id),
    refetchInterval: (q) => (hasPending(q.state.data?.notifications) ? POLL_MS : false),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/payments/{payment_id}', {
        params: { path: { payment_id: id } },
      })
      if (!data) throw failed('GET /payments/{id}', response)
      return data
    },
  })
}

export function useBatchDetail(id: number) {
  return useQuery({
    queryKey: paymentKeys.batch(id),
    refetchInterval: (q) =>
      q.state.data?.items.some((m) => hasPending(m.notifications)) ? POLL_MS : false,
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/payment-batches/{batch_id}', {
        params: { path: { batch_id: id } },
      })
      if (!data) throw failed('GET /payment-batches/{id}', response)
      return data
    },
  })
}

/** A payment changes balances everywhere: employees, groups, attendance views, search. */
function invalidateAll(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of ['payments', 'employees', 'groups', 'attendance', 'search', 'dashboard']) {
    void queryClient.invalidateQueries({ queryKey: [key] })
  }
}

/**
 * Pay one employee. The key is made once per payment form, so a retry or double tap
 * of "Confirm" pays only once.
 */
export function usePay() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ body, key }: { body: PaymentCreate; key: string }) => {
      const { data, response } = await api.POST('/api/v1/payments', {
        body,
        params: { header: { 'Idempotency-Key': key } },
      })
      if (!data) throw failed('POST /payments', response)
      return data
    },
    onSuccess: () => invalidateAll(queryClient),
  })
}

/** A group payout: all members' payments are saved together or not at all. */
export function usePayBatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ body, key }: { body: BatchCreate; key: string }) => {
      const { data, response } = await api.POST('/api/v1/payment-batches', {
        body,
        params: { header: { 'Idempotency-Key': key } },
      })
      if (!data) throw failed('POST /payment-batches', response)
      return data
    },
    onSuccess: () => invalidateAll(queryClient),
  })
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

/** Send the receipt again on every channel that failed or was skipped. */
export function useResendReceipt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (paymentId: number) => {
      const { data, response } = await api.POST('/api/v1/payments/{payment_id}/notify', {
        params: { path: { payment_id: paymentId } },
      })
      if (!data) throw failed('POST /payments/{id}/notify', response)
      return data
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: paymentKeys.all }),
  })
}
