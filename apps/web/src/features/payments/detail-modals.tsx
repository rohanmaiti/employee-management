import { useTranslation } from 'react-i18next'

import { useGroupsEnabled } from '@/features/auth/use-me'
import { Icon } from '@/features/employer/ui/icon'
import { Modal } from '@/features/employer/ui/modal'
import { Avatar, LoadError, Loading } from '@/features/employer/ui/shared'
import { useBatchDetail, usePaymentDetail, type Notification } from '@/features/payments/api'
import {
  EmailReceipt,
  ReceiptMark,
  RowResend,
  SmsButton,
  WhatsAppButton,
} from '@/features/payments/receipts'
import { formatPhone, money, niceDate } from '@/lib/format'

/** True once the receipt email has gone out: the employee already has it. */
const receiptSent = (list: Notification[] | undefined) =>
  list?.some((n) => n.channel === 'email' && n.status === 'sent') ?? false

/** Close is the filled button: on a past payment, closing is the expected next step. */
function CloseFoot({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" className="btn primary" onClick={onClose}>
      {t('ep.close')}
    </button>
  )
}

/** One payment (design: openPaymentDetail). Payments are final: only the receipt can be sent again. */
export function PaymentDetailModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const groupsEnabled = useGroupsEnabled()
  const query = usePaymentDetail(id)
  const p = query.data
  return (
    <Modal
      size="sm"
      title={t('ep.pay.payment')}
      sub={p ? `#${p.id} · ${niceDate(p.date, lng)}` : undefined}
      onClose={onClose}
      foot={<CloseFoot onClose={onClose} />}
    >
      {query.isError ? (
        <LoadError />
      ) : !p ? (
        <Loading />
      ) : (
        <>
          <div className="person">
            <Avatar name={p.employment.name} />
            <div>
              <div className="nm">{p.employment.name}</div>
              <div className="meta">{formatPhone(p.employment.phone)}</div>
            </div>
          </div>
          <dl className="summary">
            {(p.batch || groupsEnabled) && (
              <>
                <dt>{t('ep.pay.type')}</dt>
                <dd>
                  {p.batch ? t('ep.pay.groupOf', { name: p.batch.group_name }) : t('ep.pay.individual')}
                </dd>
              </>
            )}
            <dt>{t('ep.pay.method')}</dt>
            <dd>{t('ep.pay.cash')}</dd>
            <dt>{t('ep.pay.date')}</dt>
            <dd>{niceDate(p.date, lng)}</dd>
            {p.note && (
              <>
                <dt>{t('ep.pay.note')}</dt>
                <dd>{p.note}</dd>
              </>
            )}
            <div className="total">
              <span>{t('ep.pay.amount')}</span>
              <b>{money(p.amount)}</b>
            </div>
          </dl>
          <div className="receipt-block" style={{ marginTop: 16 }}>
            <h4>{t('ep.receipt.title')}</h4>
            {/* Sending again is possible but not encouraged: small text links right under the
                heading, away from the footer, so Close stays the obvious next tap. */}
            <div className="share-links">
              <span>
                {t(receiptSent(p.notifications) ? 'ep.receipt.sendAgainLead' : 'ep.receipt.sendLead')}
              </span>
              {p.whatsapp_url && (
                <WhatsAppButton quiet again={receiptSent(p.notifications)} url={p.whatsapp_url} />
              )}
              <SmsButton quiet again={receiptSent(p.notifications)} url={p.sms_url} />
            </div>
            <EmailReceipt paymentId={p.id} notifications={p.notifications} />
            {receiptSent(p.notifications) && (
              <p className="receipt-hint">{t('ep.receipt.alreadySent')}</p>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}

/** One group payout and each member's share (design: openBatchDetail). */
export function BatchDetailModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const query = useBatchDetail(id)
  const b = query.data
  return (
    <Modal
      title={b ? t('ep.pay.batchTitle', { name: b.group.name }) : t('ep.pay.groupPayout')}
      sub={
        b
          ? [niceDate(b.date, lng), t('ep.pay.cash'), b.note].filter(Boolean).join(' · ')
          : undefined
      }
      onClose={onClose}
      foot={<CloseFoot onClose={onClose} />}
    >
      {query.isError ? (
        <LoadError />
      ) : !b ? (
        <Loading />
      ) : (
        <>
          <div className="c-list" style={{ marginTop: 0 }}>
            {b.items.map((m) => (
              <div className="list-row" key={m.payment_id}>
                <Avatar name={m.name} size="sm" />
                <div className="grow">
                  <b>{m.name}</b>
                  <ReceiptMark notifications={m.notifications} />
                </div>
                <RowResend paymentId={m.payment_id} notifications={m.notifications} />
                <span className="amt">{money(m.amount)}</span>
              </div>
            ))}
          </div>
          <dl className="summary">
            <div className="total">
              <span>{t('ep.pay.totalPaid')}</span>
              <b>{money(b.total)}</b>
            </div>
          </dl>
        </>
      )}
    </Modal>
  )
}

/** The group avatar used in payment lists: the group's colour with a layers icon. */
export function GroupAvatar({ color, size }: { color: string; size?: 'sm' }) {
  return (
    <div className={`avatar ${size ?? ''}`} style={{ background: color, color: '#fff' }}>
      <Icon name="layers" size={size === 'sm' ? 14 : 16} />
    </div>
  )
}
