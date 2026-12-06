/**
 * Panel-wide services for the employer shell: toasts, the breadcrumb name of the page
 * being viewed, and the element modals render into (inside `.ep`, so they get its styles).
 */
import { createContext, useContext, useEffect } from 'react'

export type ToastTone = 'ok' | 'error'

export interface Toast {
  id: number
  message: string
  sub?: string
  tone: ToastTone
}

export interface PanelContextValue {
  /** A success / info toast (green tick). */
  toast: (message: string, sub?: string) => void
  /** A problem toast (red "!"): validation errors, failed saves, refused actions. */
  toastError: (message: string, sub?: string) => void
  setCrumb: (name: string | null) => void
  portal: HTMLElement | null
}

export const PanelContext = createContext<PanelContextValue>({
  toast: () => {},
  toastError: () => {},
  setCrumb: () => {},
  portal: null,
})

export function usePanel() {
  return useContext(PanelContext)
}

export const useToast = () => usePanel().toast
export const useErrorToast = () => usePanel().toastError

/** Detail pages call this so the top bar shows "Section › {name}". */
export function useCrumb(name: string | null | undefined) {
  const { setCrumb } = usePanel()
  useEffect(() => {
    setCrumb(name ?? null)
    return () => setCrumb(null)
  }, [name, setCrumb])
}
