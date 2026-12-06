import type { RouteObject } from 'react-router'

import { Layout } from '@/components/layout'
import { AttendancePage } from '@/features/attendance/attendance-page'
import { DashboardPage } from '@/features/dashboard/dashboard-page'
import { LoginPage } from '@/features/auth/login-page'
import { RequireEmployer } from '@/features/auth/require-employer'
import { EmployeeProfilePage } from '@/features/employees/employee-profile-page'
import { EmployeesPage } from '@/features/employees/employees-page'
import { EmployerShell } from '@/features/employer/employer-shell'
import { PaymentsPage } from '@/features/payments/payments-page'
import { GroupPage } from '@/features/groups/group-page'
import { GroupsPage } from '@/features/groups/groups-page'
import { HomePage } from '@/pages/home'

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'login', element: <LoginPage /> },
    ],
  },
  {
    path: 'employer',
    element: <RequireEmployer />,
    children: [
      {
        element: <EmployerShell />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'employees', element: <EmployeesPage /> },
          { path: 'employees/:employmentId', element: <EmployeeProfilePage /> },
          { path: 'groups', element: <GroupsPage /> },
          { path: 'groups/:groupId', element: <GroupPage /> },
          { path: 'attendance', element: <AttendancePage /> },
          { path: 'payments', element: <PaymentsPage /> },
        ],
      },
    ],
  },
]
