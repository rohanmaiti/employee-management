import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Menu, X } from 'lucide-react'

import { useMe } from '@/features/auth/use-me'
import { LANGUAGES } from '@/i18n'
import '@/styles/employer.css'
import '@/styles/site.css'

const LINKS = [
  { to: '/', key: 'home', end: true },
  { to: '/about', key: 'about', end: false },
  { to: '/contact', key: 'contact', end: false },
] as const

/** The employer panel's green theme root, shared by the public pages and the 404 page. */
export function SiteTheme({ children }: { children: ReactNode }) {
  return <div className="ep site">{children}</div>
}

/** The public site: header (in the page flow, not sticky) and the page. */
export function Layout() {
  return (
    <SiteTheme>
      <SiteNav />
      <main className="site-main">
        <Outlet />
      </main>
    </SiteTheme>
  )
}

export function Brand() {
  const { t } = useTranslation()
  return (
    <Link to="/" className="brand">
      <div className="brand-mark">K</div>
      <div>
        <b>{t('ep.brand')}</b>
        <span>{t('site.tagline')}</span>
      </div>
    </Link>
  )
}

function LangSwitch() {
  const { t, i18n } = useTranslation()
  return (
    <div className="lang" role="group" aria-label={t('language.label')}>
      {LANGUAGES.map((lng) => (
        <button
          key={lng}
          type="button"
          className={i18n.resolvedLanguage === lng ? 'on' : ''}
          aria-pressed={i18n.resolvedLanguage === lng}
          onClick={() => void i18n.changeLanguage(lng)}
        >
          {lng === 'en' ? 'EN' : 'বাং'}
        </button>
      ))}
    </div>
  )
}

function SessionButton({ onClick }: { onClick?: () => void }) {
  const { t } = useTranslation()
  const signedIn = useMe().data?.role === 'employer'
  return (
    <Link
      to={signedIn ? '/employer' : '/login'}
      className="btn primary sm"
      onClick={onClick}
    >
      {signedIn ? t('site.nav.signedIn') : t('site.nav.signIn')}
    </Link>
  )
}

function SiteNav() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : '')

  return (
    <header>
      <nav className="site-nav" aria-label={t('site.nav.label')}>
        <Brand />
        <div className="site-links">
          {LINKS.map((l) => (
            <NavLink key={l.key} to={l.to} end={l.end} className={cls}>
              {t(`site.nav.${l.key}`)}
            </NavLink>
          ))}
        </div>
        <div className="site-right">
          <LangSwitch />
          <SessionButton />
        </div>
        <button
          type="button"
          className="btn ghost sm site-burger"
          aria-label={t('site.nav.menu')}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
      </nav>

      {open && (
        <div className="card site-drawer">
          {LINKS.map((l) => (
            <NavLink key={l.key} to={l.to} end={l.end} className={cls} onClick={close}>
              {t(`site.nav.${l.key}`)}
            </NavLink>
          ))}
          <div className="site-drawer-foot">
            <LangSwitch />
            <SessionButton onClick={close} />
          </div>
        </div>
      )}
    </header>
  )
}
