import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Icon, type IconName } from '@/features/employer/ui/icon'
import { avatarColors, initials, money } from '@/lib/format'

export function Avatar({ name, size }: { name: string; size?: 'sm' | 'lg' }) {
  const [bg, fg] = avatarColors(name)
  return (
    <div className={`avatar ${size ?? ''}`} style={{ background: bg, color: fg }}>
      {initials(name)}
    </div>
  )
}

/** Positive: amber "pending"; negative: blue "overpaid"; zero: green "Settled". */
export function BalanceTag({ balance }: { balance: number | string }) {
  const { t } = useTranslation()
  const b = Number(balance)
  if (b > 0.004)
    return (
      <span className="amt pending">
        {money(b)}
        <small>{t('ep.bal.pending')}</small>
      </span>
    )
  if (b < -0.004)
    return (
      <span className="amt over">
        {money(-b)}
        <small>{t('ep.bal.overpaid')}</small>
      </span>
    )
  return <span className="amt settled">{t('ep.bal.settled')}</span>
}

export function StatusPill({ status }: { status: 'present' | 'absent' }) {
  const { t } = useTranslation()
  return (
    <span className={`pill ${status === 'present' ? 'green' : 'red'}`}>
      <span className="dot" />
      {t(`ep.att.${status}`)}
    </span>
  )
}

export function GroupChip({ group }: { group: { name: string; color: string } | null }) {
  const { t } = useTranslation()
  if (!group) return <span className="pill slate">{t('ep.noGroup')}</span>
  return (
    <span className="pill slate">
      <span className="gdot" style={{ background: group.color, marginRight: 0 }} />
      {group.name}
    </span>
  )
}

export type Tone = 'brand' | 'amber' | 'blue' | 'slate' | 'green' | 'red' | 'violet'

export function Kpi({
  label,
  value,
  foot,
  icon,
  tone,
  className = '',
  onClick,
  top,
}: {
  label: ReactNode
  value: ReactNode
  foot: ReactNode
  icon: IconName
  tone: Tone
  className?: string
  onClick?: () => void
  /** Replaces the label, e.g. with a period select. */
  top?: ReactNode
}) {
  return (
    <div
      className={`card kpi t-${tone} ${onClick ? 'click' : ''} ${className}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.key === 'Enter' && onClick() : undefined}
    >
      <div className="k-top">
        {top ?? <span className="k-label">{label}</span>}
        <span className="k-ic">
          <Icon name={icon} size={17} />
        </span>
      </div>
      <div className="k-val">{value}</div>
      <div className="k-foot">{foot}</div>
    </div>
  )
}

/** "Employee not found": also what another employer's id looks like (the API says 404). */
export function NotFound({ what }: { what: 'employee' | 'group' }) {
  const { t } = useTranslation()
  return (
    <div className="card empty" style={{ padding: 60 }}>
      <Icon name="search" size={32} />
      <h2 style={{ color: 'var(--text)' }}>{t(`ep.notFound.${what}`)}</h2>
      <p style={{ margin: '1em 0' }}>{t('ep.notFound.body')}</p>
      <Link className="btn" to="/employer">
        {t('ep.notFound.back')}
      </Link>
    </div>
  )
}

export function LoadError() {
  const { t } = useTranslation()
  return (
    <div className="card empty" role="alert">
      {t('common.loadError')}
    </div>
  )
}

export function Loading() {
  const { t } = useTranslation()
  return (
    <div className="empty" role="status">
      {t('common.loading')}
    </div>
  )
}

