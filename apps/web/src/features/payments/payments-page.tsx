import { useDeferredValue, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useGroupsEnabled } from '@/features/auth/use-me'
import { useEmployees } from '@/features/employees/api'
import { useRelDate } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { Modal } from '@/features/employer/ui/modal'
import { useErrorToast } from '@/features/employer/ui/panel'
import { Avatar, Kpi, LoadError, Loading } from '@/features/employer/ui/shared'
import { usePaymentFeed, usePaymentSummary, type FeedType } from '@/features/payments/api'
import { BatchDetailModal, GroupAvatar, PaymentDetailModal } from '@/features/payments/detail-modals'
import { PayModal, type PayStart } from '@/features/payments/pay-modal'
import { money, shortDate, todayIso } from '@/lib/format'

interface Picked {
  id: number
  name: string
}

export interface Filters {
  from: string
  to: string
  min: string
  max: string
  emps: Picked[]
}

const NO_FILTERS: Filters = { from: '', to: '', min: '', max: '', emps: [] }

const filterCount = (f: Filters) =>
  (f.from || f.to ? 1 : 0) + (f.min !== '' || f.max !== '' ? 1 : 0) + (f.emps.length ? 1 : 0)

/** The Payments page (design: viewPayments / payListHTML). */
export function PaymentsPage() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const relDate = useRelDate()
  const groupsEnabled = useGroupsEnabled()
  const [type, setType] = useState<FeedType>('all')
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [filtering, setFiltering] = useState(false)
  const [paying, setPaying] = useState<PayStart | null>(null)
  const [detail, setDetail] = useState<{ kind: 'payment' | 'batch'; id: number } | null>(null)

  const summary = usePaymentSummary('all').data
  const deferredSearch = useDeferredValue(search.trim())
  const feed = usePaymentFeed(type, deferredSearch, {
    from: filters.from,
    to: filters.to,
    min: filters.min,
    max: filters.max,
    employmentIds: filters.emps.map((e) => e.id),
  })
  const nf = filterCount(filters)

  const removers = {
    date: () => setFilters((f) => ({ ...f, from: '', to: '' })),
    amt: () => setFilters((f) => ({ ...f, min: '', max: '' })),
    emps: () => setFilters((f) => ({ ...f, emps: [] })),
  }
  const chips: [keyof typeof removers, string][] = []
  if (filters.from || filters.to)
    chips.push([
      'date',
      `${filters.from ? shortDate(filters.from, lng) : t('ep.pay.chipStart')} – ${filters.to ? shortDate(filters.to, lng) : t('ep.today')}`,
    ])
  if (filters.min !== '' || filters.max !== '')
    chips.push([
      'amt',
      `${money(filters.min || 0)} – ${filters.max !== '' ? money(filters.max) : t('ep.pay.anyAmount')}`,
    ])
  if (filters.emps.length)
    chips.push([
      'emps',
      filters.emps.length <= 3
        ? filters.emps.map((e) => e.name).join(', ')
        : `${filters.emps[0].name}, ${filters.emps[1].name} +${filters.emps.length - 2}`,
    ])

  const paidFoot = t('ep.pay.paymentsCount', { count: summary?.count_in_range ?? 0 })
  const items = feed.data?.items ?? []
  const searchPh = groupsEnabled ? t('ep.pay.searchPh') : t('ep.pay.searchPhNoGroups')

  // The applied filters, in their own row under the filter button and search.
  const filterChips = chips.length > 0 && (
    <div className="chips" style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)' }}>
      {chips.map(([k, label]) => (
        <button
          key={k}
          type="button"
          className="chip on"
          onClick={removers[k]}
          aria-label={t('ep.pay.removeFilter', { label })}
        >
          {label} <Icon name="x" size={13} />
        </button>
      ))}
      <button type="button" className="chip" onClick={() => setFilters(NO_FILTERS)}>
        {t('ep.pay.clearAll')}
      </button>
    </div>
  )

  return (
    <div className="fill-m">
      <div className="page-head row-m">
        <div>
          <h1>{t('employer.nav.payments')}</h1>
          <p className="sub hide-m">{t('ep.pay.pageSub')}</p>
        </div>
        <div className="head-actions">
          {groupsEnabled && (
            <button type="button" className="btn" onClick={() => setPaying({ mode: 'group' })}>
              <Icon name="layers" size={16} />
              {t('ep.pay.payAGroup')}
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => setPaying({})}>
            <Icon name="cash" size={16} />
            {t('ep.pay.title')}
          </button>
        </div>
      </div>
      <div className="summary-line show-m">
        {t('ep.pay.totalPaid')} <b>{money(summary?.paid_in_range)}</b> · {t('ep.pay.totalDue')}{' '}
        <b>{money(summary?.due_total)}</b>
      </div>
      <div className={groupsEnabled ? 'kpis c3 hide-m' : 'kpis hide-m'}>
        <Kpi
          label={t('ep.pay.totalPaid')}
          value={money(summary?.paid_in_range)}
          foot={paidFoot}
          icon="wallet"
          tone="brand"
        />
        <Kpi
          label={t('ep.pay.totalDue')}
          value={money(summary?.due_total)}
          foot={t('ep.pay.employeesCount', { count: summary?.due_count ?? 0 })}
          icon="hourglass"
          tone="amber"
        />
        {groupsEnabled && (
          <Kpi
            label={t('ep.pay.groupPayouts')}
            value={summary?.batch_count ?? 0}
            foot={t('ep.pay.viaGroups', { amount: money(summary?.paid_via_groups) })}
            icon="layers"
            tone="violet"
          />
        )}
      </div>
      <section className="card flat-m">
        <div className={groupsEnabled ? 'toolbar pay-tools' : 'toolbar pay-tools one-row'}>
          <button type="button" className="btn" onClick={() => setFiltering(true)}>
            <Icon name="filter" size={16} />
            {t('ep.pay.filters')}
            {nf > 0 && (
              <>
                {' '}
                <span className="pill brand" style={{ height: 20, padding: '0 7px' }}>
                  {nf}
                </span>
              </>
            )}
          </button>
          {groupsEnabled && (
            <div className="seg">
              {(
                [
                  ['all', t('ep.pay.all')],
                  ['individual', t('ep.pay.individual')],
                  ['group', t('ep.pay.group')],
                ] as [FeedType, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={type === k ? 'on' : ''}
                  onClick={() => setType(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="search">
            <Icon name="search" size={16} />
            <input
              className="input"
              placeholder={searchPh}
              aria-label={searchPh}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        {filterChips}
        {feed.isError ? (
          <LoadError />
        ) : !feed.data ? (
          <Loading />
        ) : !items.length ? (
          <div className="empty">
            <Icon name="wallet" size={28} />
            <div>{t('ep.pay.noMatchPay')}</div>
            {nf > 0 && (
              <button
                type="button"
                className="btn sm"
                style={{ marginTop: 10 }}
                onClick={() => setFilters(NO_FILTERS)}
              >
                {t('ep.pay.clearFilters')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="m-head">
              <span>{t('ep.pay.mName')}</span>
              <span>{t('ep.pay.amount')}</span>
            </div>
            <div className="table-wrap scroll-m">
              <table className="table list-m">
                <thead>
                  <tr>
                    <th>{t('ep.pay.colPaidTo')}</th>
                    <th>{t('ep.pay.date')}</th>
                    {groupsEnabled && <th>{t('ep.pay.type')}</th>}
                    <th>{t('ep.pay.note')}</th>
                    <th className="r">{t('ep.pay.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) =>
                    it.kind === 'individual' ? (
                      <tr
                        key={`p${it.id}`}
                        className="click"
                        onClick={() => setDetail({ kind: 'payment', id: it.id })}
                      >
                        <td className="c-main">
                          <div className="person">
                            <Avatar name={it.employment.name} size="sm" />
                            <div style={{ minWidth: 0 }}>
                              <div className="nm">{it.employment.name}</div>
                              <div className="m-meta">
                                {relDate(it.date)}
                                {groupsEnabled && ` · ${t('ep.pay.individual')}`}
                                {it.note ? ` · ${it.note}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>{relDate(it.date)}</td>
                        {groupsEnabled && (
                          <td>
                            <span className="pill brand">{t('ep.pay.individual')}</span>
                          </td>
                        )}
                        <td className="small">{it.note || '—'}</td>
                        <td className="r amt c-end">{money(it.amount)}</td>
                      </tr>
                    ) : (
                      <tr
                        key={`b${it.batch_id}`}
                        className="click"
                        onClick={() => setDetail({ kind: 'batch', id: it.batch_id })}
                      >
                        <td className="c-main">
                          <div className="person">
                            <GroupAvatar color={it.group.color} size="sm" />
                            <div style={{ minWidth: 0 }}>
                              <div className="nm">
                                {it.group.name}{' '}
                                <span className="muted" style={{ fontWeight: 500 }}>
                                  · {t('ep.pay.people', { count: it.people_count })}
                                </span>
                              </div>
                              <div className="m-meta">
                                {relDate(it.date)} · {t('ep.pay.groupPayout')}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>{relDate(it.date)}</td>
                        {groupsEnabled && (
                          <td>
                            <span className="pill violet">{t('ep.pay.group')}</span>
                          </td>
                        )}
                        <td className="small">{it.note || '—'}</td>
                        <td className="r amt c-end">{money(it.amount)}</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      {filtering && (
        <FiltersModal
          initial={filters}
          onApply={(f) => {
            setFilters(f)
            setFiltering(false)
          }}
          onClose={() => setFiltering(false)}
        />
      )}
      {paying && <PayModal start={paying} onClose={() => setPaying(null)} />}
      {detail?.kind === 'payment' && (
        <PaymentDetailModal id={detail.id} onClose={() => setDetail(null)} />
      )}
      {detail?.kind === 'batch' && (
        <BatchDetailModal id={detail.id} onClose={() => setDetail(null)} />
      )}
    </div>
  )
}

const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/
/** What an amount field may hold while typing: digits, then at most one "." and 2 decimals. */
const AMOUNT_TYPING = /^\d{0,10}(\.\d{0,2})?$/

/**
 * "Filter payments" (design: openPayFilters). The employee profile uses it without the
 * "includes" people picker (`withPeople={false}`): it is one person's payments already.
 */
export function FiltersModal({
  initial,
  onApply,
  onClose,
  withPeople = true,
}: {
  initial: Filters
  onApply: (f: Filters) => void
  onClose: () => void
  withPeople?: boolean
}) {
  const { t } = useTranslation()
  const toastError = useErrorToast()
  const today = todayIso()
  const [f, setF] = useState(initial)

  // Amount fields take numbers only: anything else typed or pasted is ignored
  // (commas and spaces in a pasted "1,000" are dropped).
  const setAmount = (key: 'min' | 'max', raw: string) => {
    const value = raw.replace(/[,\s]/g, '')
    if (AMOUNT_TYPING.test(value)) setF({ ...f, [key]: value })
  }

  const apply = () => {
    const next = { ...f, min: f.min.trim(), max: f.max.trim() }
    if (next.from && next.to && next.from > next.to) return toastError(t('ep.pay.fromBeforeTo'))
    if ((next.min && !AMOUNT.test(next.min)) || (next.max && !AMOUNT.test(next.max)))
      return toastError(t('ep.pay.invalidAmount'))
    onApply(next)
  }

  return (
    <Modal
      title={t('ep.pay.filterTitle')}
      size="tall"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={() => onApply(NO_FILTERS)}>
            {t('ep.pay.clearAll')}
          </button>
          <button type="button" className="btn primary" onClick={apply}>
            <Icon name="check" size={16} />
            {t('ep.pay.apply')}
          </button>
        </>
      }
    >
      <div className="form-section" style={{ marginTop: 0 }}>
        <h4>
          <Icon name="calendar" size={15} />
          {t('ep.pay.dateRange')}
        </h4>
        <div className="form-grid pair">
          <div className="field">
            <label htmlFor="pf-from">{t('ep.pay.from')}</label>
            <input
              className="input"
              type="date"
              id="pf-from"
              max={today}
              value={f.from}
              onChange={(e) => setF({ ...f, from: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="pf-to">{t('ep.pay.to')}</label>
            <input
              className="input"
              type="date"
              id="pf-to"
              max={today}
              value={f.to}
              onChange={(e) => setF({ ...f, to: e.target.value })}
            />
          </div>
        </div>
      </div>
      <div className="form-section">
        <h4>
          <Icon name="coins" size={15} />
          {t('ep.pay.amountRange')}
        </h4>
        <div className="form-grid pair">
          <div className="field">
            <label htmlFor="pf-min">{t('ep.pay.minimum')}</label>
            <div className="input-group">
              <span className="pre">₹</span>
              <input
                className="input"
                id="pf-min"
                inputMode="decimal"
                placeholder="0"
                value={f.min}
                onChange={(e) => setAmount('min', e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="pf-max">{t('ep.pay.maximum')}</label>
            <div className="input-group">
              <span className="pre">₹</span>
              <input
                className="input"
                id="pf-max"
                inputMode="decimal"
                placeholder={t('ep.pay.any')}
                value={f.max}
                onChange={(e) => setAmount('max', e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>
      {withPeople && <IncludesSection f={f} setF={setF} />}
    </Modal>
  )
}

/** The filter's "Includes" section: pick employees to show payments for. */
function IncludesSection({ f, setF }: { f: Filters; setF: (f: Filters) => void }) {
  const { t } = useTranslation()
  const groupsEnabled = useGroupsEnabled()
  const [q, setQ] = useState('')
  const people = useEmployees({ pageSize: 100 }).data?.items ?? []
  const shown = people.filter((e) => e.name.toLowerCase().includes(q.trim().toLowerCase()))
  const isOn = (id: number) => f.emps.some((e) => e.id === id)
  return (
    <div className="form-section">
      <h4>
        <Icon name="users" size={15} />
        {t('ep.pay.includes')}
      </h4>
      <div className="picker">
        <div className="search">
          <Icon name="search" size={16} />
          <input
            className="input"
            placeholder={t('ep.pay.searchEmployees')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div
          className="member-pick"
          style={{ border: 0, borderRadius: 0, maxHeight: 220 }}
        >
          {shown.map((e) => (
            <label key={e.id}>
              <input
                type="checkbox"
                className="cb"
                checked={isOn(e.id)}
                onChange={(ev) =>
                  setF({
                    ...f,
                    emps: ev.target.checked
                      ? [...f.emps, { id: e.id, name: e.name }]
                      : f.emps.filter((x) => x.id !== e.id),
                  })
                }
              />
              <Avatar name={e.name} size="sm" />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{e.name}</b>
                {groupsEnabled && (
                  <span className="small muted" style={{ display: 'block' }}>
                    {e.effective_terms.group?.name ?? t('ep.noGroup')}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="hint">{t('ep.pay.includesHint')}</div>
    </div>
  )
}
