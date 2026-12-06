import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CalendarCheck, Users, Wallet } from 'lucide-react'

import { useMe } from '@/features/auth/use-me'

const FEATURES = [
  { key: 'people', Icon: Users },
  { key: 'attendance', Icon: CalendarCheck },
  { key: 'payments', Icon: Wallet },
] as const

export function HomePage() {
  const { t } = useTranslation()
  const me = useMe()

  // Signed-in employers go straight to their dashboard.
  if (me.isPending) return null
  if (me.data?.role === 'employer') return <Navigate to="/employer" replace />

  return (
    <>
      <section className="hero">
        <span className="pill">{t('site.home.badge')}</span>
        <h1>{t('site.home.heading')}</h1>
        <p>{t('site.home.intro')}</p>
        <div className="hero-cta">
          <Link to="/contact?trial=1" className="btn primary">
            {t('site.home.bookTrial')}
          </Link>
          <Link to="/login" className="btn">
            {t('site.home.employerLogin')}
          </Link>
        </div>
      </section>

      <section className="features">
        {FEATURES.map(({ key, Icon }) => (
          <div key={key} className="card feature">
            <div className="feature-ic">
              <Icon size={20} aria-hidden />
            </div>
            <h2>{t(`site.home.features.${key}.title`)}</h2>
            <p>{t(`site.home.features.${key}.body`)}</p>
          </div>
        ))}
      </section>
    </>
  )
}
