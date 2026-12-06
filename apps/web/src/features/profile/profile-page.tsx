import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { useLogout, useMe, useUpdateMe, type Me } from '@/features/auth/use-me'
import { revealFirstError } from '@/features/employer/ui/hooks'
import { Icon } from '@/features/employer/ui/icon'
import { useErrorToast, useToast } from '@/features/employer/ui/panel'
import { LoadError, Loading } from '@/features/employer/ui/shared'
import { LANGUAGES, type Language } from '@/i18n'
import { initials } from '@/lib/format'

/** The employer's own profile: company, name, phone and language. */
export function ProfilePage() {
  const me = useMe()
  if (me.isError) return <LoadError />
  if (!me.data) return <Loading />
  return <ProfileForm me={me.data} />
}

/** Until the employer fills in first / last name, start from their Google name. */
function splitName(me: Me): [string, string] {
  if (me.first_name || me.last_name) return [me.first_name, me.last_name]
  const parts = me.name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ['', '']
  return [parts.slice(0, -1).join(' ') || parts[0], parts.length > 1 ? parts.at(-1)! : '']
}

function ProfileForm({ me }: { me: Me }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const toastError = useErrorToast()
  const update = useUpdateMe()
  const logout = useLogout()
  const navigate = useNavigate()
  const [first0, last0] = splitName(me)

  const [company, setCompany] = useState(me.company_name)
  const [first, setFirst] = useState(first0)
  const [last, setLast] = useState(last0)
  const [phone, setPhone] = useState(me.phone?.replace(/^\+91/, '') ?? '')
  const [errors, setErrors] = useState<Set<string>>(new Set())

  const lang = (i18n.resolvedLanguage ?? 'en') as Language
  const dirty =
    company.trim() !== me.company_name ||
    first.trim() !== first0 ||
    last.trim() !== last0 ||
    phone !== (me.phone?.replace(/^\+91/, '') ?? '')

  const fail = (bad: Set<string>, message: string) => {
    setErrors(bad)
    toastError(message)
    revealFirstError()
  }

  const save = async () => {
    const bad = new Set<string>()
    if (!first.trim()) bad.add('first')
    if (phone && phone.length !== 10) bad.add('phone')
    if (bad.size) {
      const key = bad.has('first') ? 'firstRequired' : 'phoneDigits'
      return fail(bad, t(`ep.profile.err.${key}`))
    }
    setErrors(new Set())
    try {
      const result = await update.mutateAsync({
        company_name: company.trim(),
        first_name: first.trim(),
        last_name: last.trim(),
        phone: phone ? `+91${phone}` : '',
      })
      if ('invalid' in result) return fail(new Set(['phone']), t('ep.profile.err.phoneInvalid'))
      toast(t('ep.profile.saved'))
    } catch {
      toastError(t('common.saveError'))
    }
  }

  const setLanguage = (lng: Language) => {
    void i18n.changeLanguage(lng)
    update.mutate({ language: lng }, { onError: () => toastError(t('common.saveError')) })
  }

  const err = (key: string) => (errors.has(key) ? 'input err' : 'input')
  const shownName = `${first} ${last}`.trim() || me.name || me.email

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('ep.profile.title')}</h1>
          <p className="sub">{t('ep.profile.sub')}</p>
        </div>
      </div>

      <div className="card prof-page">
        <div className="card-body">
          <div className="person" style={{ marginBottom: 18 }}>
            <div className="avatar lg" style={{ background: '#111827', color: '#fff' }}>
              {initials(shownName)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="nm" style={{ fontSize: 17 }}>
                {shownName}
              </div>
              <div className="meta">{company.trim() || t('ep.side.role')}</div>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
            noValidate
          >
            <div className="form-grid">
              <div className="field span2">
                <label htmlFor="p-company">
                  <Icon name="building" size={14} />
                  {t('ep.profile.company')}
                </label>
                <input
                  className="input"
                  id="p-company"
                  maxLength={200}
                  placeholder={t('ep.profile.companyPlaceholder')}
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="p-first">{t('ep.profile.firstName')}</label>
                <input
                  className={err('first')}
                  id="p-first"
                  maxLength={100}
                  autoComplete="given-name"
                  value={first}
                  onChange={(e) => setFirst(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="p-last">
                  {t('ep.profile.lastName')}{' '}
                  <span className="opt">{t('employees.form.optional')}</span>
                </label>
                <input
                  className="input"
                  id="p-last"
                  maxLength={100}
                  autoComplete="family-name"
                  value={last}
                  onChange={(e) => setLast(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="p-phone">
                  {t('ep.form.phone')} <span className="opt">{t('employees.form.optional')}</span>
                </label>
                <div className="input-group">
                  <span className="pre">+91</span>
                  <input
                    className={err('phone')}
                    id="p-phone"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    placeholder="9830012345"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="p-email">
                  <Icon name="lock" size={13} />
                  {t('ep.form.email')}
                </label>
                <input className="input" id="p-email" value={me.email} disabled />
                <div className="hint">{t('ep.profile.emailHint')}</div>
              </div>
            </div>
            <div className="prof-actions">
              <button type="submit" className="btn primary" disabled={!dirty || update.isPending}>
                <Icon name="check" size={16} />
                {t('ep.form.saveChanges')}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="card prof-page" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2>{t('language.label')}</h2>
            <p>{t('ep.profile.languageHint')}</p>
          </div>
          <div className="seg" role="group" aria-label={t('language.label')}>
            {LANGUAGES.map((lng) => (
              <button
                key={lng}
                type="button"
                className={lang === lng ? 'on' : ''}
                aria-pressed={lang === lng}
                onClick={() => setLanguage(lng)}
              >
                {t(`language.${lng}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body">
          <button
            type="button"
            className="btn danger-ghost block"
            disabled={logout.isPending}
            onClick={() =>
              logout.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })
            }
          >
            <Icon name="logout" size={16} />
            {t('auth.logout')}
          </button>
        </div>
      </div>
    </>
  )
}
