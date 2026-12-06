/**
 * Panel-wide services for the employer shell: toasts, the breadcrumb name of the page
 * being viewed, and the element modals render into (inside `.ep`, so they get its styles).
 */
import { createContext, useContext, useEffect } from 'react'

export interface Toast {
  id: number
  message: string
  sub?: string
}

export interface PanelContextValue {
  toast: (message: string, sub?: string) => void
  setCrumb: (name: string | null) => void
  portal: HTMLElement | null
}

export const PanelContext = createContext<PanelContextValue>({
  toast: () => {},
  setCrumb: () => {},
  portal: null,
})

export function usePanel() {
  return useContext(PanelContext)
}

export const useToast = () => usePanel().toast

/** Detail pages call this so the top bar shows "Section › {name}". */
export function useCrumb(name: string | null | undefined) {
  const { setCrumb } = usePanel()
  useEffect(() => {
    setCrumb(name ?? null)
    return () => setCrumb(null)
  }, [name, setCrumb])
}
