import { useTranslation } from 'react-i18next'

import { Icon } from '@/features/employer/ui/icon'
import { useToast } from '@/features/employer/ui/panel'
import { useResendReceipt, type Notification } from '@/features/payments/api'

/** The server's English reasons, as translation keys. */
const REASONS: Record<string, string> = {
  'No email on file': 'ep.receipt.noEmail',
  'Email is not set up on the server': 'ep.receipt.notSetUp',
}

function useReceiptText() {
  const { t } = useTranslation()
  return (n: Notification | undefined, email?: string | null) => {
    if (!n) return t('ep.receipt.none')
    if (n.status === 'pending') return t('ep.receipt.sending')
    if (n.status === 'sent')
      return email ? t('ep.receipt.sentTo', { email }) : t('ep.receipt.sent')
    if (n.status === 'failed') return t('ep.receipt.failed')
    return t(REASONS[n.error ?? ''] ?? 'ep.receipt.skipped')
  }
}

const emailOf = (list: Notification[] | undefined) => list?.find((n) => n.channel === 'email')

/** Worth a Resend: it failed, or was skipped for a reason that may since be fixed. */
const canResend = (n: Notification | undefined) =>
  !!n && (n.status === 'failed' || n.status === 'skipped')

const TONE = { pending: 'slate', sent: 'green', failed: 'red', skipped: 'slate' } as const
const ICON = { pending: 'clock', sent: 'check', failed: 'alert', skipped: 'mail' } as const

/** "Receipt emailed to …" with a Resend button when it did not go out. */
export function EmailReceipt({
  paymentId,
  notifications,
  email,
}: {
  paymentId: number
  notifications: Notification[] | undefined
  email?: string | null
}) {
  const { t } = useTranslation()
  const text = useReceiptText()
  const toast = useToast()
  const resend = useResendReceipt()
  const n = emailOf(notifications)
  const status = n?.status ?? 'skipped'
  return (
    <div className={`receipt-line t-${TONE[status]}`}>
      <Icon name={ICON[status]} size={16} />
      <span className="grow">{text(n, email)}</span>
      {canResend(n) && (
        <button
          type="button"
          className="btn sm"
          disabled={resend.isPending}
          onClick={() =>
            resend.mutate(paymentId, {
              onSuccess: (rows) => {
                const again = emailOf(rows)
                if (again?.status === 'skipped') toast(text(again))
              },
              onError: () => toast(t('common.saveError')),
            })
          }
        >
          <Icon name="refresh" size={14} />
          {t('ep.receipt.resend')}
        </button>
      )}
    </div>
  )
}

/** A small status mark for list rows. */
export function ReceiptMark({ notifications }: { notifications: Notification[] | undefined }) {
  const text = useReceiptText()
  const n = emailOf(notifications)
  if (!n) return null
  return (
    <span className={`receipt-mark t-${TONE[n.status]}`} title={text(n)} aria-label={text(n)}>
      <Icon name={n.status === 'sent' ? 'mail' : ICON[n.status]} size={13} />
    </span>
  )
}

/** Opens the employer's own WhatsApp with the receipt typed in. */
export function WhatsAppButton({
  url,
  tapped,
  onTap,
  compact,
  label,
}: {
  url: string
  tapped?: boolean
  onTap?: () => void
  compact?: boolean
  label?: string
}) {
  const { t } = useTranslation()
  return (
    <a
      className={`btn wa ${compact ? 'sm' : 'block'} ${tapped ? 'tapped' : ''}`}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onTap}
      aria-label={label}
    >
      <Icon name={tapped ? 'check' : 'chat'} size={compact ? 14 : 16} />
      {compact
        ? tapped
          ? t('ep.receipt.waSentShort')
          : t('ep.receipt.waShort')
        : tapped
          ? t('ep.receipt.waSent')
          : t('ep.receipt.wa')}
    </a>
  )
}

/** A compact Resend for list rows; shown only when the email failed. */
export function RowResend({
  paymentId,
  notifications,
}: {
  paymentId: number
  notifications: Notification[] | undefined
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const resend = useResendReceipt()
  if (emailOf(notifications)?.status !== 'failed') return null
  return (
    <button
      type="button"
      className="btn sm"
      disabled={resend.isPending}
      onClick={(e) => {
        e.stopPropagation()
        resend.mutate(paymentId, { onError: () => toast(t('common.saveError')) })
      }}
    >
      <Icon name="refresh" size={13} />
      {t('ep.receipt.resend')}
    </button>
  )
}
