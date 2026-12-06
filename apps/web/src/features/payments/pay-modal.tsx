import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useGroupsEnabled } from '@/features/auth/use-me'
import { useEmployee, useEmployees, type Employment } from '@/features/employees/api'
import { dueTone, revealFirstError, useDueText } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { Modal } from '@/features/employer/ui/modal'
import { useErrorToast } from '@/features/employer/ui/panel'
import { Avatar, BalanceTag } from '@/features/employer/ui/shared'
import { useGroup, useGroups } from '@/features/groups/api'
import { GroupAvatar } from '@/features/payments/detail-modals'
import {
  newIdempotencyKey,
  useBatchDetail,
  usePay,
  usePayBatch,
  usePaymentDetail,
  type BatchSaved,
  type PaymentSaved,
} from '@/features/payments/api'
import { EmailReceipt, ReceiptMark, SmsButton, WhatsAppButton } from '@/features/payments/receipts'
import { formatPhone, longDate, money, niceDate, todayIso } from '@/lib/format'

export interface PayStart {
  mode?: 'individual' | 'group'
  employmentId?: number
  groupId?: number
}

type Mode = 'individual' | 'group'

const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/
const QUICK = [500, 1000, 2000]

/** A typed amount as a number: 0 when blank or not a valid money amount. */
function amountOf(value: string): number {
  const v = value.trim()
  return AMOUNT.test(v) ? Number(v) : 0
}
const invalid = (value: string) => value.trim() !== '' && !AMOUNT.test(value.trim())
/** The prefill for a balance: the due when positive, else blank. */
const prefill = (balance: number | string | undefined) =>
  Number(balance) > 0.004 ? String(Number(balance)) : ''
const isMobile = () => window.matchMedia('(max-width:720px)').matches

/**
 * "Pay now" (design: openPaymentModal / renderPM). One employee or a group payout,
 * then a review step, then Confirm. Payments are final once saved.
 */
export function PayModal({ start, onClose }: { start: PayStart; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const toastError = useErrorToast()
  const dueText = useDueText()
  const today = todayIso()
  const groupsEnabled = useGroupsEnabled()

  const [mode, setMode] = useState<Mode>(
    groupsEnabled && (start.groupId || start.mode === 'group') ? 'group' : 'individual',
  )
  const [step, setStep] = useState<'form' | 'review'>('form')
  // After Confirm: the saved payment, shown with its receipt options.
  const [done, setDone] = useState<
    { kind: 'one'; saved: PaymentSaved; name: string; email: string | null } | { kind: 'group'; saved: BatchSaved; name: string } | null
  >(null)
  const [note, setNote] = useState('')
  // One key per form: a retried or double-tapped Confirm pays once.
  const [key] = useState(newIdempotencyKey)

  // Individual. `amount` is null until typed, so the field shows the due as a prefill.
  const [employmentId, setEmploymentId] = useState<number | null>(start.employmentId ?? null)
  const [q, setQ] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  const [amountErr, setAmountErr] = useState(false)
  const picked = useEmployee(employmentId ?? Number.NaN).data ?? null
  const list = useEmployees({ status: 'active', search: q.trim(), pageSize: 100 })

  // Group. Rows not yet touched use their default: ticked with the due if it is positive.
  const groups = useGroups().data ?? []
  const [groupId, setGroupId] = useState<number | null>(start.groupId ?? null)
  const gid = groupId ?? groups[0]?.id ?? null
  const group = useGroup(gid ?? Number.NaN).data ?? null
  const members = group?.members ?? []
  const [gAmt, setGAmt] = useState<Record<number, string>>({})
  const [gInc, setGInc] = useState<Record<number, boolean>>({})

  const pay = usePay()
  const payBatch = usePayBatch()
  const busy = pay.isPending || payBatch.isPending

  const balance = Number(picked?.balance ?? 0)
  const amountText = amount ?? prefill(picked?.balance)
  const memberAmt = (m: (typeof members)[number]) => gAmt[m.employment_id] ?? prefill(m.balance)
  const memberInc = (m: (typeof members)[number]) =>
    gInc[m.employment_id] ?? Number(m.balance) > 0.004
  const included = members.filter((m) => memberInc(m) && amountOf(memberAmt(m)) > 0)
  const total =
    mode === 'individual'
      ? amountOf(amountText)
      : included.reduce((s, m) => s + amountOf(memberAmt(m)), 0)

  const pickEmployee = (e: Employment) => {
    setEmploymentId(e.id)
    setAmount(null)
    setAmountErr(false)
    if (!isMobile()) setTimeout(() => document.getElementById('pm-amt')?.focus(), 0)
  }
  const changeEmployee = () => {
    setEmploymentId(null)
    setAmount(null)
  }
  const chooseGroup = (id: number) => {
    setGroupId(id)
    setGAmt({})
    setGInc({})
  }

  const review = () => {
    if (mode === 'individual') {
      if (!picked) return toastError(t('ep.pay.chooseEmp'))
      if (!(amountOf(amountText) > 0)) {
        setAmountErr(true)
        revealFirstError()
        return toastError(t('ep.pay.enterAmount'))
      }
    } else {
      if (members.some((m) => memberInc(m) && invalid(memberAmt(m))))
        return toastError(t('ep.pay.invalidAmount'))
      if (!(total > 0)) return toastError(t('ep.pay.selectOne'))
    }
    setStep('review')
  }

  const confirm = () => {
    const onError = () => toastError(t('common.saveError'))
    if (mode === 'individual' && picked) {
      pay.mutate(
        {
          key,
          body: { employment_id: picked.id, amount: amountText.trim(), note, method: 'cash' },
        },
        {
          onSuccess: (saved) =>
            setDone({ kind: 'one', saved, name: picked.name, email: picked.email ?? null }),
          onError,
        },
      )
    } else if (mode === 'group' && group) {
      payBatch.mutate(
        {
          key,
          body: {
            group_id: group.id,
            note,
            method: 'cash',
            items: included.map((m) => ({
              employment_id: m.employment_id,
              amount: memberAmt(m).trim(),
            })),
          },
        },
        {
          onSuccess: (saved) => setDone({ kind: 'group', saved, name: group.name }),
          onError,
        },
      )
    }
  }

  const method = (
    <div className="form-section">
      <h4>
        <Icon name="cash" size={15} />
        {t('ep.pay.method')}
      </h4>
      <div className="method">
        <label className="on">
          <input type="radio" checked readOnly name="pm-m" />
          {t('ep.pay.cash')}
        </label>
        <label className="dis" title={t('ep.pay.comingSoon')}>
          <input type="radio" disabled name="pm-m" />
          {t('ep.pay.upi')}{' '}
          <span className="pill slate" style={{ marginLeft: 'auto' }}>
            {t('ep.pay.soon')}
          </span>
        </label>
      </div>
    </div>
  )

  const noteField = (placeholder: string) => (
    <div className="field" style={mode === 'group' ? { marginTop: 16 } : undefined}>
      <label htmlFor="pm-note">
        {t('ep.pay.note')} <span className="opt">{t('ep.pay.optional')}</span>
      </label>
      <input
        className="input"
        id="pm-note"
        placeholder={placeholder}
        maxLength={200}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
    </div>
  )

  const individualForm = () => {
    const tone = dueTone(balance)
    const a = amountOf(amountText)
    const after = balance - a
    const quick: [number, string][] = [
      ...(balance > 0.004 ? [[balance, t('ep.pay.fullDue')] as [number, string]] : []),
      ...QUICK.map((v) => [v, money(v)] as [number, string]),
    ]
    return (
      <>
        <div className="field">
          <label>{t('ep.pay.employee')}</label>
          {picked ? (
            <div className="person-card">
              <Avatar name={picked.name} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{picked.name}</b>
                <div className="small muted">
                  {formatPhone(picked.phone)}
                  {groupsEnabled && <> · {picked.effective_terms.group?.name ?? t('ep.noGroup')}</>}
                </div>
              </div>
              <button type="button" className="btn sm" onClick={changeEmployee}>
                {t('ep.pay.change')}
              </button>
            </div>
          ) : employmentId !== null ? (
            <div className="person-card">{t('common.loading')}</div>
          ) : (
            <div className="picker pay-picker">
              <div className="search">
                <Icon name="search" size={16} />
                <input
                  className="input"
                  id="pm-q"
                  placeholder={t('ep.pay.searchEmp')}
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value)
                    // Keep the search box and its results above the phone keyboard as
                    // the list changes.
                    const picker = e.currentTarget.closest('.picker')
                    if (isMobile())
                      requestAnimationFrame(() => picker?.scrollIntoView?.({ block: 'start' }))
                  }}
                />
              </div>
              <div className="picker-list" role="listbox" aria-label={t('ep.pay.employee')}>
                {list.data && list.data.items.length === 0 ? (
                  <div className="empty" style={{ padding: 24 }}>
                    {t('ep.pay.noMatch')}
                  </div>
                ) : (
                  (list.data?.items ?? []).map((e) => (
                    <div
                      key={e.id}
                      className="pick-row"
                      role="option"
                      aria-selected={false}
                      tabIndex={0}
                      onClick={() => pickEmployee(e)}
                      onKeyDown={(ev) => ev.key === 'Enter' && pickEmployee(e)}
                    >
                      <span className="radio" />
                      <Avatar name={e.name} size="sm" />
                      <span className="t">
                        <b style={{ fontWeight: 600 }}>{e.name}</b>
                        {groupsEnabled && (
                          <span className="small muted" style={{ display: 'block' }}>
                            {e.effective_terms.group?.name ?? t('ep.noGroup')}
                          </span>
                        )}
                      </span>
                      <BalanceTag balance={e.balance} />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        {picked && (
          <>
            <div className={`due-box ${tone}`}>
              <div>
                <div className="dl">{tone === 'over' ? t('ep.pay.overpaid') : t('ep.pay.due')}</div>
                <div className="dv">
                  {tone === 'settled' ? t('ep.prof.allSettled') : money(Math.abs(balance))}
                </div>
              </div>
              <Icon
                name={tone === 'pending' ? 'hourglass' : tone === 'over' ? 'trend' : 'check'}
                size={22}
              />
            </div>
            <div className="form-grid" style={{ marginTop: 16 }}>
              <div className="field">
                <label htmlFor="pm-amt">{t('ep.pay.amount')}</label>
                <div className="input-group">
                  <span className="pre">₹</span>
                  <input
                    className={`input ${amountErr ? 'err' : ''}`}
                    id="pm-amt"
                    inputMode="decimal"
                    placeholder="0"
                    value={amountText}
                    onChange={(e) => {
                      setAmount(e.target.value)
                      setAmountErr(false)
                    }}
                    style={{ fontSize: 16, fontWeight: 700 }}
                  />
                </div>
                <div className="quick-amts">
                  {quick.map(([v, label]) => (
                    <button
                      key={label}
                      type="button"
                      className={`chip ${a === v ? 'on' : ''}`}
                      onClick={() => {
                        setAmount(String(v))
                        setAmountErr(false)
                      }}
                    >
                      {label}
                      {label === t('ep.pay.fullDue') && <span className="n">{money(v)}</span>}
                    </button>
                  ))}
                </div>
                {a > 0 &&
                  (after < -0.004 ? (
                    <div className="banner over" style={{ marginTop: 10 }}>
                      <Icon name="info" size={16} />
                      <div>
                        <b>{t('ep.prof.overText', { amount: money(-after) })}</b>
                        {t('ep.pay.advanceBody')}
                      </div>
                    </div>
                  ) : (
                    <div className="hint">
                      {t('ep.pay.dueAfter')}{' '}
                      {after > 0.004 ? (
                        <b style={{ color: '#b45309' }}>{money(after)}</b>
                      ) : (
                        <b style={{ color: 'var(--green)' }}>{t('ep.pay.settledAfter')}</b>
                      )}
                    </div>
                  ))}
              </div>
              {noteField(t('ep.pay.notePh'))}
            </div>
            {method}
          </>
        )}
      </>
    )
  }

  const groupForm = () => {
    if (!groups.length) return <div className="empty">{t('ep.pay.noGroups')}</div>
    return (
      <>
        <div className="field">
          <label htmlFor="pm-grp">{t('ep.pay.group')}</label>
          <select
            className="input"
            id="pm-grp"
            value={gid ?? ''}
            onChange={(e) => chooseGroup(Number(e.target.value))}
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {t('ep.pay.groupOption', { name: g.name, count: g.member_count })}
              </option>
            ))}
          </select>
          <div className="hint">{t('ep.pay.groupHint')}</div>
        </div>
        <div className="member-pick" style={{ marginTop: 14, maxHeight: 320 }}>
          {!group ? (
            <div className="empty">{t('common.loading')}</div>
          ) : members.length ? (
            members.map((m) => {
              const on = memberInc(m)
              return (
                <label key={m.employment_id} style={{ cursor: 'default' }}>
                  <input
                    type="checkbox"
                    className="cb"
                    checked={on}
                    aria-label={m.name}
                    onChange={(e) => setGInc((s) => ({ ...s, [m.employment_id]: e.target.checked }))}
                  />
                  <Avatar name={m.name} size="sm" />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b>{m.name}</b>
                    <span className="small" style={{ display: 'block' }}>
                      <BalanceTag balance={m.balance} />
                    </span>
                  </span>
                  <div className="input-group" style={{ width: 140, flex: 'none' }}>
                    <span className="pre">₹</span>
                    <input
                      className={`input ${on && invalid(memberAmt(m)) ? 'err' : ''}`}
                      inputMode="decimal"
                      aria-label={t('ep.pay.amountFor', { name: m.name })}
                      value={memberAmt(m)}
                      disabled={!on}
                      onChange={(e) => setGAmt((s) => ({ ...s, [m.employment_id]: e.target.value }))}
                      style={{ height: 36, textAlign: 'right', fontWeight: 650 }}
                    />
                  </div>
                </label>
              )
            })
          ) : (
            <div className="empty">{t('ep.pay.noMembers')}</div>
          )}
        </div>
        <div className="due-box neutral">
          <span>
            <b>{t('ep.pay.kOfN', { k: included.length, n: members.length })}</b>{' '}
            <span className="muted">{t('ep.pay.selected')}</span>
          </span>
          <span className="dv">{money(total)}</span>
        </div>
        {noteField(t('ep.pay.groupNotePh'))}
        {method}
      </>
    )
  }

  const warning = (
    <div className="banner warn" style={{ marginTop: 14 }}>
      <Icon name="alert" size={18} />
      <div>
        <b>{t('ep.pay.checkTitle')}</b>
        {t('ep.pay.checkBody')}
      </div>
    </div>
  )

  const reviewBody = () => {
    if (mode === 'individual' && picked) {
      return (
        <>
          <div className="person">
            <Avatar name={picked.name} />
            <div>
              <div className="nm">{picked.name}</div>
              <div className="meta">{formatPhone(picked.phone)}</div>
            </div>
          </div>
          <dl className="summary">
            {groupsEnabled && (
              <>
                <dt>{t('ep.pay.type')}</dt>
                <dd>{t('ep.pay.individual')}</dd>
              </>
            )}
            <dt>{t('ep.pay.method')}</dt>
            <dd>{t('ep.pay.cash')}</dd>
            <dt>{t('ep.pay.date')}</dt>
            <dd>{niceDate(today, lng)}</dd>
            {note.trim() && (
              <>
                <dt>{t('ep.pay.note')}</dt>
                <dd>{note.trim()}</dd>
              </>
            )}
            <dt>{t('ep.pay.amount')}</dt>
            <dd>{money(total)}</dd>
            <dt>{t('ep.pay.totalDue')}</dt>
            <dd>{dueText(balance)}</dd>
            <div className="total">
              <span>{t('ep.pay.afterPayment')}</span>
              {(() => {
                const after = balance - total
                const tone = dueTone(after)
                if (tone === 'pending')
                  return <b style={{ color: '#b45309' }}>{t('ep.pay.dueAmount', { amount: money(after) })}</b>
                if (tone === 'over')
                  return <b style={{ color: '#075985' }}>{t('ep.pay.advanceAmount', { amount: money(-after) })}</b>
                return <b style={{ color: 'var(--green)' }}>{t('ep.prof.allSettled')}</b>
              })()}
            </div>
          </dl>
          {warning}
        </>
      )
    }
    if (!group) return null
    return (
      <>
        <div className="person">
          <GroupAvatar color={group.color} />
          <div>
            <div className="nm">{t('ep.pay.batchTitle', { name: group.name })}</div>
            <div className="meta">
              {t('ep.pay.batchMeta', { count: included.length, date: niceDate(today, lng) })}
            </div>
          </div>
        </div>
        <div className="c-list">
          {included.map((m) => {
            const b = Number(m.balance)
            const a = amountOf(memberAmt(m))
            return (
              <div className="list-row" key={m.employment_id}>
                <Avatar name={m.name} size="sm" />
                <div className="grow">
                  <b>{m.name}</b>
                  <div className="small muted">
                    {t('ep.pay.rowDue', { before: dueText(b), after: dueText(b - a) })}
                  </div>
                </div>
                <span className="amt">{money(a)}</span>
              </div>
            )
          })}
        </div>
        <dl className="summary">
          <div className="total">
            <span>{t('ep.pay.totalCash')}</span>
            <b>{money(total)}</b>
          </div>
        </dl>
        {warning}
      </>
    )
  }

  const foot =
    step === 'review' ? (
      <>
        <button type="button" className="btn" onClick={() => setStep('form')} disabled={busy}>
          <Icon name="back" size={16} />
          {t('ep.pay.back')}
        </button>
        <button type="button" className="btn primary" onClick={confirm} disabled={busy}>
          <Icon name="check" size={16} />
          {t('ep.pay.confirm', { amount: money(total) })}
        </button>
      </>
    ) : (
      <>
        <span className="left">
          {total > 0 && (
            <>
              {t('ep.pay.footTotal')} <b style={{ color: 'var(--text)' }}>{money(total)}</b>
            </>
          )}
        </span>
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn primary" onClick={review}>
          {t('ep.pay.review')} <Icon name="right" size={16} />
        </button>
      </>
    )

  if (done?.kind === 'one') {
    return (
      <PaidOne
        saved={done.saved}
        name={done.name}
        email={done.email}
        title={t('ep.pay.title')}
        sub={`${t('ep.pay.cash')} · ${longDate(today, lng)}`}
        onClose={onClose}
      />
    )
  }

  if (done) {
    return (
      <Modal
        size={done.kind === 'group' ? 'lg' : undefined}
        title={t('ep.pay.title')}
        sub={`${t('ep.pay.cash')} · ${longDate(today, lng)}`}
        onClose={onClose}
        foot={
          <button type="button" className="btn primary" onClick={onClose}>
            {t('ep.receipt.done')}
          </button>
        }
      >
        <PaidGroup saved={done.saved} name={done.name} />
      </Modal>
    )
  }

  return (
    <Modal
      size="lg"
      title={t('ep.pay.title')}
      sub={`${t('ep.pay.cash')} · ${longDate(today, lng)}`}
      onClose={onClose}
      foot={foot}
      initialFocus={start.employmentId ? '#pm-amt' : '#pm-q'}
    >
      {step === 'review' ? (
        reviewBody()
      ) : (
        <>
          {groupsEnabled && (
            <div className="seg full" style={{ marginBottom: 18 }}>
              <button
                type="button"
                className={mode === 'individual' ? 'on' : ''}
                onClick={() => setMode('individual')}
              >
                <Icon name="users" size={15} />
                {t('ep.pay.individual')}
              </button>
              <button
                type="button"
                className={mode === 'group' ? 'on' : ''}
                onClick={() => setMode('group')}
              >
                <Icon name="layers" size={15} />
                {t('ep.pay.groupPayout')}
              </button>
            </div>
          )}
          {mode === 'individual' ? individualForm() : groupForm()}
        </>
      )}
    </Modal>
  )
}

/**
 * After paying one person: what was paid, and the receipt.
 *
 * Sending the receipt is the next thing the employer is expected to do, so it is the
 * footer's filled button (WhatsApp when the number is on WhatsApp, else SMS) and Done sits
 * beside it as a plain button. Once a receipt has been opened, Done becomes the filled one.
 * The other channel, if any, is an outlined button under the email status.
 */
function PaidOne({
  saved,
  name,
  email,
  title,
  sub,
  onClose,
}: {
  saved: PaymentSaved
  name: string
  email: string | null
  title: string
  sub: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const dueText = useDueText()
  const [tapped, setTapped] = useState<Set<'wa' | 'sms'>>(new Set())
  const tap = (kind: 'wa' | 'sms') => () => setTapped((all) => new Set(all).add(kind))
  // The email goes out after the response; this follows it until it settles.
  const live = usePaymentDetail(saved.payment.id).data
  const main: 'wa' | 'sms' = saved.whatsapp_url ? 'wa' : 'sms'
  const sent = tapped.size > 0
  const MainButton = main === 'wa' ? WhatsAppButton : SmsButton
  const mainUrl = main === 'wa' ? saved.whatsapp_url! : saved.sms_url
  return (
    <Modal
      title={title}
      sub={sub}
      onClose={onClose}
      foot={
        sent ? (
          <>
            <MainButton solid url={mainUrl} tapped={tapped.has(main)} onTap={tap(main)} />
            <button type="button" className="btn primary" onClick={onClose}>
              {t('ep.receipt.done')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              {t('ep.receipt.done')}
            </button>
            <MainButton solid url={mainUrl} onTap={tap(main)} />
          </>
        )
      }
    >
      <div className="paid-hero">
        <div className="ok">
          <Icon name="check" size={26} />
        </div>
        <h3>{t('ep.receipt.paidTitle', { amount: money(saved.payment.amount), name })}</h3>
        <p>{t('ep.pay.dueNow', { due: dueText(saved.balance) })}</p>
      </div>
      <div className="receipt-block">
        <h4>{t('ep.receipt.title')}</h4>
        <EmailReceipt
          paymentId={saved.payment.id}
          notifications={live?.notifications ?? saved.payment.notifications}
          email={email}
        />
        {main === 'wa' && (
          <div className="share-row">
            <SmsButton url={saved.sms_url} tapped={tapped.has('sms')} onTap={tap('sms')} />
          </div>
        )}
      </div>
    </Modal>
  )
}

/** After a group payout: each member with their own WhatsApp and SMS buttons, marked once tapped. */
function PaidGroup({ saved, name }: { saved: BatchSaved; name: string }) {
  const { t } = useTranslation()
  // "<employment_id>:wa" / "<employment_id>:sms"
  const [tapped, setTapped] = useState<Set<string>>(new Set())
  const tap = (key: string) => () => setTapped((all) => new Set(all).add(key))
  const live = useBatchDetail(saved.batch.id).data ?? saved.batch
  const links = new Map(saved.balances.map((b) => [b.employment_id, b]))
  return (
    <>
      <div className="paid-hero">
        <div className="ok">
          <Icon name="check" size={26} />
        </div>
        <h3>{t('ep.receipt.paidTitle', { amount: money(saved.total), name })}</h3>
        <p>{t('ep.pay.employeesCount', { count: live.items.length })}</p>
      </div>
      <div className="receipt-block">
        <h4>{t('ep.receipt.membersTitle')}</h4>
        <div className="c-list paid-members" style={{ marginTop: 0 }}>
          {live.items.map((m) => {
            const link = links.get(m.employment_id)
            const id = m.employment_id
            return (
              <div className="list-row" key={m.payment_id}>
                <Avatar name={m.name} size="sm" />
                <div className="grow">
                  <b>{m.name}</b>
                  <ReceiptMark notifications={m.notifications} />
                </div>
                <span className="amt">{money(m.amount)}</span>
                {link && (
                  <span className="share-row compact">
                    {link.whatsapp_url && (
                      <WhatsAppButton
                        compact
                        url={link.whatsapp_url}
                        label={t('ep.receipt.waFor', { name: m.name })}
                        tapped={tapped.has(`${id}:wa`)}
                        onTap={tap(`${id}:wa`)}
                      />
                    )}
                    <SmsButton
                      compact
                      url={link.sms_url}
                      label={t('ep.receipt.smsFor', { name: m.name })}
                      tapped={tapped.has(`${id}:sms`)}
                      onTap={tap(`${id}:sms`)}
                    />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
