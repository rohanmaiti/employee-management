import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { components } from '@/api/schema'
import { employeeKeys } from '@/features/employees/api'

export type AttendanceDay = components['schemas']['AttendanceDay']
export type AttendanceRow = components['schemas']['AttendanceRow']
export type AttendanceSave = components['schemas']['AttendanceSave']
export type CalendarMonth = components['schemas']['CalendarMonth']

export const attendanceKeys = {
  all: ['attendance'] as const,
  day: (date: string) => ['attendance', 'day', date] as const,
  calendar: (id: number, month: string) => ['attendance', 'calendar', id, month] as const,
}

function failed(what: string, response: Response) {
  return new Error(`${what} failed: ${response.status}`)
}

/** The whole roster for a day; the page filters it as you type. */
export function useAttendanceDay(date: string) {
  return useQuery({
    queryKey: attendanceKeys.day(date),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/attendance', {
        params: { query: { date } },
      })
      if (!data) throw failed('GET /attendance', response)
      return data
    },
  })
}

export type SaveDayResult = { kind: 'saved'; day: AttendanceDay } | { kind: 'not-today' }

export function useSaveToday() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: AttendanceSave): Promise<SaveDayResult> => {
      const { data, response } = await api.PUT('/api/v1/attendance/today', { body })
      if (data) return { kind: 'saved', day: data }
      if (response.status === 409) return { kind: 'not-today' }
      throw failed('PUT /attendance/today', response)
    },
    onSuccess: (result) => {
      if (result.kind === 'saved') {
        queryClient.setQueryData(attendanceKeys.day(result.day.date), result.day)
      }
      // Balances, today's status, group dues and calendars all follow attendance.
      void queryClient.invalidateQueries({ queryKey: attendanceKeys.all })
      void queryClient.invalidateQueries({ queryKey: employeeKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['groups'] })
      void queryClient.invalidateQueries({ queryKey: ['search'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useCalendar(employmentId: number, month: string) {
  return useQuery({
    queryKey: attendanceKeys.calendar(employmentId, month),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/employees/{employment_id}/calendar', {
        params: { path: { employment_id: employmentId }, query: { month } },
      })
      if (!data) throw failed('GET /calendar', response)
      return data
    },
  })
}
