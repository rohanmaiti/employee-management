import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useGroupsEnabled } from '@/features/auth/use-me'
import { Icon } from '@/features/employer/ui/icon'
import { LoadError, Loading } from '@/features/employer/ui/shared'
import {
  EMPLOYEE_PAGE_SIZE,
  useEmployeePayments,
  type RangeFilters,
} from '@/features/payments/api'
import { PaymentDetailModal } from '@/features/payments/detail-modals'
import { ReceiptMark, RowResend } from '@/features/payments/receipts'
import { FiltersModal } from '@/features/payments/payments-page'
import { money, niceDate, shortDate } from '@/lib/format'

const NONE: RangeFilters = { from: '', to: '', min: '', max: '' }

/**
 * The profile's payments card (design: empPayListHTML): a filter button in the header,
 * the (filtered) total under the title, 5 per page.
 */
export function EmployeePaymentsCard({ employmentId, paidTotal }: { employmentId: number; paidTotal: string }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  // With groups off, every payment is an individual one: no "type" to show (past group
  // payouts still say which group they came from).
  const groupsEnabled = useGroupsEnabled()
  const [f, setF] = useState<RangeFilters>(NONE)
  const [filtering, setFiltering] = useState(false)
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState<number | null>(null)
  const query = useEmployeePayments(employmentId, f, page)
  const data = query.data
  const filtered = Boolean(f.from || f.to || f.min || f.max)
  const nf = (f.from || f.to ? 1 : 0) + (f.min || f.max ? 1 : 0)
  const apply = (next: RangeFilters) => {
    setF(next)
    setPage(1)
  }
  const clear = () => apply(NONE)

  const chips: [string, string, () => void][] = []
  if (f.from || f.to)
    chips.push([
      'date',
      `${f.from ? shortDate(f.from, lng) : t('ep.pay.chipStart')} – ${f.to ? shortDate(f.to, lng) : t('ep.today')}`,
      () => apply({ ...f, from: '', to: '' }),
    ])
  if (f.min || f.max)
    chips.push([
      'amt',
      `${money(f.min || 0)} – ${f.max ? money(f.max) : t('ep.pay.anyAmount')}`,
      () => apply({ ...f, min: '', max: '' }),
    ])

  // "₹200 paid in total (3 payments)", following the filters once the list has loaded.
  const totalLine = data
    ? t('ep.pay.paidInTotalCount', {
        amount: money(filtered ? data.total_amount : paidTotal),
        count: data.total,
      })
    : t('ep.pay.paidInTotal', { amount: money(paidTotal) })
  const pages = data ? Math.max(1, Math.ceil(data.total / EMPLOYEE_PAGE_SIZE)) : 1
  const first = (page - 1) * EMPLOYEE_PAGE_SIZE

  return (
    <section className="card pay-card">
      <div className="card-head">
        <div style={{ minWidth: 0 }}>
          <h2>{t('employer.nav.payments')}</h2>
          <p>{totalLine}</p>
        </div>
        <button type="button" className="btn sm" onClick={() => setFiltering(true)}>
          <Icon name="filter" size={14} />
          {t('ep.pay.filters')}
          {nf > 0 && (
            <span className="pill brand" style={{ height: 18, padding: '0 6px' }}>
              {nf}
            </span>
          )}
        </button>
      </div>
      {chips.length > 0 && (
        <div className="chips" style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)' }}>
          {chips.map(([k, label, remove]) => (
            <button
              key={k}
              type="button"
              className="chip on"
              onClick={remove}
              aria-label={t('ep.pay.removeFilter', { label })}
            >
              {label} <Icon name="x" size={13} />
            </button>
          ))}
          <button type="button" className="chip" onClick={clear}>
            {t('ep.pay.clearAll')}
          </button>
        </div>
      )}
      {query.isError ? (
        <LoadError />
      ) : !data ? (
        <Loading />
      ) : data.total_count_unfiltered === 0 ? (
        <div className="empty">
          <Icon name="wallet" size={28} />
          <div>{t('ep.pay.noPaymentsYet')}</div>
        </div>
      ) : data.total === 0 ? (
        <div className="empty">
          <Icon name="search" size={28} />
          <div>{t('ep.pay.noMatchFilters')}</div>
          <button type="button" className="btn sm" style={{ marginTop: 10 }} onClick={clear}>
            {t('ep.pay.clearFilters')}
          </button>
        </div>
      ) : (
        <>
          <div className="m-head">
            <span>{t('ep.pay.date')}</span>
            <span>{t('ep.pay.amount')}</span>
          </div>
          <div className="table-wrap">
            <table className="table list-m">
              <thead>
                <tr>
                  <th>{t('ep.pay.date')}</th>
                  {groupsEnabled && <th>{t('ep.pay.type')}</th>}
                  <th>{t('ep.pay.note')}</th>
                  <th className="r">{t('ep.pay.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => {
                  const type = p.batch
                    ? t('ep.pay.groupOf', { name: p.batch.group_name })
                    : groupsEnabled
                      ? t('ep.pay.individual')
                      : null
                  return (
                    <tr key={p.id} className="click" onClick={() => setDetail(p.id)}>
                      <td className="c-main">
                        <b>{niceDate(p.date, lng)}</b>
                        <ReceiptMark notifications={p.notifications} />
                        <RowResend paymentId={p.id} notifications={p.notifications} />
                        {(type || p.note) && (
                          <div className="m-meta">{[type, p.note].filter(Boolean).join(' · ')}</div>
                        )}
                      </td>
                      {groupsEnabled && (
                        <td>
                          <span className={`pill ${p.batch ? 'violet' : 'brand'}`}>{type}</span>
                        </td>
                      )}
                      <td className="small">{p.note || '—'}</td>
                      <td className="r amt c-end">{money(p.amount)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="pager">
              <span>
                {t('ep.pay.pageRange', {
                  from: first + 1,
                  to: Math.min(first + EMPLOYEE_PAGE_SIZE, data.total),
                  total: data.total,
                })}
              </span>
              <div className="pg">
                <button type="button" className="icon-btn bordered" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} aria-label={t('ep.pay.prevPage')}>
                  <Icon name="left" size={16} />
                </button>
                <span>{t('ep.pay.pageOf', { page, pages })}</span>
                <button type="button" className="icon-btn bordered" onClick={() => setPage((p) => p + 1)} disabled={page >= pages} aria-label={t('ep.pay.nextPage')}>
                  <Icon name="right" size={16} />
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {detail !== null && <PaymentDetailModal id={detail} onClose={() => setDetail(null)} />}
      {filtering && (
        <FiltersModal
          withPeople={false}
          initial={{ ...f, emps: [] }}
          onApply={({ from, to, min, max }) => {
            apply({ from, to, min, max })
            setFiltering(false)
          }}
          onClose={() => setFiltering(false)}
        />
      )}
    </section>
  )
}
