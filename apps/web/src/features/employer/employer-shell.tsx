import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

import '@/styles/employer.css'

import { useGroupsEnabled, useMe } from '@/features/auth/use-me'
import { useDashboard } from '@/features/dashboard/api'
import { GlobalSearch } from '@/features/search/global-search'
import { EMPLOYER_SECTIONS, sectionPath, type EmployerSection } from '@/features/employer/sections'
import { ProfileMenu } from '@/features/employer/profile-menu'
import { Icon, type IconName } from '@/features/employer/ui/icon'
import { PanelContext, type Toast, type ToastTone } from '@/features/employer/ui/panel'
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

function sectionOf(pathname: string): EmployerSection | 'profile' {
  const part = pathname.split('/')[2]
  if (part === 'profile') return 'profile'
  return part && EMPLOYER_SECTIONS.includes(part as EmployerSection)
    ? (part as EmployerSection)
    : 'dashboard'
}

export function EmployerShell() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const { pathname } = useLocation()
  const section = sectionOf(pathname)
  const groupsEnabled = useGroupsEnabled()
  const sections = EMPLOYER_SECTIONS.filter((s) => groupsEnabled || s !== 'groups')
  const isDetail = pathname.split('/').filter(Boolean).length > 2

  const [crumb, setCrumb] = useState<string | null>(null)
  const [toasts, setToasts] = useState<(Toast & { leaving?: boolean })[]>([])
  const [portal, setPortal] = useState<HTMLElement | null>(null)
  const nextId = useRef(1)

  const show = useCallback((tone: ToastTone, message: string, sub?: string) => {
    const id = nextId.current++
    setToasts((list) => [...list, { id, message, sub, tone }])
    setTimeout(() => {
      setToasts((list) => list.map((x) => (x.id === id ? { ...x, leaving: true } : x)))
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 300)
    }, TOAST_MS)
  }, [])
  const toast = useCallback((message: string, sub?: string) => show('ok', message, sub), [show])
  const toastError = useCallback(
    (message: string, sub?: string) => show('error', message, sub),
    [show],
  )

  const panel = useMemo(
    () => ({ toast, toastError, setCrumb, portal }),
    [toast, toastError, portal],
  )

  const dashboard = useDashboard()
  const total = dashboard.data?.today.active ?? 0
  const present = dashboard.data?.today.present ?? 0

  const employerName = me.data?.name || me.data?.email || ''
  const company = me.data?.company_name || t('ep.side.role')

  const navLabel = (s: EmployerSection | 'profile') =>
    s === 'profile' ? t('ep.profile.title') : t(`employer.nav.${s}`)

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
              {sections.map((s) => (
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
              <p>{dashboard.data ? t('ep.side.text', { present, total }) : '—'}</p>
              <Link className="btn sm primary block" to="/employer/attendance">
                {t('ep.markAttendance')}
              </Link>
            </div>
            <ProfileMenu
              placement="up"
              triggerClassName="side-user"
              label={t('ep.profile.menu')}
              trigger={
                <>
                  <div className="avatar sm" style={{ background: '#111827', color: '#fff' }}>
                    {initials(employerName)}
                  </div>
                  <div className="who">
                    <b>{employerName}</b>
                    <span>{company}</span>
                  </div>
                  <Icon name="down" size={16} />
                </>
              }
            />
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
                {isDetail && section !== 'profile' ? (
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
                <ProfileMenu
                  placement="down"
                  triggerClassName="top-avatar"
                  label={t('ep.profile.menu')}
                  trigger={
                    <div className="avatar sm" style={{ background: '#111827', color: '#fff' }}>
                      {initials(employerName)}
                    </div>
                  }
                />
              </div>
            </header>
            <main className="page" tabIndex={-1}>
              <Outlet />
            </main>
          </div>
        </div>
        <nav className="bottom-nav" aria-label={t('employer.nav.label')}>
          {sections.map((s) => (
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
              className={`toast ${x.tone}`}
              role={x.tone === 'error' ? 'alert' : undefined}
              style={x.leaving ? { transition: 'opacity .3s', opacity: 0 } : undefined}
            >
              <Icon name={x.tone === 'error' ? 'alert' : 'check'} size={18} />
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
