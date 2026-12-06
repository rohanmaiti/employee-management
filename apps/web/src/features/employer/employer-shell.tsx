import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'

import '@/styles/employer.css'

import { useLogout, useMe } from '@/features/auth/use-me'
import { useEmployees } from '@/features/employees/api'
import { GlobalSearch } from '@/features/search/global-search'
import { EMPLOYER_SECTIONS, sectionPath, type EmployerSection } from '@/features/employer/sections'
import { Icon, type IconName } from '@/features/employer/ui/icon'
import { PanelContext, type Toast } from '@/features/employer/ui/panel'
import { LANGUAGES } from '@/i18n'
import { initials } from '@/lib/format'

const ICONS: Record<EmployerSection, IconName> = {
  dashboard: 'dashboard',
  employees: 'users',
  groups: 'layers',
  attendance: 'calendar',
  payments: 'wallet',
}

const TOAST_MS = 3600

function sectionOf(pathname: string): EmployerSection {
  const part = pathname.split('/')[2] as EmployerSection | undefined
  return part && EMPLOYER_SECTIONS.includes(part) ? part : 'dashboard'
}

export function EmployerShell() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const section = sectionOf(pathname)
  const isDetail = pathname.split('/').filter(Boolean).length > 2

  const [crumb, setCrumb] = useState<string | null>(null)
  const [toasts, setToasts] = useState<(Toast & { leaving?: boolean })[]>([])
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  const nextId = useRef(1)

  const toast = useCallback((message: string, sub?: string) => {
    const id = nextId.current++
    setToasts((list) => [...list, { id, message, sub }])
    setTimeout(() => {
      setToasts((list) => list.map((x) => (x.id === id ? { ...x, leaving: true } : x)))
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 300)
    }, TOAST_MS)
  }, [])

  const panel = useMemo(() => ({ toast, setCrumb, portal }), [toast, portal])

  const active = useEmployees({ status: 'active', pageSize: 100 })
  const total = active.data?.total ?? 0
  const present = active.data?.items.filter((e) => e.today_status === 'present').length ?? 0

  const employerName = me.data?.name || me.data?.email || ''
  const onLogout = () =>
    logout.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })

  const navLabel = (s: EmployerSection) => t(`employer.nav.${s}`)

  return (
    <PanelContext.Provider value={panel}>
      <div className="ep">
        <div className="app">
          <aside className="sidebar" aria-label={t('employer.nav.label')}>
            <div className="brand">
              <div className="brand-mark">K</div>
              <div>
                <b>{t('ep.brand')}</b>
                <span>{t('ep.portal')}</span>
              </div>
            </div>
            <div className="nav-label">{t('ep.menu')}</div>
            <nav className="nav">
              {EMPLOYER_SECTIONS.map((s) => (
                <NavLink
                  key={s}
                  to={sectionPath(s)}
                  end={s === 'dashboard'}
                  className={() => (s === section ? 'active' : '')}
                >
                  <Icon name={ICONS[s]} />
                  <span>{navLabel(s)}</span>
                </NavLink>
              ))}
            </nav>
            <div className="side-card">
              <b style={{ fontSize: 13 }}>{t('ep.side.title')}</b>
              <p>{active.data ? t('ep.side.text', { present, total }) : '—'}</p>
              <Link className="btn sm primary block" to="/employer/attendance">
                {t('ep.markAttendance')}
              </Link>
            </div>
            <div className="side-user">
              <div className="avatar sm" style={{ background: '#111827', color: '#fff' }}>
                {initials(employerName)}
              </div>
              <div className="who">
                <b>{employerName}</b>
                <span>{t('ep.side.role')}</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                title={t('auth.logout')}
                aria-label={t('auth.logout')}
                onClick={onLogout}
                disabled={logout.isPending}
              >
                <Icon name="logout" />
              </button>
            </div>
          </aside>

          <div className="main">
            <header className="topbar">
              <div className="mobile-brand">
                <div
                  className="brand-mark"
                  style={{ width: 32, height: 32, fontSize: 13, borderRadius: 9 }}
                >
                  K
                </div>
              </div>
              <div className="crumbs">
                {isDetail ? (
                  <>
                    <Link to={sectionPath(section)}>{navLabel(section)}</Link>
                    <Icon name="right" size={14} />
                    <span className="cur">{crumb ?? '…'}</span>
                  </>
                ) : (
                  <span className="cur">{navLabel(section)}</span>
                )}
              </div>
              <GlobalSearch />
              <div className="top-right">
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
                <div
                  className="avatar sm"
                  style={{ background: '#111827', color: '#fff' }}
                  title={employerName}
                >
                  {initials(employerName)}
                </div>
              </div>
            </header>
            <main className="page" tabIndex={-1}>
              <Outlet />
            </main>
          </div>
        </div>
        <nav className="bottom-nav" aria-label={t('employer.nav.label')}>
          {EMPLOYER_SECTIONS.map((s) => (
            <NavLink key={s} to={sectionPath(s)} className={() => (s === section ? 'active' : '')}>
              <Icon name={ICONS[s]} size={20} />
              <span>{navLabel(s)}</span>
            </NavLink>
          ))}
        </nav>
        <div ref={setPortal} />
        <div className="toasts" aria-live="polite">
          {toasts.map((x) => (
            <div
              key={x.id}
              className="toast"
              style={x.leaving ? { transition: 'opacity .3s', opacity: 0 } : undefined}
            >
              <Icon name="check" size={18} />
              <div>
                {x.message}
                {x.sub && <small>{x.sub}</small>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </PanelContext.Provider>
  )
}
