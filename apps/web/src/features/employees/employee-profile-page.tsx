import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'

import { useGroupsEnabled } from '@/features/auth/use-me'
import { CalendarCard } from '@/features/attendance/calendar-card'
import { useEmployee, useSetEmployeeStatus } from '@/features/employees/api'
import { EmployeeFormModal } from '@/features/employees/employee-form'
import { Icon } from '@/features/employer/ui/icon'
import { ConfirmDialog } from '@/features/employer/ui/modal'
import { useCrumb, useErrorToast, useToast } from '@/features/employer/ui/panel'
import { useDueText, useRelDate } from '@/features/employer/ui/hooks'
import { Avatar, GroupChip, Kpi, LoadError, Loading, NotFound } from '@/features/employer/ui/shared'
import { EmployeePaymentsCard } from '@/features/payments/employee-payments-card'
import { PayModal } from '@/features/payments/pay-modal'
import { formatAadhaar, formatPhone, money, niceDate, num } from '@/lib/format'

/** One employee's profile (design: viewEmployee). */
export function EmployeeProfilePage() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const toast = useToast()
  const toastError = useErrorToast()
  const groupsEnabled = useGroupsEnabled()
  const id = Number(useParams().employmentId)
  const query = useEmployee(id)
  const setStatus = useSetEmployeeStatus(id)
  const [showAadhaar, setShowAadhaar] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [paying, setPaying] = useState(false)
  const relDate = useRelDate()
  const dueTextOf = useDueText()
  const e = query.data
  useCrumb(e ? e.name : query.data === null ? t('ep.notFound.short') : null)

  if (query.isError) return <LoadError />
  if (query.data === undefined) return <Loading />
  if (e == null) return <NotFound what="employee" />

  const terms = e.effective_terms
  const b = Number(e.balance)
  const tone = b > 0.004 ? 'pending' : b < -0.004 ? 'over' : 'settled'
  const active = e.status === 'active'

  const toggleOpen = () => {
    if (window.matchMedia('(max-width:720px)').matches) setOpen((o) => !o)
  }

  const reactivate = () =>
    setStatus.mutate('reactivate', {
      onSuccess: () => toast(t('ep.prof.reactivated', { name: e.name })),
      onError: () => toastError(t('common.saveError')),
    })
  const deactivate = () =>
    setStatus.mutate('deactivate', {
      onSuccess: () => {
        setConfirming(false)
        toast(t('ep.prof.deactivated', { name: e.name }))
      },
      onError: () => toastError(t('common.saveError')),
    })

  const dueText = dueTextOf(b)

  return (
    <>
      <Link className="back" to="/employer/employees">
        <Icon name="back" size={16} />
        {t('ep.prof.back')}
      </Link>
      <section className={`card profile-card ${open ? 'open' : ''}`}>
        <div className="profile">
          <div className="prof-top" onClick={toggleOpen}>
            <Avatar name={e.name} size="lg" />
            <div className="info">
              <h1>
                {e.name}{' '}
                {active ? (
                  <span className="pill green">
                    <span className="dot" />
                    {t('employees.status.active')}
                  </span>
                ) : (
                  <span className="pill slate">{t('employees.status.inactive')}</span>
                )}
              </h1>
              <div className="small muted show-m">{t('ep.prof.personal')}</div>
              <div className="facts prof-more">
                <span>
                  <Icon name="phone" size={14} />
                  {formatPhone(e.phone)}
                </span>
                {e.email && (
                  <span>
                    <Icon name="mail" size={14} />
                    {e.email}
                  </span>
                )}
                <span>
                  <Icon name="idcard" size={14} />
                  {t('ep.aadhaar')}{' '}
                  {showAadhaar && e.aadhaar_number
                    ? formatAadhaar(e.aadhaar_number)
                    : (e.aadhaar_masked ?? '—')}{' '}
                  {e.aadhaar_number && (
                    <button
                      type="button"
                      className="reveal"
                      onClick={(ev) => {
                        ev.stopPropagation()
                        setShowAadhaar((s) => !s)
                      }}
                    >
                      {showAadhaar ? t('ep.prof.hide') : t('ep.prof.show')}
                    </button>
                  )}
                </span>
                <span>
                  <Icon name="calendar" size={14} />
                  {t('ep.prof.joined', { date: niceDate(e.joined_at, lng) })}
                </span>
                {groupsEnabled && (
                  <span>
                    <GroupChip group={terms.group ?? null} />
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn prof-toggle"
              aria-expanded={open}
              aria-label={t('ep.prof.personal')}
            >
              <Icon name="down" size={18} />
            </button>
          </div>
          <div className="head-actions prof-more">
            <button type="button" className="btn" onClick={() => setEditing(true)}>
              <Icon name="edit" size={16} />
              {t('employees.profile.edit')}
            </button>
            {active ? (
              <button type="button" className="btn danger-ghost" onClick={() => setConfirming(true)}>
                <Icon name="ban" size={16} />
                {t('employees.profile.deactivate')}
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={reactivate}
                disabled={setStatus.isPending}
              >
                <Icon name="usercheck" size={16} />
                {t('employees.profile.reactivate')}
              </button>
            )}
          </div>
        </div>
      </section>
      <div className="sum3">
        <div
          className={`card kpi due-card t-${tone === 'pending' ? 'amber' : tone === 'over' ? 'blue' : 'green'}`}
        >
          <div className="k-top">
            <span className="k-label">
              {tone === 'over' ? t('ep.prof.advancePaid') : t('ep.prof.dueToPay')}
            </span>
            <span className="k-ic">
              <Icon
                name={tone === 'pending' ? 'hourglass' : tone === 'over' ? 'trend' : 'check'}
                size={17}
              />
            </span>
          </div>
          <div className="k-val">{tone === 'settled' ? t('ep.prof.allSettled') : money(Math.abs(b))}</div>
          <div className="k-foot due-foot">
            <span>
              {tone === 'over'
                ? t('ep.prof.paidAhead')
                : t('ep.prof.earnedMinusPaid', {
                    earned: money(e.earned_total),
                    paid: money(e.paid_total),
                  })}
            </span>
            {active && (
              <button type="button" className="btn sm primary" onClick={() => setPaying(true)}>
                <Icon name="cash" size={14} />
                {t('ep.pay.title')}
              </button>
            )}
          </div>
        </div>
        <Kpi
          label={t('ep.prof.totalPaid')}
          value={money(e.paid_total)}
          foot={
            t('ep.prof.paymentsCount', { count: e.payments_count }) +
            (e.last_payment_date
              ? ` · ${t('ep.prof.last', { date: relDate(e.last_payment_date) })}`
              : '')
          }
          icon="wallet"
          tone="brand"
        />
        <Kpi
          label={t('ep.prof.wageTerms')}
          value={
            <>
              {money(terms.rate)}
              <span className="k-unit"> /h</span>
            </>
          }
          foot={
            groupsEnabled
              ? t('ep.prof.termsFoot', {
                  ot: money(terms.ot_rate),
                  hours: num(terms.work_hours),
                  source: terms.group
                    ? t('ep.prof.groupSource', { name: terms.group.name })
                    : t('ep.prof.ownTerms'),
                })
              : t('ep.prof.termsFootNoGroups', { ot: money(terms.ot_rate), hours: num(terms.work_hours) })
          }
          icon="coins"
          tone="slate"
        />
      </div>
      <div className="emp-grid">
        <section className="card">
          <CalendarCard employmentId={e.id} joinedAt={e.joined_at} />
        </section>
        <EmployeePaymentsCard employmentId={e.id} paidTotal={e.paid_total} />
      </div>
      {paying && <PayModal start={{ employmentId: e.id }} onClose={() => setPaying(false)} />}
      {editing && <EmployeeFormModal employee={e} onClose={() => setEditing(false)} />}
      {confirming && (
        <ConfirmDialog
          title={t('ep.prof.deactivateTitle', { name: e.name })}
          icon="ban"
          iconTone="t-red"
          tone="danger"
          confirmText={t('employees.profile.deactivate')}
          busy={setStatus.isPending}
          onConfirm={deactivate}
          onClose={() => setConfirming(false)}
        >
          <p className="muted" style={{ margin: 0 }}>
            {t('ep.prof.deactivateBody', { due: dueText })}
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}
