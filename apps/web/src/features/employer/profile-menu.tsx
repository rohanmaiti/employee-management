import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { useLogout } from '@/features/auth/use-me'
import { Icon } from '@/features/employer/ui/icon'

/**
 * The employer's account menu: Profile, Help and Log out. In the phone top bar it hangs from
 * the avatar; in the desktop sidebar footer it opens upwards from the user row.
 */
export function ProfileMenu({
  trigger,
  triggerClassName,
  placement,
  label,
}: {
  trigger: ReactNode
  triggerClassName?: string
  placement: 'down' | 'up'
  label: string
}) {
  const { t } = useTranslation()
  const logout = useLogout()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onLogout = () =>
    logout.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })

  return (
    <div className={`pmenu ${placement}`} ref={ref}>
      <button
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </button>
      {open && (
        <div className="pmenu-pop" role="menu" id={menuId}>
          <Link role="menuitem" to="/employer/profile" onClick={() => setOpen(false)}>
            <Icon name="user" size={16} />
            {t('ep.profile.title')}
          </Link>
          <Link role="menuitem" to="/employer/help" onClick={() => setOpen(false)}>
            <Icon name="info" size={16} />
            {t('help.title')}
          </Link>
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={onLogout}
            disabled={logout.isPending}
          >
            <Icon name="logout" size={16} />
            {t('auth.logout')}
          </button>
        </div>
      )}
    </div>
  )
}
