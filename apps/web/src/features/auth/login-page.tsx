import { Navigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import { useMe } from '@/features/auth/use-me'

// A full-page navigation: the API redirects to Google and back.
const GOOGLE_LOGIN_URL = '/api/v1/auth/google/login'

const KNOWN_ERRORS = ['not_allowed', 'oauth_failed'] as const
type LoginError = (typeof KNOWN_ERRORS)[number]

export function LoginPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const me = useMe()

  if (me.data?.role === 'employer') {
    return <Navigate to="/employer" replace />
  }

  const errorParam = params.get('error')
  const error = KNOWN_ERRORS.includes(errorParam as LoginError) ? (errorParam as LoginError) : null

  return (
    <div className="card auth-card">
      <div className="card-body">
        <div className="brand-mark">K</div>
        <div>
          <h1>{t('login.heading')}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            {t('login.intro')}
          </p>
        </div>
        {error && (
          <p role="alert" className="banner warn" style={{ margin: 0 }}>
            {t(`login.error.${error}`)}
          </p>
        )}
        <a className="btn primary block" href={GOOGLE_LOGIN_URL}>
          {t('login.google')}
        </a>
        <p className="muted small" style={{ margin: 0 }}>
          {t('login.contactUs')}
        </p>
      </div>
    </div>
  )
}
