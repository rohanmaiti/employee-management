import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useCalendar, type CalendarMonth } from '@/features/attendance/api'
import { Icon } from '@/features/employer/ui/icon'
import { StatusPill } from '@/features/employer/ui/shared'
import { dayLabel, money, monthYear, niceDate, num, todayIso } from '@/lib/format'

type Day = CalendarMonth['days'][number]

const pad = (n: number) => String(n).padStart(2, '0')

/** "2026-12" for `offset` months from this one. */
function monthAt(offset: number): string {
  const [y, m] = todayIso().split('-').map(Number)
  const d = new Date(y, m - 1 + offset, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

function hoursText(day: Day, t: ReturnType<typeof useTranslation>['t']): string {
  const ot = Number(day.overtime_hours)
  return ot
    ? t('ep.cal.hoursOt', { hours: num(day.regular_hours), ot: num(ot) })
    : t('ep.cal.hours', { hours: num(day.regular_hours) })
}

/**
 * An employee's month (design: calendarHTML, dayDetailHTML). Present days green, absent
 * red; days before joining or after today are dashed and can't be picked.
 */
export function CalendarCard({ employmentId, joinedAt }: { employmentId: number; joinedAt: string }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const today = todayIso()
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string | null>(today)
  const month = monthAt(offset)
  const query = useCalendar(employmentId, month)
  const cal = query.data

  const move = (delta: number) => {
    const next = offset + delta
    setOffset(next)
    setSelected(next === 0 ? today : null)
  }

  const byDate = new Map((cal?.days ?? []).map((d) => [d.date, d]))
  const [y, m] = month.split('-').map(Number)
  const daysIn = new Date(y, m, 0).getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

  const pick = (ds: string) => setSelected(ds)
  const detail = selected && selected.startsWith(month) ? selected : null
  const rec = detail ? byDate.get(detail) : undefined

  return (
    <>
      <div className="card-head" style={{ padding: '12px 16px' }}>
        <button
          type="button"
          className="icon-btn bordered"
          onClick={() => move(-1)}
          aria-label={t('ep.cal.prevMonth')}
        >
          <Icon name="left" size={16} />
        </button>
        <b>{monthYear(`${month}-01`, lng)}</b>
        <button
          type="button"
          className="icon-btn bordered"
          onClick={() => move(1)}
          disabled={offset >= 0}
          aria-label={t('ep.cal.nextMonth')}
        >
          <Icon name="right" size={16} />
        </button>
      </div>
      <div className="card-body" style={{ padding: '14px 16px 16px' }}>
        <div className="legend" style={{ marginBottom: 10 }}>
          <span>
            <i style={{ background: '#dcfce7' }} />
            {t('ep.att.present')}
          </span>
          <span>
            <i style={{ background: '#fee2e2' }} />
            {t('ep.att.absent')}
          </span>
          <span style={{ color: '#6d28d9', fontWeight: 650 }}>{t('ep.cal.legendOt')}</span>
          <span style={{ color: '#0369a1', fontWeight: 650 }}>{t('ep.cal.legendPaid')}</span>
          <span className="faint">{t('ep.cal.tap')}</span>
        </div>
        <div className="cal">
          {weekdays.map((w) => (
            <div className="dh" key={w}>
              {t(`ep.cal.wd.${w}`)}
            </div>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <div className="d blank" key={`b${i}`} />
          ))}
          {Array.from({ length: daysIn }, (_, i) => {
            const ds = `${month}-${pad(i + 1)}`
            const r = byDate.get(ds)
            const off = ds > today || ds < joinedAt
            const cls = [
              ds > today ? 'future' : ds < joinedAt ? 'pre' : (r?.status ?? ''),
              ds === today ? 'today' : '',
              ds === selected ? 'sel' : '',
            ].join(' ')
            const ot = Number(r?.overtime_hours ?? 0)
            const paid = Number(r?.paid ?? 0)
            return (
              <div
                key={ds}
                className={`d ${cls}`}
                aria-label={niceDate(ds, lng)}
                {...(off
                  ? {}
                  : {
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => pick(ds),
                      onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && pick(ds),
                    })}
              >
                <span className="dn">{i + 1}</span>
                {ot > 0 && <span className="ot">{t('ep.att.otPill', { hours: num(ot) })}</span>}
                {paid > 0 && <span className="pd">{t('ep.cal.paid', { amount: money(paid) })}</span>}
              </div>
            )
          })}
        </div>

        {detail && (
          <div className="day-detail" aria-live="polite">
            <div className="dd-h">
              <b>{dayLabel(detail, lng)}</b>
              {rec?.status ? (
                <StatusPill status={rec.status} />
              ) : detail === today ? (
                <StatusPill status="absent" />
              ) : (
                <span className="pill slate">{t('ep.cal.noRecord')}</span>
              )}
            </div>
            <div className="dd-g">
              <div>
                <span>{t('ep.att.colHours')}</span>
                <b>{rec?.status === 'present' ? hoursText(rec, t) : '—'}</b>
              </div>
              <div>
                <span>{t('ep.att.colEarned')}</span>
                <b>{money(rec?.earned ?? 0)}</b>
              </div>
              <div>
                <span>{t('ep.cal.paidLabel')}</span>
                <b style={{ color: Number(rec?.paid ?? 0) ? '#0369a1' : 'inherit' }}>
                  {Number(rec?.paid ?? 0) ? money(rec!.paid) : '—'}
                </b>
              </div>
            </div>
          </div>
        )}

        <div className="cal-sum">
          <span>
            {t('ep.att.present')} <b>{cal?.summary.present ?? 0}</b> · {t('ep.att.absent')}{' '}
            <b>{cal?.summary.absent ?? 0}</b> · OT <b>{num(cal?.summary.ot_hours)}h</b>
          </span>
          <span>
            {t('ep.att.colEarned')} <b>{money(cal?.summary.earned)}</b> · {t('ep.cal.paidLabel')}{' '}
            <b>{money(cal?.summary.paid)}</b>
          </span>
        </div>
      </div>
    </>
  )
}
