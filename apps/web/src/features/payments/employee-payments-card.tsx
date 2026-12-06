import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from '@/features/employer/ui/icon'
import { LoadError, Loading } from '@/features/employer/ui/shared'
import {
  EMPLOYEE_PAGE_SIZE,
  useEmployeePayments,
  type RangeFilters,
} from '@/features/payments/api'
import { PaymentDetailModal } from '@/features/payments/detail-modals'
import { ReceiptMark, RowResend } from '@/features/payments/receipts'
import { money, niceDate, todayIso } from '@/lib/format'

const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/
const NONE: RangeFilters = { from: '', to: '', min: '', max: '' }

/** The profile's payments card (design: empPayListHTML): filters, total row, 5 per page. */
export function EmployeePaymentsCard({ employmentId, paidTotal }: { employmentId: number; paidTotal: string }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const today = todayIso()
  const [f, setF] = useState<RangeFilters>(NONE)
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState<number | null>(null)
  // Half-typed amounts ("12.") don't filter until they read as money.
  const applied: RangeFilters = {
    ...f,
    min: AMOUNT.test(f.min.trim()) ? f.min : '',
    max: AMOUNT.test(f.max.trim()) ? f.max : '',
  }
  const query = useEmployeePayments(employmentId, applied, page)
  const data = query.data
  const filtered = Boolean(f.from || f.to || f.min || f.max)
  const set = (k: keyof RangeFilters, v: string) => {
    setF((s) => ({ ...s, [k]: v }))
    setPage(1)
  }
  const clear = () => {
    setF(NONE)
    setPage(1)
  }
  const pages = data ? Math.max(1, Math.ceil(data.total / EMPLOYEE_PAGE_SIZE)) : 1
  const first = (page - 1) * EMPLOYEE_PAGE_SIZE

  return (
    <section className="card flat-m">
      <div className="card-head">
        <div>
          <h2>{t('employer.nav.payments')}</h2>
          <p>{t('ep.pay.paidInTotal', { amount: money(paidTotal) })}</p>
        </div>
        {filtered && (
          <button type="button" className="btn sm ghost" onClick={clear}>
            <Icon name="x" size={14} />
            {t('ep.pay.clearFilters')}
          </button>
        )}
      </div>
      <div className="filter-grid">
        <div className="field">
          <label htmlFor="ep-from">{t('ep.pay.from')}</label>
          <input className="input" type="date" id="ep-from" max={today} value={f.from} onChange={(e) => set('from', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ep-to">{t('ep.pay.to')}</label>
          <input className="input" type="date" id="ep-to" max={today} value={f.to} onChange={(e) => set('to', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ep-min">{t('ep.pay.minAmount')}</label>
          <div className="input-group">
            <span className="pre">₹</span>
            <input className="input" id="ep-min" inputMode="decimal" placeholder="0" value={f.min} onChange={(e) => set('min', e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="ep-max">{t('ep.pay.maxAmount')}</label>
          <div className="input-group">
            <span className="pre">₹</span>
            <input className="input" id="ep-max" inputMode="decimal" placeholder={t('ep.pay.any')} value={f.max} onChange={(e) => set('max', e.target.value)} />
          </div>
        </div>
      </div>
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
                  <th>{t('ep.pay.type')}</th>
                  <th>{t('ep.pay.note')}</th>
                  <th className="r">{t('ep.pay.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => {
                  const type = p.batch ? t('ep.pay.groupOf', { name: p.batch.group_name }) : t('ep.pay.individual')
                  return (
                    <tr key={p.id} className="click" onClick={() => setDetail(p.id)}>
                      <td className="c-main">
                        <b>{niceDate(p.date, lng)}</b>
                        <ReceiptMark notifications={p.notifications} />
                        <RowResend paymentId={p.id} notifications={p.notifications} />
                        <div className="m-meta">
                          {type}
                          {p.note ? ` · ${p.note}` : ''}
                        </div>
                      </td>
                      <td>
                        <span className={`pill ${p.batch ? 'violet' : 'brand'}`}>{type}</span>
                      </td>
                      <td className="small">{p.note || '—'}</td>
                      <td className="r amt c-end">{money(p.amount)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="tfoot-total">
            <span>
              {t('ep.pay.total')}{' '}
              <span className="muted" style={{ fontWeight: 550 }}>
                ·{' '}
                {data.total !== data.total_count_unfiltered
                  ? t('ep.pay.shownOf', { shown: data.total, count: data.total_count_unfiltered })
                  : t('ep.pay.paymentsCount', { count: data.total })}
              </span>
            </span>
            <span className="amt">{money(data.total_amount)}</span>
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
    </section>
  )
}
