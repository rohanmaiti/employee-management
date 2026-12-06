import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { useEmployees } from '@/features/employees/api'
import { revealFirstError } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { Modal } from '@/features/employer/ui/modal'
import { useErrorToast, useToast } from '@/features/employer/ui/panel'
import { Avatar, LoadError, Loading } from '@/features/employer/ui/shared'
import { useCreateGroup, useGroups } from '@/features/groups/api'
import { MemberPick } from '@/features/groups/member-pick'
import { GROUP_COLORS, money, num, shortDate } from '@/lib/format'

/** The groups list (design: viewGroups). */
export function GroupsPage() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage ?? 'en'
  const navigate = useNavigate()
  const groups = useGroups()
  const ungrouped = useEmployees({ status: 'active', group: 'none', pageSize: 100 })
  const [creating, setCreating] = useState(false)

  const loose = ungrouped.data?.items ?? []

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('employer.nav.groups')}</h1>
          <p className="sub">{t('ep.grp.sub')}</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn primary" onClick={() => setCreating(true)}>
            <Icon name="plus" />
            {t('ep.grp.create')}
          </button>
        </div>
      </div>
      {loose.length > 0 && (
        <div className="banner info" style={{ marginBottom: 16 }}>
          <Icon name="info" />
          <div>
            <b>{t('ep.grp.ungrouped', { count: loose.length })}</b>
            {loose.map((e) => e.name).join(', ')}
          </div>
        </div>
      )}
      {groups.isError ? (
        <LoadError />
      ) : !groups.data ? (
        <Loading />
      ) : (
        <div className="group-grid">
          {groups.data.map((g) => {
            const open = () => void navigate(`/employer/groups/${g.id}`)
            const due = Number(g.due_total)
            return (
              <article
                key={g.id}
                className="card gcard"
                onClick={open}
                tabIndex={0}
                role="link"
                onKeyDown={(e) => e.key === 'Enter' && open()}
              >
                <div className="gtop" style={{ background: g.color }} />
                <div className="gbody">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 10,
                    }}
                  >
                    <div>
                      <h3>{g.name}</h3>
                      <div className="small muted">
                        {t('ep.grp.cardMeta', {
                          count: g.member_count,
                          date: shortDate(g.created_on, lng),
                        })}
                      </div>
                    </div>
                    <div className="stack">
                      {g.member_preview.map((m) => (
                        <Avatar key={m.employment_id} name={m.name} size="sm" />
                      ))}
                      {g.member_count > 4 && (
                        <div className="avatar sm" style={{ background: '#f3f4f6', color: '#4b5563' }}>
                          +{g.member_count - 4}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="gstats">
                    <div>
                      <b>{money(g.rate)}</b>
                      <span>{t('ep.grp.statRate')}</span>
                    </div>
                    <div>
                      <b>{money(g.ot_rate ?? g.rate)}</b>
                      <span>{t('ep.grp.statOt')}</span>
                    </div>
                    <div>
                      <b>{num(g.work_hours)}h</b>
                      <span>{t('ep.grp.statWork')}</span>
                    </div>
                  </div>
                </div>
                <div className="gfoot">
                  <span className="small muted">{t('ep.grp.due')}</span>
                  {due > 0 ? (
                    <span className="amt pending">{money(due)}</span>
                  ) : (
                    <span className="amt settled">{t('ep.prof.allSettled')}</span>
                  )}
                </div>
              </article>
            )
          })}
          <button type="button" className="card gcard new" onClick={() => setCreating(true)}>
            <Icon name="plus" size={28} />
            <b style={{ marginTop: 8 }}>{t('ep.grp.newGroup')}</b>
            <span className="small">{t('ep.grp.newGroupHint')}</span>
          </button>
        </div>
      )}
      {creating && (
        <CreateGroupModal
          defaultColor={GROUP_COLORS[(groups.data?.length ?? 0) % GROUP_COLORS.length]}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  )
}

const positive = (v: string) => v.trim() !== '' && Number(v) > 0

function CreateGroupModal({ defaultColor, onClose }: { defaultColor: string; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const toastError = useErrorToast()
  const navigate = useNavigate()
  const create = useCreateGroup()
  const [name, setName] = useState('')
  const [color, setColor] = useState(defaultColor)
  const [rate, setRate] = useState('')
  const [ot, setOt] = useState('')
  const [otTouched, setOtTouched] = useState(false)
  const [work, setWork] = useState('8')
  const [members, setMembers] = useState<Set<number>>(new Set())
  const [errors, setErrors] = useState<Set<string>>(new Set())

  const save = async () => {
    const problems: [string, string][] = []
    if (!name.trim()) problems.push(['name', 'groupNameMissing'])
    if (!positive(rate)) problems.push(['rate', rate.trim() ? 'rateInvalid' : 'rateMissing'])
    if (ot.trim() !== '' && !positive(ot)) problems.push(['ot', 'otInvalid'])
    if (!positive(work) || Number(work) > 24) problems.push(['work', 'workInvalid'])
    setErrors(new Set(problems.map(([f]) => f)))
    if (problems.length) {
      toastError(t(`ep.err.${problems[0][1]}`))
      revealFirstError()
      return
    }
    const otRate = !otTouched || ot.trim() === rate.trim() ? null : ot.trim() || null
    try {
      const result = await create.mutateAsync({
        name: name.trim(),
        color: color as (typeof GROUP_COLORS)[number],
        rate: rate.trim(),
        ot_rate: otRate,
        work_hours: work.trim(),
        employment_ids: [...members],
      })
      if (result.kind === 'conflict') {
        setErrors(new Set(['name']))
        toastError(t('ep.grp.conflict'))
        revealFirstError()
        return
      }
      onClose()
      void navigate(`/employer/groups/${result.group.id}`)
      toast(t('ep.grp.created', { name: result.group.name }))
    } catch {
      toastError(t('common.saveError'))
    }
  }

  const err = (k: string) => (errors.has(k) ? 'input err' : 'input')

  return (
    <Modal
      size="lg"
      title={t('ep.grp.create')}
      onClose={onClose}
      initialFocus="#g-name"
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={create.isPending}
            onClick={() => void save()}
          >
            <Icon name="plus" size={16} />
            {t('ep.grp.create')}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="field">
          <label htmlFor="g-name">{t('ep.grp.name')}</label>
          <input
            className={err('name')}
            id="g-name"
            placeholder={t('ep.grp.namePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field">
          <label>{t('ep.grp.colour')}</label>
          <div className="swatches">
            {GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch ${c === color ? 'on' : ''}`}
                style={{ background: c }}
                aria-label={t('ep.grp.colourN', { color: c })}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="form-section">
        <h4>
          <Icon name="coins" size={15} />
          {t('ep.grp.wageTerms')}
        </h4>
        <div className="form-grid three">
          <div className="field">
            <label htmlFor="g-rate">{t('ep.terms.rate')}</label>
            <div className="input-group">
              <span className="pre">₹</span>
              <input
                className={err('rate')}
                id="g-rate"
                inputMode="decimal"
                placeholder="100"
                value={rate}
                onChange={(e) => {
                  setRate(e.target.value)
                  if (!otTouched) setOt(e.target.value)
                }}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="g-ot">{t('ep.terms.otRateLong')}</label>
            <div className="input-group">
              <span className="pre">₹</span>
              <input
                className={err('ot')}
                id="g-ot"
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
          <div className="field">
            <label htmlFor="g-work">{t('ep.terms.workHours')}</label>
            <div className="input-group">
              <input
                className={err('work')}
                id="g-work"
                inputMode="decimal"
                value={work}
                onChange={(e) => setWork(e.target.value)}
              />
              <span className="post">h</span>
            </div>
          </div>
        </div>
      </div>
      <div className="form-section">
        <h4>
          <Icon name="users" size={15} />
          {t('ep.grp.members')}
        </h4>
        <MemberPick groupId={null} selected={members} onChange={setMembers} />
      </div>
    </Modal>
  )
}
