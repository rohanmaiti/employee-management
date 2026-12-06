import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Mail, MessageCircle } from 'lucide-react'

import { mailtoUrl, OWNER, whatsappUrl } from '@/lib/owner'

type Field = 'name' | 'company' | 'phone' | 'email' | 'message'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Contact form. There is no backend: on submit it opens WhatsApp (or the mail app) with
 * the details already written, so the visitor just presses Send. Free, and nothing to run.
 */
export function ContactPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const trial = params.get('trial') === '1'

  const [values, setValues] = useState<Record<Field, string>>({
    name: '',
    company: '',
    phone: '',
    email: '',
    message: trial ? t('site.contact.trialMessage') : '',
  })
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const set = (field: Field) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [field]: e.target.value }))

  const validate = () => {
    if (!values.name.trim()) return t('site.contact.err.name')
    if (!values.phone.trim() && !values.email.trim()) return t('site.contact.err.reach')
    if (values.email.trim() && !EMAIL_RE.test(values.email.trim()))
      return t('site.contact.err.email')
    return null
  }

  const composed = () => {
    const details = (
      [
        ['name', 'name'],
        ['company', 'company'],
        ['phone', 'phone'],
        ['email', 'emailField'],
      ] as const
    )
      .filter(([field]) => values[field].trim())
      .map(([field, label]) => `${t(`site.contact.${label}`)}: ${values[field].trim()}`)
    const message = values.message.trim()
    return [
      t('site.contact.out.greeting', { name: OWNER.name }),
      details.join('\n'),
      ...(message ? [message] : []),
    ].join('\n\n')
  }

  const send = (via: 'whatsapp' | 'email') => {
    const problem = validate()
    setError(problem)
    if (problem) return
    const text = composed()
    if (via === 'whatsapp') {
      window.open(whatsappUrl(text), '_blank', 'noopener')
    } else {
      window.location.href = mailtoUrl(t('site.contact.out.subject', { name: values.name.trim() }), text)
    }
    setSent(true)
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    send('whatsapp')
  }

  const input = (field: 'name' | 'company' | 'phone' | 'email', extra: object) => (
    <input
      className="input"
      id={`c-${field}`}
      value={values[field]}
      onChange={set(field)}
      {...extra}
    />
  )

  return (
    <section className="contact">
      <div className="contact-aside">
        <h1>{trial ? t('site.contact.trialHeading') : t('site.contact.heading')}</h1>
        <p>{t('site.contact.intro')}</p>
        <b style={{ marginTop: 8 }}>{OWNER.name}</b>
        <a className="contact-line" href={whatsappUrl()} target="_blank" rel="noreferrer">
          <span className="ic-box">
            <MessageCircle size={16} />
          </span>
          {OWNER.phone}
        </a>
        <a className="contact-line" href={mailtoUrl()}>
          <span className="ic-box">
            <Mail size={16} />
          </span>
          {OWNER.email}
        </a>
      </div>

      <form className="card" onSubmit={onSubmit} noValidate>
        <div className="card-body contact-form">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="c-name">{t('site.contact.name')}</label>
              {input('name', { autoComplete: 'name', maxLength: 100 })}
            </div>
            <div className="field">
              <label htmlFor="c-company">
                {t('site.contact.company')} <span className="opt">{t('site.contact.optional')}</span>
              </label>
              {input('company', { autoComplete: 'organization', maxLength: 200 })}
            </div>
            <div className="field">
              <label htmlFor="c-phone">{t('site.contact.phone')}</label>
              {input('phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 20 })}
            </div>
            <div className="field">
              <label htmlFor="c-email">{t('site.contact.emailField')}</label>
              {input('email', { type: 'email', autoComplete: 'email', maxLength: 200 })}
            </div>
            <div className="field span2">
              <label htmlFor="c-message">{t('site.contact.message')}</label>
              <textarea
                className="input"
                id="c-message"
                rows={4}
                maxLength={1000}
                value={values.message}
                onChange={set('message')}
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="banner warn" style={{ margin: 0 }}>
              {error}
            </p>
          )}
          {sent && !error && (
            <p role="status" className="banner info" style={{ margin: 0 }}>
              {t('site.contact.sent')}
            </p>
          )}

          <div className="contact-actions">
            <button type="submit" className="btn primary">
              <MessageCircle size={16} />
              {t('site.contact.sendWhatsapp')}
            </button>
            <button type="button" className="btn" onClick={() => send('email')}>
              <Mail size={16} />
              {t('site.contact.sendEmail')}
            </button>
          </div>
          <p className="note">{t('site.contact.how')}</p>
        </div>
      </form>
    </section>
  )
}
