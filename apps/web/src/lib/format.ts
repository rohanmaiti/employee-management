/** Formatting shared by every screen. Matches the helpers in the design file. */

/** "+919876543210" -> "+91 98765 43210". Other numbers are returned unchanged. */
export function formatPhone(phone: string): string {
  const indian = /^\+91(\d{5})(\d{5})$/.exec(phone)
  return indian ? `+91 ${indian[1]} ${indian[2]}` : phone
}

function locale(language: string) {
  return language === 'bn' ? 'bn-IN' : 'en-IN'
}

/** A calendar date ("2026-01-15") as a local Date, without timezone shifts. */
export function parseDate(isoDate: string): Date {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}

function fmt(isoDate: string, language: string, options: Intl.DateTimeFormatOptions) {
  return parseDate(isoDate).toLocaleDateString(locale(language), options)
}

/** "6 Dec 2026" */
export const niceDate = (d: string, lng: string) =>
  fmt(d, lng, { day: 'numeric', month: 'short', year: 'numeric' })
/** "6 Dec" */
export const shortDate = (d: string, lng: string) => fmt(d, lng, { day: 'numeric', month: 'short' })
/** "Sunday, 6 December 2026" */
export const longDate = (d: string, lng: string) =>
  fmt(d, lng, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
/** "Sunday, 6 Dec" */
export const dayLabel = (d: string, lng: string) =>
  fmt(d, lng, { weekday: 'long', day: 'numeric', month: 'short' })
/** "December 2026" */
export const monthYear = (d: string, lng: string) => fmt(d, lng, { month: 'long', year: 'numeric' })

/** Kept for older call sites: a medium date in the UI language. */
export function formatDate(isoDate: string, language: string): string {
  return new Intl.DateTimeFormat(locale(language), { dateStyle: 'medium' }).format(
    parseDate(isoDate),
  )
}

/** Today's business date (Asia/Kolkata), as "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)
}

/** "₹1,23,456" with Indian grouping; negatives use a true minus: "−₹500". */
export function money(value: number | string | null | undefined): string {
  const n = Number(value) || 0
  return (
    (n < 0 ? '−' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  )
}

/** "8.00" -> "8", "7.50" -> "7.5". */
export function num(value: number | string | null | undefined): string {
  return String(Number(value) || 0)
}

/** "123456789012" -> "1234 5678 9012". */
export function formatAadhaar(digits: string | null | undefined): string {
  return (digits ?? '').replace(/(\d{4})(?=\d)/g, '$1 ')
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

const PALETTE: [string, string][] = [
  ['#e0e7ff', '#3730a3'],
  ['#fef3c7', '#92400e'],
  ['#fce7f3', '#9d174d'],
  ['#dcfce7', '#166534'],
  ['#e0f2fe', '#075985'],
  ['#ede9fe', '#5b21b6'],
  ['#ffedd5', '#9a3412'],
  ['#f3f4f6', '#374151'],
]

/** The avatar colour pair for a name: the same hash as the design's avatar(). */
export function avatarColors(name: string): [string, string] {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]
}

/** The 8 group colours; a new group takes the next one in order. */
export const GROUP_COLORS = [
  '#0ea5e9',
  '#8b5cf6',
  '#f59e0b',
  '#e11d48',
  '#10b981',
  '#6366f1',
  '#f97316',
  '#64748b',
] as const

/** "2026-12-06" + n days, as "YYYY-MM-DD". */
export function addDays(isoDate: string, days: number): string {
  const d = parseDate(isoDate)
  d.setDate(d.getDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
