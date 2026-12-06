import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AttendanceDay, AttendanceRow } from '@/features/attendance/api'
import i18n from '@/i18n'
import { addDays, todayIso } from '@/lib/format'
import { routes } from '@/routes'

const EMPLOYER = { role: 'employer', id: 1, email: 'boss@example.com', name: 'Boss', language: 'en' }
const TODAY = todayIso()
const MASONS = { id: 5, name: 'Masons', color: '#0ea5e9' }

const person = (
  id: number,
  name: string,
  record: AttendanceRow['record'] = null,
): AttendanceRow => ({
  employment_id: id,
  name,
  phone: `+9198765432${id}`,
  effective_terms: {
    rate: '120.00',
    ot_rate: '150.00',
    work_hours: '8.00',
    source: 'group',
    group: MASONS,
  },
  record,
})

const PRESENT = {
  status: 'present' as const,
  regular_hours: '8.00',
  overtime_hours: '2.00',
  rate: '120.00',
  ot_rate: '150.00',
  earned: '1260.00',
}

const ABSENT = {
  status: 'absent' as const,
  regular_hours: '0.00',
  overtime_hours: '0.00',
  rate: '120.00',
  ot_rate: '150.00',
  earned: '0.00',
}

function dayOf(date: string, rows: AttendanceRow[]): AttendanceDay {
  const present = rows.filter((r) => r.record?.status === 'present')
  return {
    date,
    editable: date === TODAY,
    summary: {
      total: rows.length,
      present: present.length,
      absent: rows.length - present.length,
      wages: String(present.reduce((s, r) => s + Number(r.record!.earned), 0)),
      ot_hours: '0',
    },
    rows,
  }
}

function mockApi(handler: (request: Request, url: URL) => Response | undefined) {
  const calls: { method: string; path: string; query: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const body =
        request.method === 'GET' ? undefined : await request.clone().json().catch(() => undefined)
      calls.push({ method: request.method, path: url.pathname, query: url.search, body })
      if (url.pathname === '/api/v1/auth/me') return Response.json(EMPLOYER)
      const answer = handler(request, url)
      if (answer) return answer
      if (url.pathname === '/api/v1/groups') return Response.json([])
      if (url.pathname === '/api/v1/employees') {
        return Response.json({ items: [], total: 0, page: 1, page_size: 100 })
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

describe('attendance', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const toggle = (name: string) => screen.getByRole('group', { name: `${name} present or absent` })

  it('everyone starts absent; the toggle marks present with prefilled hours', async () => {
    let rows = [person(10, 'Ravi Kumar'), person(11, 'Anita Das')]
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/attendance') return Response.json(dayOf(TODAY, rows))
      if (url.pathname === '/api/v1/attendance/today' && request.method === 'PUT') {
        rows = [person(10, 'Ravi Kumar', PRESENT), person(11, 'Anita Das', ABSENT)]
        return Response.json(dayOf(TODAY, rows))
      }
    })
    renderAt('/employer/attendance')

    expect(await screen.findByText('0 present · 2 absent')).toBeInTheDocument()
    expect(within(await toggle('Ravi Kumar')).getByRole('button', { name: 'Absent' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(within(toggle('Ravi Kumar')).getByRole('button', { name: 'Present' }))
    // Regular hours start at the work hours; overtime at 0.
    expect(screen.getByRole('textbox', { name: 'Regular' })).toHaveValue('8')
    await userEvent.click(screen.getByRole('button', { name: 'More overtime' }))
    await userEvent.click(screen.getByRole('button', { name: 'More overtime' }))
    // 8 × 120 + 2 × 150, live.
    expect(screen.getAllByText('₹1,260').length).toBeGreaterThan(0)
    expect(screen.getByText('1 present · 1 absent')).toBeInTheDocument()

    // Save all lives in the Mark multiple bar.
    expect(screen.queryByRole('button', { name: /^Save all/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mark multiple' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save all (2)' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save attendance?' })
    expect(dialog).toHaveTextContent('8h × ₹120 + 2h OT × ₹150')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))

    await vi.waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      date: TODAY,
      present: [{ employment_id: 10, regular_hours: '8', overtime_hours: '2' }],
      absent: [11],
    })
    expect(await screen.findByText('Saved: 1 present, 1 absent')).toBeInTheDocument()
    // Saved rows switch to the read view, each with Edit.
    expect(await screen.findAllByRole('button', { name: /^Edit/ })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Edit Ravi Kumar' })).toBeInTheDocument()
    expect(screen.getByText('P')).toHaveClass('st-ic', 'present')
    expect(screen.getByText('A')).toHaveClass('st-ic', 'absent')
    expect(screen.queryByRole('group', { name: /present or absent/ })).not.toBeInTheDocument()
  })

  it('marks several at once and keeps saved rows at the bottom', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/attendance') {
        return Response.json(
          dayOf(TODAY, [person(9, 'Asha Saved', PRESENT), person(10, 'Ravi Kumar'), person(11, 'Anita Das')]),
        )
      }
      if (request.method === 'PUT') return Response.json(dayOf(TODAY, []))
    })
    renderAt('/employer/attendance')
    await screen.findByText('Asha Saved')
    const names = screen.getAllByText(/^(Asha Saved|Ravi Kumar|Anita Das)$/).map((n) => n.textContent)
    expect(names).toEqual(['Ravi Kumar', 'Anita Das', 'Asha Saved'])

    await userEvent.click(screen.getByRole('button', { name: 'Mark multiple' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await userEvent.click(within(screen.getByText('2 selected').closest('.att-bar')!).getByRole('button', { name: 'Mark selected Present' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    // Row toggles still work while several are ticked.
    await userEvent.click(within(toggle('Anita Das')).getByRole('button', { name: 'Absent' }))
    await userEvent.click(screen.getByRole('button', { name: 'Stop selecting' }))
    expect(screen.queryByRole('checkbox', { name: 'Select all' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Save all/ })).not.toBeInTheDocument()

    // Back in: the choices made are kept.
    await userEvent.click(screen.getByRole('button', { name: 'Mark multiple' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save all (2)' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        date: TODAY,
        present: [{ employment_id: 10, regular_hours: '8', overtime_hours: '0' }],
        absent: [11],
      }),
    )
  })

  it('switching a saved person to absent warns before saving', async () => {
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/attendance') {
        return Response.json(dayOf(TODAY, [person(10, 'Ravi Kumar', PRESENT)]))
      }
      if (request.method === 'PUT') return Response.json(dayOf(TODAY, [person(10, 'Ravi Kumar', ABSENT)]))
    })
    renderAt('/employer/attendance')

    await userEvent.click(await screen.findByRole('button', { name: /^Edit/ }))
    expect(within(toggle('Ravi Kumar')).getByRole('button', { name: 'Present' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(within(toggle('Ravi Kumar')).getByRole('button', { name: 'Absent' }))

    await userEvent.click(screen.getByRole('button', { name: 'Save Ravi Kumar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Mark Ravi Kumar absent?' })
    expect(dialog).toHaveTextContent('Ravi Kumar will be changed to absent.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        date: TODAY,
        present: [],
        absent: [10],
      }),
    )
  })

  it('refuses hours that add up to nothing', async () => {
    const calls = mockApi((_request, url) => {
      if (url.pathname === '/api/v1/attendance') {
        return Response.json(dayOf(TODAY, [person(10, 'Ravi Kumar')]))
      }
    })
    renderAt('/employer/attendance')
    await screen.findByText('Ravi Kumar')
    await userEvent.click(within(toggle('Ravi Kumar')).getByRole('button', { name: 'Present' }))
    const regular = screen.getByRole('textbox', { name: 'Regular' })
    await userEvent.clear(regular)
    await userEvent.type(regular, '0')
    await userEvent.click(screen.getByRole('button', { name: 'Save Ravi Kumar' }))
    expect(await screen.findByText('Check hours for Ravi Kumar')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('saves one person at a time from their own row', async () => {
    let rows = [person(10, 'Ravi Kumar'), person(11, 'Anita Das')]
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/attendance') return Response.json(dayOf(TODAY, rows))
      if (url.pathname === '/api/v1/attendance/today' && request.method === 'PUT') {
        rows = [person(10, 'Ravi Kumar', PRESENT), person(11, 'Anita Das')]
        return Response.json(dayOf(TODAY, rows))
      }
    })
    renderAt('/employer/attendance')
    await screen.findByText('Ravi Kumar')

    // Every open row has its own Save, even before it is touched.
    expect(screen.getByRole('button', { name: 'Save Anita Das' })).toBeInTheDocument()
    await userEvent.click(within(toggle('Ravi Kumar')).getByRole('button', { name: 'Present' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Ravi Kumar' }))

    await vi.waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      date: TODAY,
      present: [{ employment_id: 10, regular_hours: '8', overtime_hours: '0' }],
      absent: [],
    })
    expect(await screen.findByText('Ravi Kumar marked present')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Anita is still to do.
    expect(toggle('Anita Das')).toBeInTheDocument()
  })

  it('filters by name and by present / absent', async () => {
    mockApi((_request, url) => {
      if (url.pathname === '/api/v1/attendance') {
        return Response.json(
          dayOf(TODAY, [person(10, 'Ravi Kumar', PRESENT), person(11, 'Anita Das')]),
        )
      }
    })
    renderAt('/employer/attendance')
    await screen.findByText('Anita Das')

    await userEvent.click(screen.getByRole('button', { name: /^Present\s?1$/ }))
    expect(screen.queryByText('Anita Das')).not.toBeInTheDocument()
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^All\s?2$/ }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Search employee…' }), 'anita')
    expect(screen.queryByText('Ravi Kumar')).not.toBeInTheDocument()
    expect(screen.getByText('Anita Das')).toBeInTheDocument()
  })

  it('shows a past day read only', async () => {
    const yesterday = addDays(TODAY, -1)
    const calls = mockApi((_request, url) => {
      if (url.pathname === '/api/v1/attendance') {
        const date = url.searchParams.get('date')!
        return Response.json(
          date === TODAY
            ? dayOf(TODAY, [person(10, 'Ravi Kumar')])
            : dayOf(date, [person(10, 'Ravi Kumar', PRESENT), person(11, 'Anita Das')]),
        )
      }
    })
    renderAt('/employer/attendance')
    await screen.findByText('0 present · 1 absent')

    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(await screen.findByText(/is locked/)).toBeInTheDocument()
    expect(calls.some((c) => c.query.includes(`date=${yesterday}`))).toBe(true)
    // Anita was never marked: once the day is over she reads as absent.
    const anita = screen.getByText('Anita Das').closest('.att-row') as HTMLElement
    expect(within(anita).getByText('Absent')).toBeInTheDocument()
    expect(screen.queryByText('Nothing recorded')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument()
    expect(screen.getByText('+2h OT')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(await screen.findByText('0 present · 1 absent')).toBeInTheDocument()
  })
})
