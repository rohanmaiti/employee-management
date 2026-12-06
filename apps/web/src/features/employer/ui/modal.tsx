import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from '@/features/employer/ui/icon'
import { usePanel } from '@/features/employer/ui/panel'

/**
 * A dialog. At ≤720px the CSS turns it into a bottom sheet with a drag handle.
 * Esc and a click on the backdrop close it; focus moves into it on open.
 */
export function Modal({
  title,
  sub,
  size,
  onClose,
  children,
  foot,
  initialFocus,
}: {
  title: ReactNode
  sub?: ReactNode
  size?: 'sm' | 'lg'
  onClose: () => void
  children: ReactNode
  foot: ReactNode
  /** CSS selector of the element to focus on open (desktop only); default the dialog. */
  initialFocus?: string
}) {
  const { t } = useTranslation()
  const { portal } = usePanel()
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    document.documentElement.classList.add('ep-lock')
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    const target =
      initialFocus && !window.matchMedia('(max-width:720px)').matches
        ? ref.current?.querySelector<HTMLElement>(initialFocus)
        : null
    ;(target ?? ref.current)?.focus()
    return () => {
      document.documentElement.classList.remove('ep-lock')
      document.removeEventListener('keydown', onKey)
    }
    // Focus only once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dialog = (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={ref}
        className={`modal ${size ?? ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ outline: 'none' }}
      >
        <div className="modal-head">
          <div>
            <h3 id={titleId}>{title}</h3>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('ep.close')}>
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-foot">{foot}</div>
      </div>
    </div>
  )
  return portal ? createPortal(dialog, portal) : dialog
}

/** A small "are you sure?" dialog: icon, body, Cancel and a confirm button. */
export function ConfirmDialog({
  title,
  children,
  confirmText,
  tone = 'primary',
  icon = 'check',
  iconTone = 't-brand',
  busy,
  onConfirm,
  onClose,
}: {
  title: ReactNode
  children: ReactNode
  confirmText: string
  tone?: 'primary' | 'danger'
  icon?: IconName
  iconTone?: string
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal
      size="sm"
      title={title}
      onClose={onClose}
      initialFocus="#confirm-btn"
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`btn ${tone}`}
            id="confirm-btn"
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmText}
          </button>
        </>
      }
    >
      <div className={iconTone}>
        <div className="confirm-ic k-ic">
          <Icon name={icon} size={22} />
        </div>
      </div>
      {children}
    </Modal>
  )
}
