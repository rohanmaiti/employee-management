import { useTranslation } from 'react-i18next'

import { Icon } from '@/features/employer/ui/icon'
import { useErrorToast } from '@/features/employer/ui/panel'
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
  const toastError = useErrorToast()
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
                if (again?.status === 'skipped') toastError(text(again))
              },
              onError: () => toastError(t('common.saveError')),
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

type ShareProps = {
  url: string
  tapped?: boolean
  onTap?: () => void
  compact?: boolean
  /** Filled in the channel's colour: the one main action on a screen. Outlined otherwise. */
  solid?: boolean
  /** A small text link ("WhatsApp", "SMS") instead of a button: on a payment opened later,
   *  where Close is the main action. Its accessible name stays the full sentence. */
  quiet?: boolean
  /** The receipt already went out: "Send again …", so it reads as a repeat. */
  again?: boolean
  label?: string
}

const SHARE = {
  wa: { icon: 'chat', full: 'wa', done: 'waSent', short: 'waShort', again: 'waAgain' },
  sms: { icon: 'sms', full: 'sms', done: 'smsSent', short: 'smsShort', again: 'smsAgain' },
} as const

function ShareButton({
  kind,
  url,
  tapped,
  onTap,
  compact,
  solid,
  quiet,
  again,
  label,
}: ShareProps & { kind: 'wa' | 'sms' }) {
  const { t } = useTranslation()
  const k = SHARE[kind]
  const text = tapped
    ? t(compact ? 'ep.receipt.waSentShort' : `ep.receipt.${k.done}`)
    : t(`ep.receipt.${compact ? k.short : again ? k.again : k.full}`)
  const size = compact ? 'sm' : solid ? '' : 'block'
  if (quiet) {
    return (
      <a
        className={`share-link ${kind}`}
        href={url}
        {...(kind === 'wa' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        onClick={onTap}
        aria-label={label ?? t(`ep.receipt.${again ? k.again : k.full}`)}
      >
        <Icon name={k.icon} size={14} />
        {t(`ep.receipt.${k.short}`)}
      </a>
    )
  }
  return (
    <a
      className={`btn ${kind} ${size} ${solid ? 'solid' : ''} ${tapped ? 'tapped' : ''}`}
      href={url}
      // wa.me is a web page; sms: hands straight to the phone's Messages app.
      {...(kind === 'wa' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      onClick={onTap}
      aria-label={label}
    >
      <Icon name={tapped ? 'check' : k.icon} size={compact ? 14 : 16} />
      {text}
    </a>
  )
}

/** Opens the employer's own WhatsApp with the receipt typed in. */
export function WhatsAppButton(props: ShareProps) {
  return <ShareButton kind="wa" {...props} />
}

/** Opens the phone's Messages app with the receipt typed in; sent on the employer's SIM. */
export function SmsButton(props: ShareProps) {
  return <ShareButton kind="sms" {...props} />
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
  const toastError = useErrorToast()
  const resend = useResendReceipt()
  if (emailOf(notifications)?.status !== 'failed') return null
  return (
    <button
      type="button"
      className="btn sm"
      disabled={resend.isPending}
      onClick={(e) => {
        e.stopPropagation()
        resend.mutate(paymentId, { onError: () => toastError(t('common.saveError')) })
      }}
    >
      <Icon name="refresh" size={13} />
      {t('ep.receipt.resend')}
    </button>
  )
}
