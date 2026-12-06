import { Navigate, Outlet } from 'react-router'

import { useGroupsEnabled } from '@/features/auth/use-me'

/** Route guard for /employer/groups/*: back to the dashboard when group features are off. */
export function RequireGroups() {
  return useGroupsEnabled() ? <Outlet /> : <Navigate to="/employer" replace />
}
