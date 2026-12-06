import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link, useNavigate, useParams } from 'react-router'

import { revealFirstError } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { ConfirmDialog, Modal } from '@/features/employer/ui/modal'
import { useCrumb, useErrorToast, useToast } from '@/features/employer/ui/panel'
import { Avatar, BalanceTag, Kpi, LoadError, Loading, NotFound } from '@/features/employer/ui/shared'
import {
  useAddMembers,
  useGroup,
  useGroupEvents,
  useRemoveMember,
  useUpdateGroup,
  type GroupDetail,
  type GroupEvent,
} from '@/features/groups/api'
import { MemberPick } from '@/features/groups/member-pick'
import { GroupPayoutsCard } from '@/features/payments/group-payouts-card'
import { PayModal } from '@/features/payments/pay-modal'
import { money, monthYear, niceDate, num, todayIso } from '@/lib/format'

type T = TFunction

/** How a term reads in history and diffs: "₹120/h", "same as rate", "8h". */
function termValue(field: string, value: string | null, t: T): string {
  if (field === 'ot_rate' && value == null) return t('ep.hist.sameAsRate')
  if (value == null) return '—'
  if (field === 'rate' || field === 'ot_rate') return `${money(value)}/h`
  if (field === 'work_hours') return `${num(value)}h`
  return value
}

interface Change {
  field: string
  from: string | null
  to: string | null
}

function Diff({ changes, t, created }: { changes: Change[]; t: T; created?: boolean }) {
  return (
    <div className="diff">
      {changes.map((c) => (
        <span key={c.field}>
          {t(`ep.hist.field.${c.field}`)}:{' '}
          {!created && (
            <>
              <s>{termValue(c.field, c.from, t)}</s> →{' '}
            </>
          )}
          <b>{termValue(c.field, c.to, t)}</b>
        </span>
      ))}
    </div>
  )
}

function eventTitle(e: GroupEvent, t: T): string {
  if (e.kind === 'created') return t('ep.hist.created')
  if (e.kind === 'update') return t('ep.hist.updated')
  if (e.names.length > 1) return t(`ep.hist.${e.action}Many`, { count: e.names.length })
  return t(`ep.hist.${e.action}One`, { name: e.names[0] ?? '' })
}

/** One group (design: viewGroup). */
export function GroupPage() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const navigate = useNavigate()
  const toast = useToast()
  const toastError = useErrorToast()
  const id = Number(useParams().groupId)
  const query = useGroup(id)
  const g = query.data
  const events = useGroupEvents(id, !!g)
  const remove = useRemoveMember(id)
  const [adding, setAdding] = useState(false)
  const [paying, setPaying] = useState(false)
  const [removing, setRemoving] = useState<GroupDetail['members'][number] | null>(null)
  useCrumb(g ? g.name : query.data === null ? t('ep.notFound.short') : null)

  if (query.isError) return <LoadError />
  if (query.data === undefined) return <Loading />
  if (g == null) return <NotFound what="group" />

  const otRate = g.ot_rate ?? g.rate
  const over = Number(g.kpis.overpaid_total)

  const confirmRemove = () => {
    if (!removing) return
    remove.mutate(removing.employment_id, {
      onSuccess: () => {
        toast(t('ep.grp.removed', { name: removing.name, group: g.name }))
        setRemoving(null)
      },
      onError: () => toastError(t('common.saveError')),
    })
  }

  return (
    <>
      <Link className="back" to="/employer/groups">
        <Icon name="back" size={16} />
        {t('ep.grp.back')}
      </Link>
      <div className="page-head">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 14,
              background: g.color,
              display: 'grid',
              placeItems: 'center',
              color: '#fff',
              flex: 'none',
            }}
          >
            <Icon name="layers" size={22} />
          </div>
          <div>
            <h1>{g.name}</h1>
            <p className="sub" style={{ marginTop: 2 }}>
              {t('ep.grp.headMeta', { count: g.member_count, date: niceDate(g.created_on, lng) })}
            </p>
          </div>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon name="userplus" size={16} />
            {t('ep.grp.addMembers')}
          </button>
          <button type="button" className="btn primary" onClick={() => setPaying(true)}>
            <Icon name="cash" size={16} />
            {t('ep.pay.payGroup')}
          </button>
        </div>
      </div>
      <div className="kpis c4">
        <Kpi
          label={t('ep.grp.members')}
          value={g.member_count}
          foot={t('ep.grp.membersFoot', { rate: money(g.rate), ot: money(otRate) })}
          icon="users"
          tone="slate"
        />
        <Kpi
          label={t('ep.prof.totalPaid')}
          value={money(g.kpis.paid_all_time)}
          foot={t('ep.grp.allTime')}
          icon="wallet"
          tone="brand"
        />
        <Kpi
          label={t('ep.grp.paidThisMonth')}
          value={money(g.kpis.paid_this_month)}
          foot={monthYear(todayIso(), lng)}
          icon="coins"
          tone="violet"
        />
        <Kpi
          label={t('ep.grp.totalPending')}
          value={money(g.kpis.pending_total)}
          foot={over ? t('ep.grp.overpaid', { amount: money(over) }) : t('ep.grp.noAdvances')}
          icon="hourglass"
          tone="amber"
        />
      </div>
      <div className="grid-side">
        <div className="stack-v">
          <TermsCard key={`${g.rate}|${g.ot_rate}|${g.work_hours}`} group={g} />
          <section className="card">
            <div className="card-head">
              <div>
                <h2>{t('ep.hist.title')}</h2>
                <p>{t('ep.hist.sub')}</p>
              </div>
              <Icon name="history" />
            </div>
            <ul className="timeline">
              {(events.data ?? []).map((e) => (
                <li key={e.id}>
                  <span className={`tdot ${e.kind}`} />
                  <div className="tt">{eventTitle(e, t)}</div>
                  <div className="tm">
                    {t('ep.hist.byYou', { date: niceDate(e.created_on, lng) })}
                  </div>
                  {e.changes.length > 0 && (
                    <Diff changes={e.changes} t={t} created={e.kind === 'created'} />
                  )}
                  {e.kind === 'members' && e.names.length > 1 && (
                    <div className="tm" style={{ marginTop: 4 }}>
                      {e.names.join(', ')}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="stack-v">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>{t('ep.grp.members')}</h2>
              </div>
              <span className="pill slate">{g.member_count}</span>
            </div>
            {g.members.length ? (
              <div className="table-wrap">
                <table className="table list-m">
                  <thead>
                    <tr>
                      <th>{t('ep.emp.col.employee')}</th>
                      <th>{t('ep.terms.rate')}</th>
                      <th>{t('ep.grp.payment')}</th>
                      <th className="r">{t('ep.grp.action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.members.map((m) => {
                      const open = () => void navigate(`/employer/employees/${m.employment_id}`)
                      return (
                        <tr
                          key={m.employment_id}
                          className="click"
                          onClick={open}
                          tabIndex={0}
                          role="link"
                          onKeyDown={(e) => e.key === 'Enter' && open()}
                        >
                          <td className="c-main">
                            <div className="person">
                              <Avatar name={m.name} size="sm" />
                              <div style={{ minWidth: 0 }}>
                                <div className="nm">{m.name}</div>
                                <div className="m-meta">
                                  {money(g.rate)}/h · <BalanceTag balance={m.balance} />
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="num-t">{money(g.rate)}</td>
                          <td>
                            <BalanceTag balance={m.balance} />
                          </td>
                          <td className="r c-end">
                            <button
                              type="button"
                              className="btn sm danger-ghost"
                              onClick={(e) => {
                                e.stopPropagation()
                                setRemoving(m)
                              }}
                            >
                              {t('ep.grp.remove')}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <Icon name="users" size={28} />
                <div>{t('ep.grp.noMembers')}</div>
                <button
                  type="button"
                  className="btn sm"
                  style={{ marginTop: 10 }}
                  onClick={() => setAdding(true)}
                >
                  {t('ep.grp.addMembers')}
                </button>
              </div>
            )}
          </section>
          <GroupPayoutsCard groupId={g.id} />
        </div>
      </div>
      {paying && <PayModal start={{ groupId: g.id }} onClose={() => setPaying(false)} />}
      {adding && <AddMembersModal group={g} onClose={() => setAdding(false)} />}
      {removing && (
        <ConfirmDialog
          title={t('ep.grp.removeTitle', { name: removing.name, group: g.name })}
          icon="userx"
          iconTone="t-red"
          tone="danger"
          confirmText={t('ep.grp.remove')}
          busy={remove.isPending}
          onConfirm={confirmRemove}
          onClose={() => setRemoving(null)}
        >
          <p className="muted" style={{ margin: 0 }}>
            {t('ep.grp.removeBody', {
              rate: money(g.rate),
              ot: money(otRate),
              hours: num(g.work_hours),
            })}
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}

/** "Default wage terms": edit, review the diff, then save for every member. */
function TermsCard({ group: g }: { group: GroupDetail }) {
  const { t } = useTranslation()
  const toast = useToast()
  const toastError = useErrorToast()
  const update = useUpdateGroup(g.id)
  const [rate, setRate] = useState(num(g.rate))
  const [ot, setOt] = useState(num(g.ot_rate ?? g.rate))
  const [otTouched, setOtTouched] = useState(g.ot_rate != null)
  const [work, setWork] = useState(num(g.work_hours))
  const [errors, setErrors] = useState<Set<string>>(new Set())
  const err = (k: string) => (errors.has(k) ? 'input err' : 'input')
  const [review, setReview] = useState<{ body: Record<string, string | null>; changes: Change[] } | null>(
    null,
  )

  const startSave = () => {
    const r = Number(rate)
    const w = Number(work)
    const otv = ot.trim()
    const problems: [string, string][] = []
    if (!(r > 0)) problems.push(['rate', rate.trim() ? 'rateInvalid' : 'rateMissing'])
    if (otv !== '' && !(Number(otv) > 0)) problems.push(['ot', 'otInvalid'])
    if (!(w > 0) || w > 24) problems.push(['work', 'workInvalid'])
    setErrors(new Set(problems.map(([f]) => f)))
    if (problems.length) {
      toastError(t(`ep.err.${problems[0][1]}`))
      revealFirstError()
      return
    }
    const next = {
      rate: String(r),
      ot_rate: otv === '' || (g.ot_rate == null && Number(otv) === r) ? null : String(Number(otv)),
      work_hours: String(w),
    }
    const current = {
      rate: num(g.rate),
      ot_rate: g.ot_rate == null ? null : num(g.ot_rate),
      work_hours: num(g.work_hours),
    }
    const changes = (Object.keys(next) as (keyof typeof next)[])
      .filter((k) => next[k] !== current[k])
      .map((k) => ({ field: k, from: current[k], to: next[k] }))
    if (!changes.length) {
      toastError(t('ep.grp.noChanges'))
      return
    }
    setReview({ body: Object.fromEntries(changes.map((c) => [c.field, c.to])), changes })
  }

  const save = () =>
    update.mutate(review!.body, {
      onSuccess: () => {
        setReview(null)
        toast(t('ep.grp.termsUpdated', { name: g.name }), t('ep.grp.termsUpdatedSub'))
      },
      onError: () => toastError(t('common.saveError')),
    })

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{t('ep.grp.defaultTerms')}</h2>
          <p>{t('ep.grp.defaultTermsSub')}</p>
        </div>
      </div>
      <div className="card-body">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="gd-rate">{t('ep.terms.rate')}</label>
            <div className="input-group">
              <span className="pre">₹</span>
              <input
                className={err('rate')}
                id="gd-rate"
                inputMode="decimal"
                value={rate}
                onChange={(e) => {
                  setRate(e.target.value)
                  if (!otTouched) setOt(e.target.value)
                }}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="gd-ot">{t('ep.terms.otRateLong')}</label>
            <div className="input-group">
              <span className="pre">₹</span>
              <input
                className={err('ot')}
                id="gd-ot"
                inputMode="decimal"
                placeholder={t('ep.terms.sameAsRate')}
                value={ot}
                onChange={(e) => {
                  setOt(e.target.value)
                  setOtTouched(e.target.value.trim() !== '')
                }}
              />
            </div>
          </div>
          <div className="field span2">
            <label htmlFor="gd-work">{t('ep.terms.workHours')}</label>
            <div className="input-group">
              <input
                className={err('work')}
                id="gd-work"
                inputMode="decimal"
                value={work}
                onChange={(e) => setWork(e.target.value)}
              />
              <span className="post">h</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="btn primary block"
          style={{ marginTop: 16 }}
          onClick={startSave}
        >
          <Icon name="check" size={16} />
          {t('ep.grp.saveTerms')}
        </button>
      </div>
      {review && (
        <ConfirmDialog
          title={t('ep.grp.updateTitle')}
          icon="settings"
          confirmText={t('ep.form.saveChanges')}
          busy={update.isPending}
          onConfirm={save}
          onClose={() => setReview(null)}
        >
          <div style={{ marginBottom: 12 }}>
            <Diff changes={review.changes} t={t} />
          </div>
          <p style={{ margin: '0 0 10px' }}>
            {t('ep.grp.updateBodyPre')} <b>{t('ep.grp.updateBodyCount', { count: g.member_count })}</b>{' '}
            {t('ep.grp.updateBodyPost')}
          </p>
          <div className="banner lock">
            <Icon name="lock" size={16} />
            <div>{t('ep.grp.updateLock')}</div>
          </div>
        </ConfirmDialog>
      )}
    </section>
  )
}

function AddMembersModal({ group: g, onClose }: { group: GroupDetail; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const toastError = useErrorToast()
  const add = useAddMembers(g.id)
  const [selected, setSelected] = useState<Set<number>>(new Set())

  const save = () => {
    if (!selected.size) {
      toastError(t('ep.grp.selectOne'))
      return
    }
    add.mutate([...selected], {
      onSuccess: () => {
        onClose()
        toast(t('ep.grp.addedToast', { count: selected.size, name: g.name }))
      },
      onError: () => toastError(t('common.saveError')),
    })
  }

  return (
    <Modal
      title={t('ep.grp.addTitle', { name: g.name })}
      sub={t('ep.grp.addSub', {
        rate: money(g.rate),
        ot: money(g.ot_rate ?? g.rate),
        hours: num(g.work_hours),
      })}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={add.isPending} onClick={save}>
            <Icon name="userplus" size={16} />
            {t('ep.grp.addSelected')}
          </button>
        </>
      }
    >
      <MemberPick groupId={g.id} selected={selected} onChange={setSelected} />
    </Modal>
  )
}
