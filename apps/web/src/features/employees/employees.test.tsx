import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EmploymentDetail } from '@/features/employees/api'
import i18n from '@/i18n'
import { todayIso } from '@/lib/format'
import { routes } from '@/routes'

const EMPLOYER = { role: 'employer', id: 1, email: 'boss@example.com', name: 'Boss', language: 'en' }

const RAVI: EmploymentDetail = {
  id: 10,
  employee_id: 100,
  name: 'Ravi Kumar',
  phone: '+919876543210',
  email: null,
  aadhaar_masked: 'XXXX XXXX 9012',
  aadhaar_number: '123456789012',
  language: 'en',
  status: 'active',
  joined_at: '2026-01-15',
  has_whatsapp: true,
  group_id: null,
  rate: '100.00',
  ot_rate: null,
  work_hours: '8.00',
  effective_terms: { rate: '100.00', ot_rate: '100.00', work_hours: '8.00', source: 'own', group: null },
  balance: '0.00',
  today_status: 'absent',
  can_edit_identity: true,
  earned_total: '0.00',
  paid_total: '0.00',
  payments_count: 0,
  last_payment_date: null,
}

const MASONS = {
  id: 5,
  name: 'Masons',
  color: '#0ea5e9',
  rate: '120.00',
  ot_rate: '150.00',
  work_hours: '8.00',
  created_on: '2026-12-01',
  member_count: 0,
  member_preview: [],
  due_total: '0.00',
}

type Handler = (request: Request, url: URL) => Response | Promise<Response> | undefined

/** Fake API. `handler` answers the routes under test; returns the requests it saw. */
function mockApi(handler: Handler) {
  const calls: { method: string; path: string; query: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const body =
        request.method === 'GET' ? undefined : await request.clone().json().catch(() => undefined)
      calls.push({ method: request.method, path: url.pathname, query: url.search, body })
      if (url.pathname === '/api/v1/auth/me') return Response.json(EMPLOYER)
      const answer = await handler(request, url)
      if (answer) return answer
      if (url.pathname === '/api/v1/groups') return Response.json([MASONS])
      if (url.pathname === '/api/v1/employees' && request.method === 'GET') return page([])
      return new Response(null, { status: 404 })
    }),
  )
  return calls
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

const page = (items: EmploymentDetail[]) =>
  Response.json({ items, total: items.length, page: 1, page_size: 100 })

const listQueries = (calls: ReturnType<typeof mockApi>) =>
  calls.filter((c) => c.path === '/api/v1/employees' && c.method === 'GET').map((c) => c.query)

describe('employees', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lists active employees, searches and filters', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/employees' && request.method === 'GET') return page([RAVI])
    })
    renderAt('/employer/employees')

    const row = (await screen.findAllByText('Ravi Kumar'))[0].closest('tr')!
    expect(within(row).getByText('+91 98765 43210')).toBeInTheDocument()
    expect(listQueries(calls).some((q) => q.includes('status=active'))).toBe(true)

    await userEvent.type(screen.getByRole('textbox', { name: /Search/ }), 'ravi')
    await vi.waitFor(() => expect(listQueries(calls).some((q) => q.includes('search=ravi'))).toBe(true))

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /group/i }), 'none')
    await vi.waitFor(() => expect(listQueries(calls).some((q) => q.includes('group_id=none'))).toBe(true))

    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    await vi.waitFor(() => {
      const last = listQueries(calls).at(-1)!
      expect(last).not.toContain('status=')
    })
  })

  it('shows an empty state', async () => {
    mockApi(() => undefined)
    renderAt('/employer/employees')
    expect(await screen.findByText('No employees match')).toBeInTheDocument()
  })

  it('adds a new person with their own terms', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/employees/lookup') return Response.json({ match: null })
      if (url.pathname === '/api/v1/employees' && request.method === 'POST') {
        return Response.json(RAVI, { status: 201 })
      }
      if (url.pathname === '/api/v1/employees/10') return Response.json(RAVI)
    })
    const router = renderAt('/employer/employees')

    await userEvent.click(await screen.findByRole('button', { name: 'Add employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add employee' })
    await userEvent.type(within(dialog).getByLabelText('Phone number'), '98765 43210')
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Ravi Kumar')
    await userEvent.type(within(dialog).getByLabelText(/Aadhaar/), '1234a56789012')
    await userEvent.type(within(dialog).getByLabelText(/Rate \/ hr/), '100')
    // The OT rate follows the rate until it is edited.
    expect(within(dialog).getByLabelText(/Overtime rate/)).toHaveValue('100')
    // "On WhatsApp?" starts off.
    const wa = within(dialog).getByRole('switch', { name: /on WhatsApp/ })
    expect(wa).not.toBeChecked()
    await userEvent.click(wa)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add employee' }))

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/employer/employees/10'))
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Ravi Kumar',
      phone: '+919876543210',
      email: null,
      aadhaar_number: '123456789012',
      language: 'en',
      group_id: null,
      rate: '100',
      ot_rate: null,
      work_hours: '8',
      joined_at: todayIso(),
      has_whatsapp: true,
    })
  })

  it('locks the terms to the group that is picked', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/employees/lookup') return Response.json({ match: null })
      if (url.pathname === '/api/v1/employees' && request.method === 'POST') {
        return Response.json(RAVI, { status: 201 })
      }
    })
    renderAt('/employer/employees')

    await userEvent.click(await screen.findByRole('button', { name: 'Add employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add employee' })
    await userEvent.type(within(dialog).getByLabelText('Phone number'), '9876543210')
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Ravi Kumar')
    await vi.waitFor(() =>
      expect(within(dialog).getByRole('option', { name: 'Masons' })).toBeInTheDocument(),
    )
    await userEvent.selectOptions(within(dialog).getByLabelText('Group'), '5')

    const rate = within(dialog).getByLabelText(/Rate \/ hr/)
    expect(rate).toBeDisabled()
    expect(rate).toHaveValue('120')
    expect(within(dialog).getByLabelText(/Overtime rate/)).toHaveValue('150')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Add employee' }))
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    const body = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>
    expect(body.group_id).toBe(5)
    expect(body).not.toHaveProperty('rate')
  })

  it('needs terms when there is no group', async () => {
    const calls = mockApi((_request, url) => {
      if (url.pathname === '/api/v1/employees/lookup') return Response.json({ match: null })
    })
    renderAt('/employer/employees')

    await userEvent.click(await screen.findByRole('button', { name: 'Add employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add employee' })
    await userEvent.type(within(dialog).getByLabelText('Phone number'), '9876543210')
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Ravi Kumar')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add employee' }))

    // The message names the first problem, in a red error toast.
    const toast = await screen.findByRole('alert')
    expect(toast).toHaveTextContent('Please add the hourly rate to continue')
    expect(toast).toHaveClass('error')
    expect(within(dialog).getByLabelText(/Rate \/ hr/)).toHaveClass('err')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('links a person who is already in the system', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/employees/lookup') {
        return Response.json({
          match: {
            employee_id: 100,
            name: 'Ravi Kumar',
            masked_phone: '+91******3210',
            masked_email: null,
            aadhaar_masked: 'XXXX XXXX 9012',
            employment_id: null,
          },
        })
      }
      if (url.pathname === '/api/v1/employees' && request.method === 'POST') {
        return Response.json({ ...RAVI, id: 11, can_edit_identity: false }, { status: 201 })
      }
    })
    const router = renderAt('/employer/employees')

    await userEvent.click(await screen.findByRole('button', { name: 'Add employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add employee' })
    await userEvent.type(within(dialog).getByLabelText('Phone number'), '9876543210')

    expect(await within(dialog).findByText('Existing person found')).toBeInTheDocument()
    expect(dialog).toHaveTextContent('+91******3210')
    // Nothing personal to re-enter.
    expect(within(dialog).queryByLabelText('Full name')).not.toBeInTheDocument()

    await userEvent.type(within(dialog).getByLabelText(/Rate \/ hr/), '90')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Link employee' }))
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/employer/employees/11'))
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      employee_id: 100,
      phone: '+919876543210',
      rate: '90',
    })
  })

  it('tells me when the person is already mine', async () => {
    mockApi((_request, url) => {
      if (url.pathname === '/api/v1/employees/lookup') {
        return Response.json({
          match: {
            employee_id: 100,
            name: 'Ravi Kumar',
            masked_phone: '+91******3210',
            masked_email: null,
            aadhaar_masked: null,
            employment_id: 10,
          },
        })
      }
      if (url.pathname === '/api/v1/employees/10') return Response.json(RAVI)
    })
    const router = renderAt('/employer/employees')

    await userEvent.click(await screen.findByRole('button', { name: 'Add employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add employee' })
    await userEvent.type(within(dialog).getByLabelText('Phone number'), '9876543210')
    expect(await within(dialog).findByText('Ravi Kumar is already your employee')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add employee' })).toBeDisabled()

    await userEvent.click(within(dialog).getByRole('link', { name: 'Open their profile' }))
    expect(router.state.location.pathname).toBe('/employer/employees/10')
  })

  it('shows a profile with the Aadhaar masked, and deactivates', async () => {
    let current = RAVI
    const calls = mockApi((_request, url) => {
      if (url.pathname === '/api/v1/employees/10') return Response.json(current)
      if (url.pathname === '/api/v1/employees/10/deactivate') {
        current = { ...RAVI, status: 'inactive' }
        return Response.json(current)
      }
    })
    renderAt('/employer/employees/10')

    expect(await screen.findByRole('heading', { name: /Ravi Kumar/ })).toBeInTheDocument()
    expect(screen.getByText(/XXXX XXXX 9012/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText(/1234 5678 9012/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByRole('button', { name: 'Reactivate' })).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/deactivate'))).toBe(true)
  })

  it('only lets a linking employer edit their own employment fields', async () => {
    const shared = { ...RAVI, can_edit_identity: false, aadhaar_number: null }
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/employees/10' && request.method === 'GET') {
        return Response.json(shared)
      }
      if (url.pathname === '/api/v1/employees/10' && request.method === 'PATCH') {
        return Response.json({ ...shared, rate: '110.00' })
      }
    })
    renderAt('/employer/employees/10')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Full name')).toBeDisabled()
    expect(within(dialog).getByLabelText('Phone number')).toBeDisabled()

    const rate = within(dialog).getByLabelText(/Rate \/ hr/)
    await userEvent.clear(rate)
    await userEvent.type(rate, '110')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      rate: '110',
      ot_rate: null,
      work_hours: '8',
    })
  })

  it('shows the month calendar with today selected', async () => {
    const today = todayIso()
    mockApi((_request, url) => {
      if (url.pathname === '/api/v1/employees/10') return Response.json(RAVI)
      if (url.pathname === '/api/v1/employees/10/calendar') {
        return Response.json({
          month: today.slice(0, 7),
          days: [
            {
              date: today,
              status: 'present',
              regular_hours: '8.00',
              overtime_hours: '2.00',
              earned: '1100.00',
              paid: '0.00',
            },
          ],
          summary: { present: 1, absent: 0, ot_hours: '2.00', earned: '1100.00', paid: '0.00' },
        })
      }
    })
    renderAt('/employer/employees/10')

    expect(await screen.findByText('8h + 2h OT')).toBeInTheDocument()
    expect(screen.getByText('+2h OT')).toBeInTheDocument()
    expect(screen.getAllByText('₹1,100').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
  })

  it('says so when the employee is not mine', async () => {
    mockApi(() => undefined)
    renderAt('/employer/employees/999')
    expect(await screen.findByRole('heading', { name: 'Employee not found' })).toBeInTheDocument()
  })
})
