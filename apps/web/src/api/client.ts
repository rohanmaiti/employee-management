import createClient from 'openapi-fetch'

import type { paths } from '@/api/schema'

// Always same-origin: Vite proxies /api in dev, the host proxies it in production.
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  // Look fetch up on every call (openapi-fetch would otherwise capture it once),
  // so tests can stub globalThis.fetch.
  fetch: (request) => globalThis.fetch(request),
})
