import { useQuery } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { components } from '@/api/schema'

export type Dashboard = components['schemas']['Dashboard']

export const dashboardKeys = { all: ['dashboard'] as const }

/** Every figure on the landing page; the sidebar's "Today's attendance" reads it too. */
export function useDashboard() {
  return useQuery({
    queryKey: dashboardKeys.all,
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/dashboard')
      if (!data) throw new Error(`GET /dashboard failed: ${response.status}`)
      return data
    },
  })
}
