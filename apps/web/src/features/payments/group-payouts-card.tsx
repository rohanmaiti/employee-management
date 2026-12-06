import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from '@/features/employer/ui/icon'
import { LoadError, Loading } from '@/features/employer/ui/shared'
import { useGroupPayouts } from '@/features/payments/api'
import { BatchDetailModal } from '@/features/payments/detail-modals'
import { money, niceDate } from '@/lib/format'

/** The group page's payouts list; a row opens the batch detail. */
export function GroupPayoutsCard({ groupId }: { groupId: number }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const query = useGroupPayouts(groupId)
  const [detail, setDetail] = useState<number | null>(null)
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{t('ep.grp.payouts')}</h2>
          <p>{t('ep.grp.payoutsSub')}</p>
        </div>
      </div>
      {query.isError ? (
        <LoadError />
      ) : !query.data ? (
        <Loading />
      ) : query.data.length ? (
        query.data.map((b) => (
          <div
            key={b.batch_id}
            className="list-row click"
            role="button"
            tabIndex={0}
            onClick={() => setDetail(b.batch_id)}
            onKeyDown={(e) => e.key === 'Enter' && setDetail(b.batch_id)}
          >
            <div className="avatar sm" style={{ background: 'var(--violet-50)', color: 'var(--violet)' }}>
              <Icon name="cash" size={14} />
            </div>
            <div className="grow">
              <b>{niceDate(b.date, lng)}</b>
              <div className="small muted">
                {t('ep.pay.employeesCount', { count: b.employee_count })}
                {b.note ? ` · ${b.note}` : ''}
              </div>
            </div>
            <span className="amt">{money(b.total)}</span>
          </div>
        ))
      ) : (
        <div className="empty" style={{ padding: 28 }}>
          {t('ep.grp.noPayouts')}
        </div>
      )}
      {detail !== null && <BatchDetailModal id={detail} onClose={() => setDetail(null)} />}
    </section>
  )
}
