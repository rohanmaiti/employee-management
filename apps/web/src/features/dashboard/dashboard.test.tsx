import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Dashboard } from '@/features/dashboard/api'
import i18n from '@/i18n'
import { todayIso } from '@/lib/format'
import { routes } from '@/routes'

const EMPLOYER = { role: 'employer', id: 1, email: 'boss@example.com', name: 'Sarkar Construction', language: 'en' }
const TODAY = todayIso()

const DASHBOARD: Dashboard = {
  paid_all_time: '125000.00',
  paid_this_month: '18000.00',
  due_total: '4200.00',
  due_count: 2,
  active_count: 12,
  inactive_count: 1,
  group_count: 3,
  today: { present: 9, active: 12 },
  months: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month) => ({
    month,
    earned: '20000.00',
    paid: '18000.00',
  })),
  recent_payments: [
    { id: 3, date: TODAY, amount: '1500.00', employment: { id: 11, name: 'Anita Das' }, group_name: 'Masons' },
    { id: 2, date: '2026-11-20', amount: '800.00', employment: { id: 10, name: 'Ravi Kumar' }, group_name: null },
  ],
  highest_dues: [{ employment_id: 10, name: 'Ravi Kumar', group_name: null, balance: '3000.00' }],
}

function mockApi(dashboard: Dashboard) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/v1/auth/me') return Response.json(EMPLOYER)
      if (pathname === '/api/v1/dashboard') return Response.json(dashboard)
      if (pathname === '/api/v1/employees/10') {
        return Response.json({
          id: 10,
          employee_id: 100,
          name: 'Ravi Kumar',
          phone: '+919876543210',
          email: null,
          aadhaar_masked: null,
          aadhaar_number: null,
          language: 'en',
          status: 'active',
          joined_at: '2026-01-15',
          group_id: null,
          rate: '100.00',
          ot_rate: null,
          work_hours: '8.00',
          effective_terms: { rate: '100.00', ot_rate: '100.00', work_hours: '8.00', source: 'own', group: null },
          balance: '3000.00',
          today_status: 'present',
          can_edit_identity: true,
          earned_total: '3000.00',
          paid_total: '0.00',
          payments_count: 0,
          last_payment_date: null,
        })
      }
      if (pathname === '/api/v1/groups') return Response.json([])
      if (pathname === '/api/v1/employees') return Response.json({ items: [], total: 0, page: 1, page_size: 100 })
      return new Response(null, { status: 404 })
    }),
  )
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

describe('dashboard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('summarises money, attendance, recent payments and dues', async () => {
    mockApi(DASHBOARD)
    const router = renderAt('/employer')

    expect(await screen.findByText("Here's how Sarkar Construction is doing today.")).toBeInTheDocument()
    expect(screen.getByText('₹1,25,000')).toBeInTheDocument()
    expect(screen.getByText('₹18,000 this month')).toBeInTheDocument()
    expect(screen.getByText('2 employees to pay')).toBeInTheDocument()
    expect(screen.getByText('3 groups · 1 inactive')).toBeInTheDocument()
    expect(screen.getByText('3 absent')).toBeInTheDocument()
    // The sidebar card reads the same figures.
    expect(screen.getByText('9 of 12 present today')).toBeInTheDocument()
    expect(screen.getByText('Today · Group · Masons')).toBeInTheDocument()
    expect(screen.queryByText('Everyone is settled 🎉')).not.toBeInTheDocument()

    // Pay opens Pay now with the employee already picked.
    await userEvent.click(screen.getByRole('button', { name: 'Pay Ravi Kumar' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByLabelText('Amount')).toHaveValue('3000')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await userEvent.click(screen.getByRole('link', { name: "Today's attendance" }))
    expect(router.state.location.pathname).toBe('/employer/attendance')
  })

  it('shows the three first steps to a new employer', async () => {
    mockApi({
      ...DASHBOARD,
      paid_all_time: '0.00',
      active_count: 0,
      inactive_count: 0,
      recent_payments: [],
      highest_dues: [],
      today: { present: 0, active: 0 },
    })
    renderAt('/employer')
    expect(await screen.findByText('Get started')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Add your employees/ })).toHaveAttribute('href', '/employer/employees')
    expect(screen.getByRole('link', { name: /Mark today's attendance/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Make a payment/ })).toBeInTheDocument()
  })
})
