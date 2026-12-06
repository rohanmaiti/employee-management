import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

import { SiteTheme } from '@/components/layout'
import { useMe } from '@/features/auth/use-me'

/** Full-screen 404 with no header or footer, so it fits signed-in and signed-out visitors. */
export function NotFoundPage() {
  const { t } = useTranslation()
  const signedIn = useMe().data?.role === 'employer'

  return (
    <SiteTheme>
      <main className="nf">
        <div className="nf-box">
          <div className="nf-code">404</div>
          <h1>{t('site.notFound.heading')}</h1>
          <p>{t('site.notFound.body')}</p>
          <Link to={signedIn ? '/employer' : '/'} className="btn primary" style={{ marginTop: 8 }}>
            {signedIn ? t('site.notFound.dashboard') : t('site.notFound.home')}
          </Link>
        </div>
      </main>
    </SiteTheme>
  )
}
