import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from '@/features/employer/ui/icon'
import { usePanel } from '@/features/employer/ui/panel'

let locks = 0
let savedScrollY = 0

/**
 * Stop the page behind an open dialog from scrolling. `overflow: hidden` alone is not
 * enough on phones: when a field in a sheet gets focus, iOS still scrolls a long page
 * (an employee profile, say) to "reveal" it, and the sheet ends up behind the keyboard.
 * Pinning the body with `position: fixed` leaves the page nothing to scroll; the scroll
 * position is put back on close. Nested dialogs share one lock.
 */
function lockPageScroll() {
  const html = document.documentElement
  const body = document.body
  if (locks++ === 0) {
    savedScrollY = window.scrollY
    html.classList.add('ep-lock')
    Object.assign(body.style, {
      position: 'fixed',
      top: `-${savedScrollY}px`,
      left: '0',
      right: '0',
      width: '100%',
    })
  }
  return () => {
    if (--locks > 0) return
    html.classList.remove('ep-lock')
    Object.assign(body.style, { position: '', top: '', left: '', right: '', width: '' })
    if (window.scrollY !== savedScrollY) window.scrollTo(0, savedScrollY)
  }
}

/**
 * A dialog. At ≤720px the CSS turns it into a bottom sheet with a drag handle.
 * Esc and a click on the backdrop close it; focus moves into it on open.
 *
 * Phones' on-screen keyboards cover the page instead of resizing it, so the overlay
 * follows the visual viewport (`--vv-top` / `--vv-h`): the sheet sits just above the
 * keyboard. A focused field (or the search picker it belongs to) is scrolled into view.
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
  /** `tall`: on phones, while a field is being typed in, the sheet grows to full height
   *  so its fields sit high on the screen, clear of the keyboard. */
  size?: 'sm' | 'lg' | 'tall'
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
  const overlayRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const unlock = lockPageScroll()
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
      unlock()
      document.removeEventListener('keydown', onKey)
    }
    // Focus only once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const vv = window.visualViewport
    const overlay = overlayRef.current
    if (!vv || !overlay) return
    const fit = () => {
      overlay.style.setProperty('--vv-top', `${vv.offsetTop}px`)
      overlay.style.setProperty('--vv-h', `${vv.height}px`)
    }
    fit()
    vv.addEventListener('resize', fit)
    vv.addEventListener('scroll', fit)
    return () => {
      vv.removeEventListener('resize', fit)
      vv.removeEventListener('scroll', fit)
    }
  }, [])

  const [typing, setTyping] = useState(false)
  const isTypingField = (el: EventTarget | null) =>
    el instanceof HTMLInputElement
      ? !['checkbox', 'radio', 'date', 'button', 'submit'].includes(el.type)
      : el instanceof HTMLTextAreaElement
  const unreveal = (e: FocusEvent<HTMLDivElement>) => {
    if (!isTypingField(e.relatedTarget)) setTyping(false)
  }

  const reveal = (e: FocusEvent<HTMLDivElement>) => {
    const field = e.target
    if (!window.matchMedia('(max-width:720px)').matches) return
    if (size === 'tall' && isTypingField(field)) setTyping(true)
    if (!field.matches('input, textarea, select')) return
    // Wait for the keyboard to open and the sheet to move, then bring the field into
    // view. In a search picker, show the picker from its top so the results are visible.
    window.setTimeout(() => {
      const picker = field.closest('.picker')
      ;(picker ?? field).scrollIntoView?.({ block: picker ? 'start' : 'nearest', behavior: 'smooth' })
    }, 300)
  }
  const dialog = (
    <div
      ref={overlayRef}
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={ref}
        className={`modal ${size ?? ''}${typing ? ' typing' : ''}`}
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
        <div className="modal-body" onFocus={reveal} onBlur={unreveal}>
          {children}
        </div>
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
