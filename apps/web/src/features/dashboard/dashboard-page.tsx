import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { useGroupsEnabled, useMe } from '@/features/auth/use-me'
import { useDashboard, type Dashboard } from '@/features/dashboard/api'
import { useRelDate } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { Avatar, Kpi, LoadError, Loading } from '@/features/employer/ui/shared'
import { PayModal, type PayStart } from '@/features/payments/pay-modal'
import { longDate, money, parseDate, todayIso } from '@/lib/format'

const EARNED = '#5fae7c'
const PAID = '#cde8d7'

function greetingKey(hour: number) {
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

/** "Monthly total vs monthly paid": grouped bars for the last 6 months (design: chartSVG). */
function MonthlyChart({ months }: { months: Dashboard['months'] }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage === 'bn' ? 'bn-IN' : 'en-IN'
  const data = months.map((m, i) => ({
    label:
      parseDate(`${m.month}-01`).toLocaleDateString(lng, { month: 'short' }) +
      (i === months.length - 1 ? ` ${t('ep.dash.soFar')}` : ''),
    earned: Number(m.earned),
    paid: Number(m.paid),
  }))
  return (
    <div style={{ width: '100%', height: 240 }} role="img" aria-label={t('ep.dash.chartTitle')}>
      <ResponsiveContainer>
        <BarChart data={data} barGap={4} barCategoryGap="30%" margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#eef0f4" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#6b7280', fontSize: 12 }} />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={52}
            tick={{ fill: '#9ca3af', fontSize: 12 }}
            tickFormatter={(v: number) => `₹${v / 1000}k`}
          />
          <Tooltip
            cursor={{ fill: 'rgba(0,0,0,.03)' }}
            formatter={(v, name) => [money(Number(v)), name === 'earned' ? t('ep.dash.monthlyTotal') : t('ep.dash.monthlyPaid')]}
          />
          <Bar dataKey="earned" fill={EARNED} radius={6} maxBarSize={28} />
          <Bar dataKey="paid" fill={PAID} radius={6} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** The employer's landing page (design: viewDashboard). */
export function DashboardPage() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const relDate = useRelDate()
  const me = useMe().data
  const groupsEnabled = useGroupsEnabled()
  const query = useDashboard()
  const [paying, setPaying] = useState<PayStart | null>(null)
  const d = query.data
  const name = me?.company_name || me?.name || me?.email || ''

  const head = (
    <div className="page-head">
      {/* The greeting is for tablet and desktop; phones go straight to the numbers. */}
      <div className="hide-m">
        <div className="eyebrow">{longDate(todayIso(), lng)}</div>
        <h1>{t(`ep.dash.greeting.${greetingKey(new Date().getHours())}`)} 👋</h1>
        <p className="sub">{t('ep.dash.sub', { name })}</p>
      </div>
      <div className="head-actions" style={{ marginLeft: 'auto' }}>
        <Link className="btn" to="/employer/attendance">
          <Icon name="calendar" />
          {t('ep.markAttendance')}
        </Link>
        <button type="button" className="btn primary" onClick={() => setPaying({})}>
          <Icon name="cash" />
          {t('ep.pay.title')}
        </button>
      </div>
    </div>
  )
  const modal = paying && <PayModal start={paying} onClose={() => setPaying(null)} />

  if (query.isError) return <LoadError />
  if (!d) return <Loading />

  if (d.active_count + d.inactive_count === 0) {
    const steps: [string, string, string][] = [
      ['userplus', 'addEmployees', '/employer/employees'],
      ['calendar', 'markAttendance', '/employer/attendance'],
      ['cash', 'makePayment', '/employer/payments'],
    ]
    return (
      <>
        {head}
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{t('ep.dash.start.title')}</h2>
              <p>{t('ep.dash.start.sub')}</p>
            </div>
          </div>
          {steps.map(([icon, key, to], i) => (
            <Link key={key} className="list-row click" to={to} style={{ color: 'inherit', textDecoration: 'none' }}>
              <div className="avatar" style={{ background: 'var(--primary-50)', color: 'var(--primary-ink)' }}>
                <Icon name={icon as 'cash'} size={16} />
              </div>
              <div className="grow">
                <div className="strong">
                  {i + 1}. {t(`ep.dash.start.${key}`)}
                </div>
                <div className="small muted">{t(`ep.dash.start.${key}Sub`)}</div>
              </div>
              <Icon name="right" size={16} />
            </Link>
          ))}
        </section>
        {modal}
      </>
    )
  }

  const { present, active } = d.today
  const pct = (n: number) => (active ? (n / active) * 100 : 0)

  return (
    <>
      {head}
      <div className="kpis c4">
        <Kpi
          label={t('ep.dash.totalPaid')}
          value={money(d.paid_all_time)}
          foot={t('ep.dash.thisMonth', { amount: money(d.paid_this_month) })}
          icon="wallet"
          tone="brand"
        />
        <Kpi
          label={t('ep.pay.totalDue')}
          value={money(d.due_total)}
          foot={t('ep.dash.toPay', { count: d.due_count })}
          icon="hourglass"
          tone="amber"
        />
        <Kpi
          label={t('ep.dash.activeEmployees')}
          value={d.active_count}
          foot={
            groupsEnabled
              ? t('ep.dash.activeFoot', {
                  groups: t('ep.dash.groups', { count: d.group_count }),
                  inactive: d.inactive_count,
                })
              : t('ep.dash.activeFootNoGroups', { inactive: d.inactive_count })
          }
          icon="users"
          tone="slate"
        />
        <Link to="/employer/attendance" style={{ color: 'inherit', textDecoration: 'none' }} aria-label={t('ep.side.title')}>
          <Kpi
            className="click"
            label={t('ep.side.title')}
            value={
              <>
                {present}
                <span className="muted" style={{ fontSize: 15, fontWeight: 600 }}>
                  {' '}
                  / {active}
                </span>
              </>
            }
            foot={
              <>
                <div className="bar">
                  <span style={{ width: `${pct(present)}%`, background: 'var(--green)' }} />
                  <span style={{ width: `${pct(active - present)}%`, background: '#fca5a5' }} />
                </div>
                {t('ep.dash.absent', { count: active - present })}
              </>
            }
            icon="usercheck"
            tone="green"
          />
        </Link>
      </div>
      <section className="card hide-m" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>{t('ep.dash.chartTitle')}</h2>
            <p>{t('ep.dash.chartSub')}</p>
          </div>
          <div className="legend">
            <span>
              <i style={{ background: EARNED }} />
              {t('ep.dash.monthlyTotal')}
            </span>
            <span>
              <i style={{ background: PAID }} />
              {t('ep.dash.monthlyPaid')}
            </span>
          </div>
        </div>
        <div className="card-body">
          <MonthlyChart months={d.months} />
        </div>
      </section>
      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{t('ep.dash.recent')}</h2>
              <p>{t('ep.dash.recentSub')}</p>
            </div>
            <Link className="btn sm ghost" to="/employer/payments">
              {t('ep.dash.viewAll')} <Icon name="right" size={14} />
            </Link>
          </div>
          {d.recent_payments.length ? (
            d.recent_payments.map((p) => (
              <div className="list-row" key={p.id}>
                <Avatar name={p.employment.name} />
                <div className="grow">
                  <div className="strong">{p.employment.name}</div>
                  <div className="small muted">
                    {relDate(p.date)}
                    {groupsEnabled && (
                      <>
                        {' · '}
                        {p.group_name ? t('ep.pay.groupOf', { name: p.group_name }) : t('ep.pay.individual')}
                      </>
                    )}
                  </div>
                </div>
                <span className="amt">{money(p.amount)}</span>
              </div>
            ))
          ) : (
            <div className="empty">{t('ep.pay.noPaymentsYet')}</div>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{t('ep.dash.highestDues')}</h2>
              <p>{t('ep.dash.highestDuesSub')}</p>
            </div>
          </div>
          {d.highest_dues.length ? (
            d.highest_dues.map((x) => (
              <div className="list-row" key={x.employment_id}>
                <Avatar name={x.name} />
                <div className="grow">
                  <Link className="strong" to={`/employer/employees/${x.employment_id}`}>
                    {x.name}
                  </Link>
                  {groupsEnabled && <div className="small muted">{x.group_name ?? t('ep.noGroup')}</div>}
                </div>
                <span className="amt pending">{money(x.balance)}</span>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setPaying({ employmentId: x.employment_id })}
                  aria-label={t('ep.dash.payName', { name: x.name })}
                >
                  {t('ep.dash.pay')}
                </button>
              </div>
            ))
          ) : (
            <div className="empty">{t('ep.dash.allSettled')}</div>
          )}
        </section>
      </div>
      {modal}
    </>
  )
}
