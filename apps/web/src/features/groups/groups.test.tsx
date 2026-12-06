import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import { routes } from '@/routes'

const EMPLOYER = { role: 'employer', id: 1, email: 'boss@example.com', name: 'Boss', language: 'en' }

const terms = (group: { id: number; name: string; color: string } | null) => ({
  rate: group ? '120.00' : '100.00',
  ot_rate: group ? '150.00' : '100.00',
  work_hours: '8.00',
  source: group ? 'group' : 'own',
  group,
})

const person = (id: number, name: string, group: { id: number; name: string; color: string } | null) => ({
  id,
  employee_id: id * 10,
  name,
  phone: `+9198765432${id}`,
  email: null,
  aadhaar_masked: null,
  language: 'en',
  status: 'active',
  joined_at: '2026-01-15',
  group_id: group?.id ?? null,
  rate: group ? null : '100.00',
  ot_rate: null,
  work_hours: group ? null : '8.00',
  effective_terms: terms(group),
  balance: '0.00',
  today_status: 'absent',
  can_edit_identity: true,
})

const MASONS_REF = { id: 5, name: 'Masons', color: '#0ea5e9' }
const MASONS = {
  ...MASONS_REF,
  rate: '120.00',
  ot_rate: '150.00',
  work_hours: '8.00',
  created_on: '2026-12-01',
  member_count: 1,
  member_preview: [{ employment_id: 11, name: 'Anita Das' }],
  due_total: '0.00',
}
const RAVI = person(10, 'Ravi Kumar', null)
const ANITA = person(11, 'Anita Das', MASONS_REF)

function mockApi(handler: (request: Request, url: URL) => Response | undefined) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const body =
        request.method === 'GET' ? undefined : await request.clone().json().catch(() => undefined)
      calls.push({ method: request.method, path: url.pathname, body })
      if (url.pathname === '/api/v1/auth/me') return Response.json(EMPLOYER)
      const answer = handler(request, url)
      if (answer) return answer
      if (url.pathname === '/api/v1/groups') return Response.json([MASONS])
      if (url.pathname === '/api/v1/employees') {
        const all = [RAVI, ANITA]
        const items =
          url.searchParams.get('group_id') === 'none' ? all.filter((p) => p.group_id === null) : all
        return Response.json({ items, total: items.length, page: 1, page_size: 100 })
      }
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

const DETAIL = {
  ...MASONS,
  kpis: {
    member_count: 1,
    paid_all_time: '0.00',
    paid_this_month: '0.00',
    pending_total: '0.00',
    overpaid_total: '0.00',
  },
  members: [{ employment_id: 11, name: 'Anita Das', balance: '0.00' }],
}

describe('groups', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lists groups and says who is not in one', async () => {
    mockApi(() => undefined)
    renderAt('/employer/groups')
    expect(await screen.findByText('Masons')).toBeInTheDocument()
    expect(await screen.findByText(/1 employee isn't in any group/)).toBeInTheDocument()
  })

  it('creates a group; people already in one cannot be picked', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/groups' && request.method === 'POST') {
        return Response.json({ ...MASONS, id: 6, name: 'Night shift' }, { status: 201 })
      }
    })
    const router = renderAt('/employer/groups')

    await userEvent.click((await screen.findAllByRole('button', { name: /Create group/ }))[0])
    const dialog = await screen.findByRole('dialog', { name: 'Create group' })
    await userEvent.type(within(dialog).getByLabelText('Group name'), 'Night shift')
    await userEvent.type(within(dialog).getByLabelText('Rate / hr'), '130')

    const anita = await within(dialog).findByRole('checkbox', { name: /Anita Das/ })
    expect(anita).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Ravi Kumar/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create group' }))

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/employer/groups/6'))
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Night shift',
      color: expect.stringMatching(/^#[0-9a-f]{6}$/),
      rate: '130',
      ot_rate: null,
      work_hours: '8',
      employment_ids: [10],
    })
  })

  it('removes a member from a group', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/groups/5') return Response.json(DETAIL)
      if (url.pathname === '/api/v1/groups/5/events') return Response.json([])
      if (url.pathname === '/api/v1/groups/5/members/11' && request.method === 'DELETE') {
        return new Response(null, { status: 204 })
      }
    })
    renderAt('/employer/groups/5')

    expect(await screen.findByRole('heading', { name: /Masons/ })).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: /Remove/ })[0])
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: /Remove/ }))
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/members/11'))).toBe(true),
    )
  })

  it('says so when the group is not mine', async () => {
    mockApi(() => undefined)
    renderAt('/employer/groups/999')
    expect(await screen.findByRole('heading', { name: 'Group not found' })).toBeInTheDocument()
  })
})
