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
const TODAY = todayIso()
const MASONS_REF = { id: 5, name: 'Masons', color: '#0ea5e9' }

const RAVI: EmploymentDetail = {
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
  has_whatsapp: true,
  group_id: null,
  rate: '100.00',
  ot_rate: null,
  work_hours: '8.00',
  effective_terms: { rate: '100.00', ot_rate: '100.00', work_hours: '8.00', source: 'own', group: null },
  balance: '800.00',
  today_status: 'present',
  can_edit_identity: true,
  earned_total: '800.00',
  paid_total: '0.00',
  payments_count: 0,
  last_payment_date: null,
}

const SUMMARY = {
  paid_in_range: '5000.00',
  count_in_range: 3,
  due_total: '800.00',
  due_count: 1,
  batch_count: 1,
  paid_via_groups: '3000.00',
}

const FEED = {
  items: [
    {
      kind: 'individual',
      id: 1,
      date: TODAY,
      amount: '2000.00',
      note: 'Advance',
      employment: { id: 10, name: 'Ravi Kumar' },
    },
    {
      kind: 'group',
      batch_id: 7,
      date: '2026-11-30',
      note: 'Weekly',
      group: MASONS_REF,
      people_count: 2,
      amount: '3000.00',
    },
  ],
  count: 2,
  total_amount: '5000.00',
  due_amount: '1200.00',
}

const GROUP = {
  ...MASONS_REF,
  rate: '120.00',
  ot_rate: '150.00',
  work_hours: '8.00',
  created_on: '2026-12-01',
  member_count: 2,
  member_preview: [],
  due_total: '1500.00',
}
const GROUP_DETAIL = {
  ...GROUP,
  kpis: {
    member_count: 2,
    paid_all_time: '0.00',
    paid_this_month: '0.00',
    pending_total: '1500.00',
    overpaid_total: '0.00',
  },
  members: [
    { employment_id: 11, name: 'Anita Das', balance: '1000.00' },
    { employment_id: 12, name: 'Sumit Roy', balance: '500.00' },
  ],
}

type Call = { method: string; path: string; query: string; body?: unknown; key: string | null }

function mockApi(handler: (request: Request, url: URL) => Response | undefined) {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const body =
        request.method === 'GET' ? undefined : await request.clone().json().catch(() => undefined)
      calls.push({
        method: request.method,
        path: url.pathname,
        query: url.search,
        body,
        key: request.headers.get('Idempotency-Key'),
      })
      if (url.pathname === '/api/v1/auth/me') return Response.json(EMPLOYER)
      const answer = handler(request, url)
      if (answer) return answer
      if (url.pathname === '/api/v1/payments/summary') return Response.json(SUMMARY)
      if (url.pathname === '/api/v1/payments/feed') return Response.json(FEED)
      if (url.pathname === '/api/v1/groups') return Response.json([GROUP])
      if (url.pathname === '/api/v1/groups/5') return Response.json(GROUP_DETAIL)
      if (url.pathname === '/api/v1/groups/5/payouts') return Response.json([])
      if (url.pathname === '/api/v1/groups/5/events') return Response.json([])
      if (url.pathname === '/api/v1/employees/10') return Response.json(RAVI)
      if (url.pathname === '/api/v1/employees') {
        return Response.json({ items: [RAVI], total: 1, page: 1, page_size: 100 })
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

describe('payments', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lists individual payments and group payouts with a total', async () => {
    const calls = mockApi(() => undefined)
    renderAt('/employer/payments')

    const table = await screen.findByRole('table')
    expect(within(table).getByText('Ravi Kumar')).toBeInTheDocument()
    expect(within(table).getByText('Masons')).toBeInTheDocument()
    expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0)
    // No period picker: the summary is all time.
    expect(screen.queryByRole('combobox', { name: 'Period' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.path === '/api/v1/payments/summary' && c.query === '?range=all')).toBe(
      true,
    )
    // No totals row under the list any more.
    expect(document.querySelector('.tfoot-total')).toBeNull()

    // The segment asks the server for group payouts only.
    await userEvent.click(screen.getByRole('button', { name: 'Group' }))
    expect(calls.some((c) => c.path === '/api/v1/payments/feed' && c.query.includes('type=group'))).toBe(
      true,
    )
  })

  it('filters by amount and shows a removable chip', async () => {
    const calls = mockApi(() => undefined)
    renderAt('/employer/payments')
    await screen.findByRole('table')

    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }))
    await userEvent.type(screen.getByLabelText('Minimum'), '1000')
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))

    const chip = await screen.findByRole('button', { name: /Remove filter ₹1,000 – any amount/ })
    expect(calls.some((c) => c.path === '/api/v1/payments/feed' && c.query.includes('min=1000'))).toBe(
      true,
    )
    await userEvent.click(chip)
    expect(screen.queryByRole('button', { name: /Remove filter/ })).not.toBeInTheDocument()
  })

  it('pays one employee more than is due, with an idempotency key', async () => {
    const payment = { id: 2, date: TODAY, amount: '1000.00', note: null, method: 'cash', batch: null }
    const WA = 'https://wa.me/919876543210?text=Hello%20Ravi'
    const SMS = 'sms:+919876543210?&body=Hello%20Ravi'
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/payments' && request.method === 'POST') {
        return Response.json(
          {
            payment: { ...payment, notifications: [{ channel: 'email', status: 'pending', error: null }] },
            balance: '-200.00',
            whatsapp_url: WA,
            sms_url: SMS,
          },
          { status: 201 },
        )
      }
      // The send finishes after the response; the success screen follows it.
      if (url.pathname === '/api/v1/payments/2') {
        return Response.json({
          ...payment,
          notifications: [{ channel: 'email', status: 'skipped', error: 'No email on file' }],
          employment: { id: 10, name: 'Ravi Kumar', phone: '+919876543210' },
          whatsapp_url: WA,
          sms_url: SMS,
        })
      }
    })
    renderAt('/employer/payments')
    await screen.findByRole('table')

    await userEvent.click(screen.getByRole('button', { name: 'Pay now' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(await within(dialog).findByRole('option', { name: /Ravi Kumar/ }))
    // The due is prefilled.
    const amount = await within(dialog).findByLabelText('Amount')
    expect(amount).toHaveValue('800')
    await userEvent.clear(amount)
    await userEvent.type(amount, '1000')
    expect(within(dialog).getByText('₹200 overpaid')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Due after payment/)).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: /Review payment/ }))
    expect(within(dialog).getByText("Payments can't be edited or deleted once saved.")).toBeInTheDocument()
    expect(within(dialog).getByText('Total due')).toBeInTheDocument()
    expect(within(dialog).getByText('₹800 due')).toBeInTheDocument()
    expect(within(dialog).getByText('Advance ₹200')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm ₹1,000' }))

    expect(await screen.findByText('₹1,000 paid to Ravi Kumar')).toBeInTheDocument()
    expect(screen.getByText('Due now: ₹200 overpaid')).toBeInTheDocument()
    // The receipt: email status, then sending it on WhatsApp as the footer's main button,
    // with Done beside it as a plain button until a receipt has been opened.
    expect(await screen.findByText('No email on file')).toBeInTheDocument()
    const wa = screen.getByRole('link', { name: 'Send receipt on WhatsApp' })
    expect(wa).toHaveAttribute('href', WA)
    expect(wa).toHaveClass('solid')
    expect(screen.getByRole('button', { name: 'Done' })).not.toHaveClass('primary')
    await userEvent.click(wa)
    expect(screen.getByRole('link', { name: 'Opened in WhatsApp' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Done' })).toHaveClass('primary')
    // ...and an SMS button with the same text, opened in the phone's Messages app.
    const sms = screen.getByRole('link', { name: 'Send receipt by SMS' })
    expect(sms).toHaveAttribute('href', SMS)
    expect(sms).not.toHaveAttribute('target')
    expect(sms).not.toHaveClass('solid')
    await userEvent.click(sms)
    expect(screen.getByRole('link', { name: 'Opened in Messages' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const post = calls.find((c) => c.path === '/api/v1/payments' && c.method === 'POST')!
    expect(post.body).toEqual({ employment_id: 10, amount: '1000', note: '', method: 'cash' })
    expect(post.key).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('pays a group with each due prefilled; unticked people are left out', async () => {
    const BATCH = {
      id: 8,
      date: TODAY,
      note: null,
      method: 'cash',
      group: MASONS_REF,
      items: [
        {
          payment_id: 3,
          employment_id: 11,
          name: 'Anita Das',
          amount: '1000.00',
          notifications: [{ channel: 'email', status: 'sent', error: null }],
        },
      ],
      total: '1000.00',
    }
    const calls = mockApi((request, url) => {
      if (url.pathname === '/api/v1/payment-batches/8') return Response.json(BATCH)
      if (url.pathname === '/api/v1/payment-batches' && request.method === 'POST') {
        return Response.json(
          {
            batch: BATCH,
            total: '1000.00',
            balances: [
              {
                employment_id: 11,
                balance: '0.00',
                whatsapp_url: 'https://wa.me/919000000011?text=x',
                sms_url: 'sms:+919000000011?&body=x',
              },
            ],
          },
          { status: 201 },
        )
      }
    })
    renderAt('/employer/groups/5')

    await userEvent.click(await screen.findByRole('button', { name: 'Pay group' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByLabelText('Amount for Anita Das')).toHaveValue('1000')
    expect(within(dialog).getByText('2 of 2')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Sumit Roy' }))
    expect(within(dialog).getByText('1 of 2')).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: /Review payment/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm ₹1,000' }))

    expect(await screen.findByText('₹1,000 paid to Masons')).toBeInTheDocument()
    // One WhatsApp button per person, marked once tapped.
    const wa = screen.getByRole('link', { name: 'Send receipt to Anita Das on WhatsApp' })
    expect(wa).toHaveAttribute('href', 'https://wa.me/919000000011?text=x')
    expect(wa).toHaveTextContent('WhatsApp')
    await userEvent.click(wa)
    expect(wa).toHaveTextContent('Sent')
    const sms = screen.getByRole('link', { name: 'Send receipt to Anita Das by SMS' })
    expect(sms).toHaveAttribute('href', 'sms:+919000000011?&body=x')
    expect(sms).toHaveTextContent('SMS')
    expect(screen.getByLabelText('Receipt emailed')).toBeInTheDocument()
    const post = calls.find((c) => c.path === '/api/v1/payment-batches')!
    expect(post.body).toEqual({
      group_id: 5,
      note: '',
      method: 'cash',
      items: [{ employment_id: 11, amount: '1000' }],
    })
    expect(post.key).toBeTruthy()
  })

  it('shows the profile payments card with a pager and opens a payment', async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: 20 + i,
      date: '2026-11-0' + (i + 1),
      amount: '100.00',
      note: null,
      method: 'cash',
      batch: i === 0 ? { id: 7, group_id: 5, group_name: 'Masons' } : null,
      notifications: [
        i === 0
          ? { channel: 'email', status: 'failed', error: 'SMTPException: down' }
          : { channel: 'email', status: 'sent', error: null },
      ],
    }))
    const calls = mockApi((_request, url) => {
      if (url.pathname === '/api/v1/employees/10/payments') {
        return Response.json({
          items,
          total: 7,
          total_count_unfiltered: 7,
          total_amount: '700.00',
          page: 1,
          page_size: 5,
        })
      }
      if (url.pathname === '/api/v1/employees/10/calendar') {
        return Response.json({
          month: TODAY.slice(0, 7),
          days: [],
          summary: { present: 0, absent: 0, ot_hours: '0', earned: '0', paid: '0' },
        })
      }
      if (url.pathname === '/api/v1/payments/20') {
        return Response.json({
          ...items[0],
          employment: { id: 10, name: 'Ravi Kumar', phone: '+919876543210' },
          // Not marked as on WhatsApp: the API sends no WhatsApp link.
          whatsapp_url: null,
          sms_url: 'sms:+919876543210?&body=x',
        })
      }
      if (url.pathname === '/api/v1/payments/21') {
        return Response.json({
          ...items[1],
          employment: { id: 10, name: 'Ravi Kumar', phone: '+919876543210' },
          whatsapp_url: 'https://wa.me/919876543210?text=x',
          sms_url: 'sms:+919876543210?&body=x',
        })
      }
      if (url.pathname === '/api/v1/payments/20/notify') {
        return Response.json([{ channel: 'email', status: 'pending', error: null }])
      }
    })
    renderAt('/employer/employees/10')

    expect(await screen.findByText('1–5 of 7')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    // The header carries the total: "₹… paid in total (7 payments)".
    expect(screen.getByText(/paid in total \(7 payments\)/)).toBeInTheDocument()
    // The failed receipt shows in its row with a Resend of its own.
    expect(screen.getAllByLabelText('Receipt email failed')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Resend' })).toHaveLength(1)
    // Active employees can be paid from their due card.
    expect(screen.getAllByRole('button', { name: 'Pay now' }).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(calls.some((c) => c.path === '/api/v1/employees/10/payments' && c.query.includes('page=2'))).toBe(
      true,
    )

    await userEvent.click(screen.getAllByText('Group · Masons')[0])
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('+91 98765 43210')).toBeInTheDocument()
    // Payments are final: the detail has only Close.
    expect(within(dialog).queryByRole('button', { name: /delete|void|edit/i })).not.toBeInTheDocument()
    // ...and the receipt, which can be sent again when it failed.
    expect(within(dialog).getByText('Receipt email failed')).toBeInTheDocument()
    // SMS only: the number is not marked as on WhatsApp.
    expect(within(dialog).queryByRole('link', { name: 'Send receipt on WhatsApp' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Send receipt by SMS' })).toHaveClass('share-link')
    // On a past payment Close is the main button, not sending again.
    expect(within(dialog).getByText('Close', { selector: 'button' })).toHaveClass('primary')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resend' }))
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/api/v1/payments/20/notify' && c.method === 'POST')).toBe(true),
    )
    await userEvent.click(within(dialog).getByText('Close', { selector: 'button' }))

    // A payment whose receipt already went out says so, and offers only "Send again".
    await userEvent.click(screen.getAllByText('Individual')[0])
    const sent = await screen.findByRole('dialog')
    expect(await within(sent).findByText(/already been sent/)).toBeInTheDocument()
    expect(within(sent).getByRole('link', { name: 'Send again on WhatsApp' })).toHaveClass('share-link')
    expect(within(sent).getByRole('link', { name: 'Send again by SMS' })).toHaveClass('share-link')
    expect(within(sent).getByText('Close', { selector: 'button' })).toHaveClass('primary')
  })
})
