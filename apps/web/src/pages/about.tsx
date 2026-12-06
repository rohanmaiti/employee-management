import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Briefcase, GraduationCap, Mail, MessageCircle } from 'lucide-react'

import { initials } from '@/lib/format'
import { mailtoUrl, OWNER, whatsappUrl } from '@/lib/owner'

function OwnerPhoto() {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const alt = t('site.about.photoAlt', { name: OWNER.name })
  if (failed) {
    return (
      <div className="about-photo initials" role="img" aria-label={alt}>
        {initials(OWNER.name)}
      </div>
    )
  }
  return <img src={OWNER.photo} alt={alt} className="about-photo" onError={() => setFailed(true)} />
}

export function AboutPage() {
  const { t } = useTranslation()

  return (
    <section className="about">
      <OwnerPhoto />
      <h1>{OWNER.name}</h1>
      <div className="role">{t('site.about.role')}</div>
      <p className="bio">{t('site.about.bio')}</p>

      <div className="facts">
        <div className="card fact">
          <div className="feature-ic" style={{ margin: 0 }}>
            <GraduationCap size={20} aria-hidden />
          </div>
          <div>
            <b>{t('site.about.education.title')}</b>
            <span>{t('site.about.education.body')}</span>
          </div>
        </div>
        <div className="card fact">
          <div className="feature-ic" style={{ margin: 0 }}>
            <Briefcase size={20} aria-hidden />
          </div>
          <div>
            <b>{t('site.about.work.title')}</b>
            <span>{t('site.about.work.body')}</span>
          </div>
        </div>
      </div>

      <div className="row-cta">
        <a className="btn primary" href={whatsappUrl()} target="_blank" rel="noreferrer">
          <MessageCircle size={16} />
          {t('site.contact.whatsapp')}
        </a>
        <a className="btn" href={mailtoUrl()}>
          <Mail size={16} />
          {t('site.contact.email')}
        </a>
        <Link className="btn ghost" to="/contact">
          {t('site.nav.contact')}
        </Link>
      </div>
    </section>
  )
}
