import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import { routes } from '@/routes'

const employer = (enable_group_features: boolean) => ({
  role: 'employer',
  id: 1,
  email: 'boss@example.com',
  name: 'Boss',
  language: 'en',
  enable_group_features,
})

const RAVI = {
  id: 10,
  employee_id: 100,
  name: 'Ravi Kumar',
  phone: '+919876543210',
  email: null,
  aadhaar_masked: null,
  language: 'en',
  status: 'active',
  joined_at: '2026-01-15',
  group_id: null,
  rate: '100.00',
  ot_rate: null,
  work_hours: '8.00',
  effective_terms: { rate: '100.00', ot_rate: '100.00', work_hours: '8.00', source: 'own', group: null },
  balance: '0.00',
  today_status: 'absent',
  can_edit_identity: true,
}

const SUMMARY = {
  paid_in_range: '0.00',
  count_in_range: 0,
  due_total: '0.00',
  due_count: 0,
  batch_count: 0,
  paid_via_groups: '0.00',
}

function mockApi(groupsOn: boolean) {
  const paths: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      paths.push(url.pathname)
      if (url.pathname === '/api/v1/auth/me') return Response.json(employer(groupsOn))
      if (url.pathname === '/api/v1/groups') return Response.json([])
      if (url.pathname === '/api/v1/employees') {
        return Response.json({ items: [RAVI], total: 1, page: 1, page_size: 100 })
      }
      if (url.pathname === '/api/v1/payments/summary') return Response.json(SUMMARY)
      if (url.pathname === '/api/v1/payments/feed') {
        return Response.json({ items: [], total: 0, page: 1, page_size: 50, due_total: '0.00' })
      }
      return new Response(null, { status: 404 })
    }),
  )
  return paths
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

describe('group features switch', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the Groups tab when on', async () => {
    mockApi(true)
    renderAt('/employer/employees')
    const nav = await screen.findByRole('complementary', { name: 'Main menu' })
    expect(within(nav).getByRole('link', { name: 'Groups' })).toBeInTheDocument()
  })

  it('hides the Groups tab and never asks for groups when off', async () => {
    const paths = mockApi(false)
    renderAt('/employer/employees')
    const nav = await screen.findByRole('complementary', { name: 'Main menu' })
    await screen.findAllByText('Ravi Kumar')
    expect(within(nav).queryByRole('link', { name: 'Groups' })).toBeNull()
    expect(within(nav).getByRole('link', { name: 'Employees' })).toBeInTheDocument()
    expect(paths.some((p) => p.startsWith('/api/v1/groups'))).toBe(false)
  })

  it('sends a groups link back to the dashboard when off', async () => {
    mockApi(false)
    const router = renderAt('/employer/groups/5')
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/employer'))
  })

  it('has no group filter, column or picker on employees when off', async () => {
    mockApi(false)
    renderAt('/employer/employees')
    await screen.findAllByText('Ravi Kumar')
    expect(screen.queryByRole('combobox', { name: 'Filter by group' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Group' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Add employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add employee' })
    expect(within(dialog).queryByLabelText('Group')).toBeNull()
  })

  it('has no group payout on payments when off', async () => {
    mockApi(false)
    renderAt('/employer/payments')
    await screen.findByRole('heading', { name: 'Payments' })
    expect(screen.queryByRole('button', { name: 'Pay a group' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Individual' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'All' })).toBeNull()
    expect(screen.getByPlaceholderText('Search employee')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Filters/ }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Ravi Kumar')
    expect(within(dialog).queryByText('No group')).toBeNull()

    // Amounts take numbers only (up to 2 decimals).
    const min = within(dialog).getByLabelText('Minimum')
    await userEvent.type(min, '1a2b.345')
    expect(min).toHaveValue('12.34')
  })
})
