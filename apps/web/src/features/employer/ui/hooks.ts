import { useTranslation } from 'react-i18next'

import { addDays, money, shortDate, todayIso } from '@/lib/format'

/** "Today", "Yesterday" or "6 Dec". */
export function useRelDate() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  return (date: string) => {
    const today = todayIso()
    if (date === today) return t('ep.today')
    if (date === addDays(today, -1)) return t('ep.yesterday')
    return shortDate(date, lng)
  }
}

export type DueTone = 'pending' | 'over' | 'settled'

export function dueTone(balance: number | string): DueTone {
  const b = Number(balance)
  return b > 0.004 ? 'pending' : b < -0.004 ? 'over' : 'settled'
}

/** "₹500 due", "₹200 overpaid" or "All settled". */
export function useDueText() {
  const { t } = useTranslation()
  return (balance: number | string) => {
    const b = Number(balance)
    const tone = dueTone(b)
    if (tone === 'pending') return t('ep.prof.dueText', { amount: money(b) })
    if (tone === 'over') return t('ep.prof.overText', { amount: money(-b) })
    return t('ep.prof.allSettled')
  }
}

/**
 * After a form marks its bad fields (`.input.err`), bring the first one into view and focus
 * it. Runs on the next frame so the error classes are already rendered.
 */
export function revealFirstError(root: ParentNode = document) {
  requestAnimationFrame(() => {
    const field = root.querySelector<HTMLElement>('.input.err')
    if (!field) return
    field.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    field.focus({ preventScroll: true })
  })
}
