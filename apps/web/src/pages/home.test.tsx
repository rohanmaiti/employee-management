import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import { routes } from '@/routes'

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

function mockSignedOut() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ detail: 'Not signed in' }, { status: 401 })),
  )
}

describe('public site', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    mockSignedOut()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('home describes the product and links to trial and login', async () => {
    renderAt('/')
    expect(
      await screen.findByRole('heading', { name: 'Workers, attendance and wages in one place' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Book a free trial' })).toHaveAttribute(
      'href',
      '/contact?trial=1',
    )
    const logins = screen.getAllByRole('link', { name: 'Employer login' })
    expect(logins[0]).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  })

  it('sends a signed-in employer from home to the dashboard', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) =>
        new URL(request.url).pathname === '/api/v1/auth/me'
          ? Response.json({ role: 'employer', id: 1, email: 'a@b.c', name: 'A', language: 'en' })
          : Response.json({}, { status: 404 }),
      ),
    )
    const router = renderAt('/')
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/employer'))
  })

  it('switches the text to Bengali and remembers the choice', async () => {
    renderAt('/')
    await screen.findByText('Book a free trial')
    await userEvent.click(screen.getByRole('button', { name: 'বাং' }))
    expect(screen.getByText('বিনামূল্যে ট্রায়াল বুক করুন')).toBeInTheDocument()
    expect(localStorage.getItem('lang')).toBe('bn')
  })

  it('about shows the owner', async () => {
    renderAt('/about')
    expect(await screen.findByRole('heading', { name: 'Rohan Maiti' })).toBeInTheDocument()
    expect(screen.getByText(/9.8 CGPA/)).toBeInTheDocument()
  })

  it('contact opens WhatsApp with the details filled in', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderAt('/contact?trial=1')
    expect(await screen.findByRole('heading', { name: 'Book a free trial' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Please add your name')
    expect(open).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText('Name'), 'Asha')
    await userEvent.type(screen.getByLabelText(/Company/), 'Asha Traders')
    await userEvent.type(screen.getByLabelText('Phone'), '9830012345')
    await userEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }))

    expect(open).toHaveBeenCalledOnce()
    const url = new URL(open.mock.calls[0][0] as string)
    expect(url.origin + url.pathname).toBe('https://wa.me/918172017128')
    const text = url.searchParams.get('text')!
    expect(text).toContain('Name: Asha')
    expect(text).toContain('Company: Asha Traders')
    expect(text).toContain("I'd like to book a free trial.")
  })

  it('unknown paths show the 404 page', async () => {
    renderAt('/no-such-page')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
    // No site header on the 404 page.
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})
