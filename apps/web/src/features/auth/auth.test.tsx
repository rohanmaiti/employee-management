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
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url)
      calls.push(`${request.method} ${pathname}`)
      if (pathname === '/api/v1/auth/me') {
        return me ? Response.json(me) : Response.json({ detail: 'Not signed in' }, { status: 401 })
      }
      if (pathname === '/api/v1/auth/logout') return new Response(null, { status: 204 })
      if (pathname === '/api/v1/health') return Response.json({ status: 'ok', db: 'ok' })
      if (pathname === '/api/v1/dashboard') return Response.json(EMPTY_DASHBOARD)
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
    renderAt('/employer')
    const nav = await screen.findByRole('navigation', { name: 'Main menu' })
    for (const name of ['Dashboard', 'Employees', 'Groups', 'Attendance', 'Payments']) {
      expect(nav).toHaveTextContent(name)
    }
    expect(screen.getByText('The Boss')).toBeInTheDocument()
    // The dashboard is the landing page.
    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
    ).toBeInTheDocument()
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

  it('logs out and returns to the login page', async () => {
    const calls = mockApi(EMPLOYER)
    const router = renderAt('/employer')
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))
    await screen.findByRole('link', { name: 'Sign in with Google' })
    expect(calls).toContain('POST /api/v1/auth/logout')
    expect(router.state.location.pathname).toBe('/login')
  })

  it('translates the shell to Bengali', async () => {
    mockApi(EMPLOYER)
    renderAt('/employer')
    await userEvent.click(await screen.findByRole('button', { name: 'বাং' }))
    expect(screen.getByRole('navigation', { name: 'প্রধান মেনু' })).toHaveTextContent('কর্মী')
    expect(screen.getByRole('button', { name: 'লগ আউট' })).toBeInTheDocument()
  })
})
