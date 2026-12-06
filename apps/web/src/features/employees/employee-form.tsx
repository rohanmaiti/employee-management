import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import {
  lookupEmployee,
  useAddEmployee,
  useUpdateEmployee,
  type EmployeeMatch,
  type EmploymentDetail,
  type EmploymentUpdate,
  type SaveResult,
  type UpdateResult,
} from '@/features/employees/api'
import { useGroupsEnabled } from '@/features/auth/use-me'
import { revealFirstError } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { Modal } from '@/features/employer/ui/modal'
import { useErrorToast, useToast } from '@/features/employer/ui/panel'
import { Avatar } from '@/features/employer/ui/shared'
import { useGroups } from '@/features/groups/api'
import { formatAadhaar, num, todayIso } from '@/lib/format'

/** "98300 12345" / "919830012345" -> "+919830012345", or null while incomplete. */
function normPhone(value: string): string | null {
  const d = value.replace(/\D/g, '')
  if (d.length === 10) return `+91${d}`
  if (d.length === 12 && d.startsWith('91')) return `+${d}`
  return null
}

const positive = (v: string) => v.trim() !== '' && Number(v) > 0
const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

type Lookup = { kind: 'none' } | { kind: 'mine'; match: EmployeeMatch } | { kind: 'found'; match: EmployeeMatch }

/**
 * Add or edit an employee (design: employeeForm, checkPhone, syncTermFields, saveEmployee).
 * Adding starts with the phone: each keystroke looks it up, so an existing person is
 * linked instead of added twice.
 */
export function EmployeeFormModal({
  employee,
  onClose,
}: {
  employee?: EmploymentDetail
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const toastError = useErrorToast()
  const navigate = useNavigate()
  const groups = useGroups()
  const groupsEnabled = useGroupsEnabled()
  const add = useAddEmployee()
  const update = useUpdateEmployee(employee?.id ?? NaN)
  const isNew = !employee
  const canEditIdentity = isNew || employee.can_edit_identity

  const [phone, setPhone] = useState(employee ? employee.phone.replace(/^\+91/, '') : '')
  const [lookup, setLookup] = useState<Lookup>({ kind: 'none' })
  const [name, setName] = useState(employee?.name ?? '')
  const [email, setEmail] = useState(employee?.email ?? '')
  const [aadhaar, setAadhaar] = useState(formatAadhaar(employee?.aadhaar_number))
  const [groupId, setGroupId] = useState(employee?.group_id ? String(employee.group_id) : '')
  // The person's own terms, restored when "No group" is picked again.
  const own = {
    rate: employee?.rate ? num(employee.rate) : '',
    ot: employee?.ot_rate ? num(employee.ot_rate) : '',
    work: employee?.work_hours ? num(employee.work_hours) : '8',
  }
  const [rate, setRate] = useState(own.rate)
  const [ot, setOt] = useState(own.ot || own.rate)
  const [otTouched, setOtTouched] = useState(own.ot !== '' && own.ot !== own.rate)
  const [work, setWork] = useState(own.work)
  const [joined, setJoined] = useState(todayIso())
  // Off by default: a WhatsApp receipt is offered only once the employer says so.
  const [hasWa, setHasWa] = useState(employee?.has_whatsapp ?? false)
  const [errors, setErrors] = useState<Set<string>>(new Set())
  const lookupSeq = useRef(0)

  const group = groups.data?.find((g) => String(g.id) === groupId) ?? null
  const shownRate = group ? num(group.rate) : rate
  const shownOt = group ? num(group.ot_rate ?? group.rate) : ot
  const shownWork = group ? num(group.work_hours) : work

  const onPhone = (value: string) => {
    setPhone(value)
    if (!isNew) return
    const normalized = normPhone(value)
    const seq = ++lookupSeq.current
    if (!normalized) {
      setLookup({ kind: 'none' })
      return
    }
    void lookupEmployee(normalized).then((result) => {
      if (seq !== lookupSeq.current) return
      if (result.kind !== 'match' || !result.match) setLookup({ kind: 'none' })
      else if (result.match.employment_id != null) setLookup({ kind: 'mine', match: result.match })
      else setLookup({ kind: 'found', match: result.match })
    })
  }

  const pickGroup = (value: string) => {
    setGroupId(value)
    setErrors((e) => {
      const next = new Set(e)
      ;['rate', 'work'].forEach((k) => next.delete(k))
      return next
    })
    if (!value) {
      setRate(own.rate)
      setOt(own.ot || own.rate)
      setWork(own.work || '8')
      setOtTouched(own.ot !== '' && own.ot !== own.rate)
    }
  }

  const onRate = (value: string) => {
    setRate(value)
    if (!otTouched) setOt(value)
  }

  const linking = isNew && lookup.kind === 'found'
  const locked = isNew && lookup.kind === 'mine'
  const busy = add.isPending || update.isPending

  const save = async () => {
    const normalized = normPhone(phone)
    const digits = aadhaar.replace(/\D/g, '')
    // Checked in the order the fields appear; the first problem names the message.
    const problems: [field: string, message: string][] = []
    const digitsOnly = phone.replace(/\D/g, '')
    if (!digitsOnly) problems.push(['phone', 'phoneMissing'])
    else if (!normalized) problems.push(['phone', 'phoneDigits'])
    if (!linking && canEditIdentity) {
      if (!name.trim()) problems.push(['name', 'nameMissing'])
      if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) problems.push(['email', 'emailInvalid'])
      if (digits.length > 0 && digits.length !== 12) problems.push(['aadhaar', 'aadhaarDigits'])
    }
    if (!group) {
      if (!positive(rate)) problems.push(['rate', rate.trim() ? 'rateInvalid' : 'rateMissing'])
      if (ot.trim() !== '' && !positive(ot)) problems.push(['ot', 'otInvalid'])
      if (!positive(work) || Number(work) > 24) problems.push(['work', 'workInvalid'])
    }
    if (isNew && (!joined || joined > todayIso())) problems.push(['joined', 'joinedInvalid'])
    setErrors(new Set(problems.map(([field]) => field)))
    if (problems.length) {
      toastError(t(`ep.err.${problems[0][1]}`))
      revealFirstError()
      return
    }

    const otValue = !otTouched || ot.trim() === rate.trim() ? null : orNull(ot)
    const terms = group
      ? { group_id: group.id }
      : { group_id: null, rate: rate.trim(), ot_rate: otValue, work_hours: work.trim() }

    let result: SaveResult | UpdateResult
    try {
      if (isNew) {
        result = linking
          ? await add.mutateAsync({
              employee_id: lookup.match.employee_id,
              phone: normalized!,
              has_whatsapp: hasWa,
              ...terms,
              joined_at: joined,
            })
          : await add.mutateAsync({
              name: name.trim(),
              phone: normalized!,
              email: orNull(email),
              aadhaar_number: digits || null,
              language: 'en',
              has_whatsapp: hasWa,
              ...terms,
              joined_at: joined,
            })
      } else {
        const body: EmploymentUpdate = {}
        if (canEditIdentity) {
          body.name = name.trim()
          body.phone = normalized!
          body.email = orNull(email)
          body.aadhaar_number = digits || null
        }
        if (hasWa !== employee.has_whatsapp) body.has_whatsapp = hasWa
        const groupChanged = (employee.group_id ?? null) !== (group?.id ?? null)
        if (groupChanged) body.group_id = group?.id ?? null
        if (!group) Object.assign(body, { rate: terms.rate, ot_rate: otValue, work_hours: terms.work_hours })
        result = await update.mutateAsync(body)
      }
    } catch {
      toastError(t('common.saveError'))
      return
    }

    if (result.kind === 'conflict') {
      setErrors(new Set([result.conflict.field]))
      toastError(t(`employees.form.taken.${result.conflict.field}`))
      revealFirstError()
      return
    }
    if (result.kind === 'invalid') {
      toastError(t('ep.form.fix'))
      return
    }
    onClose()
    if (isNew) {
      void navigate(`/employer/employees/${result.employment.id}`)
      toast(
        linking
          ? t('ep.form.linkedToast', { name: result.employment.name })
          : t('ep.form.addedToast', { name: result.employment.name }),
      )
    } else {
      toast(t('ep.form.updatedToast'), t('ep.form.updatedSub'))
    }
  }

  const err = (key: string) => (errors.has(key) ? 'input err' : 'input')
  const lock = group ? <Icon name="lock" size={13} /> : null
  const restDisabled = locked

  return (
    <Modal
      size="lg"
      title={isNew ? t('ep.form.addTitle') : t('ep.form.editTitle')}
      sub={employee?.name}
      onClose={onClose}
      initialFocus={isNew ? '#f-phone' : undefined}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={locked || busy}
            onClick={() => void save()}
          >
            {isNew ? (
              linking ? (
                <>
                  <Icon name="link" size={16} />
                  {t('ep.form.link')}
                </>
              ) : (
                <>
                  <Icon name="userplus" size={16} />
                  {t('employees.add.button')}
                </>
              )
            ) : (
              <>
                <Icon name="check" size={16} />
                {t('ep.form.saveChanges')}
              </>
            )}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="f-phone">{t('ep.form.phone')}</label>
        <div className="input-group">
          <span className="pre">+91</span>
          <input
            className={err('phone')}
            id="f-phone"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            placeholder="9830012345"
            value={phone}
            disabled={!canEditIdentity}
            onChange={(e) => onPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
          />
        </div>
        <label className="switch-row" htmlFor="f-wa">
          <span className="grow">
            <b>{t('ep.form.waTitle')}</b>
            <span className="hint" style={{ marginTop: 2, display: 'block' }}>
              {t('ep.form.waHint')}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            id="f-wa"
            checked={hasWa}
            disabled={locked}
            onChange={(e) => setHasWa(e.target.checked)}
          />
        </label>
      </div>

      {lookup.kind === 'mine' && (
        <div className="banner warn" style={{ marginTop: 14 }}>
          <Icon name="alert" />
          <div>
            <b>{t('ep.form.mineTitle', { name: lookup.match.name })}</b>
            {t('ep.form.mineBody')}{' '}
            <Link
              to={`/employer/employees/${lookup.match.employment_id}`}
              style={{ textDecoration: 'underline' }}
              onClick={onClose}
            >
              {t('ep.form.openProfile')}
            </Link>
          </div>
        </div>
      )}
      {lookup.kind === 'found' && (
        <div className="form-section">
          <h4>
            <Icon name="link" size={15} />
            {t('ep.form.foundTitle')}
          </h4>
          <div className="person-card">
            <Avatar name={lookup.match.name} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{lookup.match.name}</b>
              <div className="small muted">
                {[
                  lookup.match.masked_phone,
                  lookup.match.masked_email,
                  lookup.match.aadhaar_masked &&
                    `${t('ep.aadhaar')} ${lookup.match.aadhaar_masked}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <span className="pill brand">{t('ep.form.willLink')}</span>
          </div>
        </div>
      )}

      <fieldset
        className={restDisabled ? 'is-dis' : ''}
        disabled={restDisabled}
        style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
      >
        {!linking && (
          <div className="form-section">
            <h4>
              <Icon name="users" size={15} />
              {t('ep.form.personal')}
            </h4>
            <div className="form-grid">
              <div className="field span2">
                <label htmlFor="f-name">{t('ep.form.name')}</label>
                <input
                  className={err('name')}
                  id="f-name"
                  placeholder={t('ep.form.namePlaceholder')}
                  value={name}
                  disabled={!canEditIdentity}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="f-email">
                  {t('ep.form.email')} <span className="opt">{t('employees.form.optional')}</span>
                </label>
                <input
                  className={err('email')}
                  id="f-email"
                  type="email"
                  placeholder="name@gmail.com"
                  value={email}
                  disabled={!canEditIdentity}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="f-aadhaar">
                  {t('ep.form.aadhaar')} <span className="opt">{t('employees.form.optional')}</span>
                </label>
                <input
                  className={err('aadhaar')}
                  id="f-aadhaar"
                  inputMode="numeric"
                  maxLength={14}
                  placeholder="1234 5678 9012"
                  value={aadhaar}
                  disabled={!canEditIdentity}
                  onChange={(e) =>
                    setAadhaar(formatAadhaar(e.target.value.replace(/\D/g, '').slice(0, 12)))
                  }
                />
              </div>
              {!canEditIdentity && (
                <div className="hint span2">{t('employees.profile.sharedNote')}</div>
              )}
            </div>
          </div>
        )}
        <div className="form-section">
          <h4>
            <Icon name="coins" size={15} />
            {t('ep.form.termsTitle')}
          </h4>
          {groupsEnabled && (
            <div className="field">
              <label htmlFor="f-group">{t('ep.form.group')}</label>
              <select
                className="input"
                id="f-group"
                value={group ? groupId : ''}
                onChange={(e) => pickGroup(e.target.value)}
              >
                <option value="">{t('ep.form.noGroupOwnTerms')}</option>
                {groups.data?.map((g) => (
                  <option key={g.id} value={String(g.id)}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-grid three" style={groupsEnabled ? { marginTop: 14 } : undefined}>
            <div className="field">
              <label htmlFor="f-rate">
                {lock}
                {t('ep.terms.rate')}
              </label>
              <div className="input-group">
                <span className="pre">₹</span>
                <input
                  className={err('rate')}
                  id="f-rate"
                  inputMode="decimal"
                  placeholder="100"
                  value={shownRate}
                  disabled={!!group}
                  onChange={(e) => onRate(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="f-otrate">
                {lock}
                {t('ep.terms.otRateLong')}
              </label>
              <div className="input-group">
                <span className="pre">₹</span>
                <input
                  className={err('ot')}
                  id="f-otrate"
                  inputMode="decimal"
                  placeholder={t('ep.terms.sameAsRate')}
                  value={shownOt}
                  disabled={!!group}
                  onChange={(e) => {
                    setOt(e.target.value)
                    setOtTouched(e.target.value.trim() !== '')
                  }}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="f-work">
                {lock}
                {t('ep.terms.workHours')}
              </label>
              <div className="input-group">
                <input
                  className={err('work')}
                  id="f-work"
                  inputMode="decimal"
                  value={shownWork}
                  disabled={!!group}
                  onChange={(e) => setWork(e.target.value)}
                />
                <span className="post">h</span>
              </div>
            </div>
          </div>
        </div>
        {isNew && (
          <div className="form-section">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="f-joined">{t('ep.form.joined')}</label>
                <input
                  className={err('joined')}
                  id="f-joined"
                  type="date"
                  max={todayIso()}
                  value={joined}
                  onChange={(e) => setJoined(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}
      </fieldset>
    </Modal>
  )
}
