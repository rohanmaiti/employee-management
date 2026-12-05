import type { RouteObject } from 'react-router'

import { Layout } from '@/components/layout'
import { LoginPage } from '@/features/auth/login-page'
import { RequireEmployer } from '@/features/auth/require-employer'
import { EmployerShell } from '@/features/employer/employer-shell'
import { PlaceholderPage } from '@/features/employer/placeholder-page'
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
          { index: true, element: <PlaceholderPage section="dashboard" /> },
          { path: 'employees', element: <PlaceholderPage section="employees" /> },
          { path: 'groups', element: <PlaceholderPage section="groups" /> },
          { path: 'attendance', element: <PlaceholderPage section="attendance" /> },
          { path: 'payments', element: <PlaceholderPage section="payments" /> },
        ],
      },
    ],
  },
]
