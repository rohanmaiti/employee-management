/** The product owner's contact details, used by the Help, About and Contact pages. */
export const OWNER = {
  name: 'Rohan Maiti',
  phone: '+91 81720 17128',
  /** Digits only, with country code: the form wa.me expects. */
  whatsapp: '918172017128',
  email: 'maitirohan2019@gmail.com',
  /** Drop a square photo at apps/web/public/owner.jpg; initials show until then. */
  photo: '/owner.jpg',
} as const

export function whatsappUrl(text?: string) {
  const base = `https://wa.me/${OWNER.whatsapp}`
  return text ? `${base}?text=${encodeURIComponent(text)}` : base
}

export function mailtoUrl(subject?: string, body?: string) {
  const params = new URLSearchParams()
  if (subject) params.set('subject', subject)
  if (body) params.set('body', body)
  // URLSearchParams encodes spaces as "+", which mail apps show literally.
  const query = params.toString().replace(/\+/g, '%20')
  return `mailto:${OWNER.email}${query ? `?${query}` : ''}`
}
