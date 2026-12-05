import { NavLink, Outlet, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  CalendarCheck,
  LayoutDashboard,
  LogOut,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

import { LanguageSwitcher } from '@/components/language-switcher'
import { Button } from '@/components/ui/button'
import { useLogout, useMe } from '@/features/auth/use-me'
import { EMPLOYER_SECTIONS, sectionPath, type EmployerSection } from '@/features/employer/sections'
import { cn } from '@/lib/utils'

const ICONS: Record<EmployerSection, LucideIcon> = {
  dashboard: LayoutDashboard,
  employees: Users,
  groups: UsersRound,
  attendance: CalendarCheck,
  payments: Wallet,
}

export function EmployerShell() {
  const { t } = useTranslation()
  const me = useMe()
  const logout = useLogout()
  const navigate = useNavigate()

  const onLogout = () =>
    logout.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground md:flex-row">
      <aside className="border-b bg-sidebar text-sidebar-foreground md:w-56 md:shrink-0 md:border-r md:border-b-0">
        <div className="px-4 py-3 font-semibold">{t('app.title')}</div>
        <nav aria-label={t('employer.nav.label')}>
          <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
            {EMPLOYER_SECTIONS.map((section) => {
              const Icon = ICONS[section]
              return (
                <li key={section}>
                  <NavLink
                    to={sectionPath(section)}
                    end={section === 'dashboard'}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                        isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
                      )
                    }
                  >
                    <Icon className="size-4" aria-hidden />
                    {t(`employer.nav.${section}`)}
                  </NavLink>
                </li>
              )
            })}
          </ul>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-end gap-3 border-b px-4 py-3">
          {me.data && (
            <span className="mr-auto truncate text-sm text-muted-foreground">
              {me.data.name || me.data.email}
            </span>
          )}
          <LanguageSwitcher />
          <Button variant="ghost" size="sm" onClick={onLogout} disabled={logout.isPending}>
            <LogOut aria-hidden />
            {t('auth.logout')}
          </Button>
        </header>
        <main className="flex-1 px-4 py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
