import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Layout } from '@/components/layout'
import i18n from '@/i18n'
import { HomePage } from '@/pages/home'

function renderHome() {
  const router = createMemoryRouter([
    { element: <Layout />, children: [{ index: true, element: <HomePage /> }] },
  ])
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function mockHealth(status: number, body: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body, { status })),
  )
}

describe('HomePage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the API is ok', async () => {
    mockHealth(200, { status: 'ok', db: 'ok' })
    renderHome()
    expect(await screen.findByText('API: ok')).toBeInTheDocument()
  })

  it('shows the API is down when the health check fails', async () => {
    mockHealth(503, { status: 'degraded', db: 'down' })
    renderHome()
    expect(await screen.findByText('API: down')).toBeInTheDocument()
  })

  it('switches the text to Bengali and remembers the choice', async () => {
    mockHealth(200, { status: 'ok', db: 'ok' })
    renderHome()
    await screen.findByText('API: ok')

    await userEvent.click(screen.getByRole('button', { name: 'বাংলা' }))

    expect(screen.getByText('API: ঠিক আছে')).toBeInTheDocument()
    expect(screen.getByText('স্বাগতম')).toBeInTheDocument()
    expect(localStorage.getItem('lang')).toBe('bn')
    expect(document.documentElement.lang).toBe('bn')
  })
})
