import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import { routes } from '@/routes'

const EMPLOYER = {
  role: 'employer',
  id: 1,
  email: 'boss@example.com',
  name: 'The Boss',
  language: 'en',
  enable_group_features: true,
  company_name: '',
  first_name: '',
  last_name: '',
  phone: null,
}

/** Fake API: `me` is the signed-in user, or null for 401. Records each request. */
const EMPTY_DASHBOARD = {
  paid_all_time: '0.00',
  paid_this_month: '0.00',
  due_total: '0.00',
  due_count: 0,
  active_count: 0,
  inactive_count: 0,
  group_count: 0,
  today: { present: 0, active: 0 },
  months: [],
  recent_payments: [],
  highest_dues: [],
}

function mockApi(me: object | null) {
  const calls: string[] = []
  const bodies: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url)
      calls.push(`${request.method} ${pathname}`)
      if (pathname === '/api/v1/auth/me' && request.method === 'PATCH') {
        const body = (await request.json()) as object
        bodies.push(body)
        return Response.json({ ...me, ...body })
      }
      if (pathname === '/api/v1/auth/me') {
        return me ? Response.json(me) : Response.json({ detail: 'Not signed in' }, { status: 401 })
      }
      if (pathname === '/api/v1/auth/logout') return new Response(null, { status: 204 })
      if (pathname === '/api/v1/health') return Response.json({ status: 'ok', db: 'ok' })
      if (pathname === '/api/v1/dashboard') return Response.json(EMPTY_DASHBOARD)
      return new Response(null, { status: 404 })
    }),
  )
  return Object.assign(calls, { bodies })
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

describe('employer auth', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends signed-out visitors from /employer to the login page', async () => {
    mockApi(null)
    const router = renderAt('/employer/employees')
    expect(await screen.findByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
      'href',
      '/api/v1/auth/google/login',
    )
    expect(router.state.location.pathname).toBe('/login')
  })

  it('shows the "not allowed" message for refused accounts', async () => {
    mockApi(null)
    renderAt('/login?error=not_allowed')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This Google account doesn't have access. Contact us to get access.",
    )
  })

  it('ignores unknown error codes', async () => {
    mockApi(null)
    renderAt('/login?error=<script>')
    await screen.findByRole('link', { name: 'Sign in with Google' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the employer shell with every section when signed in', async () => {
    mockApi(EMPLOYER)
    const router = renderAt('/employer')
    const nav = await screen.findByRole('navigation', { name: 'Main menu' })
    for (const name of ['Dashboard', 'Employees', 'Groups', 'Attendance', 'Payments']) {
      expect(nav).toHaveTextContent(name)
    }
    expect(screen.getByText('The Boss')).toBeInTheDocument()
    // The dashboard is the landing page.
    expect(router.state.location.pathname).toBe('/employer')
    expect(await screen.findByRole('heading', { name: 'Get started' })).toBeInTheDocument()
  })

  it('navigates between sections', async () => {
    mockApi(EMPLOYER)
    renderAt('/employer')
    await userEvent.click((await screen.findAllByRole('link', { name: 'Payments' }))[0])
    expect(screen.getByRole('heading', { name: 'Payments' })).toBeInTheDocument()
  })

  it('redirects a signed-in employer away from the login page', async () => {
    mockApi(EMPLOYER)
    const router = renderAt('/login')
    await screen.findByRole('navigation', { name: 'Main menu' })
    expect(router.state.location.pathname).toBe('/employer')
  })

  it('logs out from the account menu and returns to the login page', async () => {
    const calls = mockApi(EMPLOYER)
    const router = renderAt('/employer')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Account menu' }))[0])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }))
    await screen.findByRole('link', { name: 'Sign in with Google' })
    expect(calls).toContain('POST /api/v1/auth/logout')
    expect(router.state.location.pathname).toBe('/login')
  })

  it('translates the shell to Bengali', async () => {
    mockApi(EMPLOYER)
    renderAt('/employer')
    await userEvent.click(await screen.findByRole('button', { name: 'বাং' }))
    expect(screen.getByRole('navigation', { name: 'প্রধান মেনু' })).toHaveTextContent('কর্মী')
    await userEvent.click(screen.getAllByRole('button', { name: 'অ্যাকাউন্ট মেনু' })[0])
    expect(screen.getByRole('menuitem', { name: 'লগ আউট' })).toBeInTheDocument()
  })

  it('opens Help from the account menu with WhatsApp and email links', async () => {
    mockApi(EMPLOYER)
    const router = renderAt('/employer')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Account menu' }))[0])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Help' }))
    expect(router.state.location.pathname).toBe('/employer/help')

    expect(await screen.findByText(/contact Rohan Maiti/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toMatch(
      /^https:\/\/wa\.me\/918172017128\?text=/,
    )
    expect(screen.getByRole('link', { name: /Email/ }).getAttribute('href')).toMatch(
      /^mailto:maitirohan2019@gmail\.com/,
    )
  })

  it('opens the profile from the account menu and saves it', async () => {
    const calls = mockApi(EMPLOYER)
    const router = renderAt('/employer')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Account menu' }))[0])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Profile' }))
    expect(router.state.location.pathname).toBe('/employer/profile')

    // First / last name start from the Google name; the email can't be edited.
    expect(await screen.findByLabelText('First name')).toHaveValue('The')
    expect(screen.getByLabelText(/Last name/)).toHaveValue('Boss')
    expect(screen.getByLabelText('Email')).toBeDisabled()

    // The phone takes digits only, at most 10.
    const phone = screen.getByLabelText(/Phone number/)
    await userEvent.type(phone, '98300-123456')
    expect(phone).toHaveValue('9830012345')
    await userEvent.type(screen.getByLabelText('Company name'), 'Boss Builders')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Profile saved')).toBeInTheDocument()
    expect(calls).toContain('PATCH /api/v1/auth/me')
    expect(calls.bodies.at(-1)).toEqual({
      company_name: 'Boss Builders',
      first_name: 'The',
      last_name: 'Boss',
      phone: '+919830012345',
    })
  })

  it('asks for a first name on the profile with a red error toast', async () => {
    const calls = mockApi(EMPLOYER)
    renderAt('/employer/profile')
    await userEvent.clear(await screen.findByLabelText('First name'))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const toast = await screen.findByRole('alert')
    expect(toast).toHaveTextContent('Please add your first name to continue')
    expect(toast).toHaveClass('error')
    expect(screen.getByLabelText('First name')).toHaveClass('err')
    expect(calls).not.toContain('PATCH /api/v1/auth/me')
  })
})
