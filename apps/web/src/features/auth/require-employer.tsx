import { Navigate, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'

import { useMe } from '@/features/auth/use-me'

/** Route guard for /employer/*: sends anyone without an employer session to /login. */
export function RequireEmployer() {
  const { t } = useTranslation()
  const me = useMe()

  if (me.isPending) {
    return (
      <p role="status" className="p-8 text-muted-foreground">
        {t('common.loading')}
      </p>
    )
  }
  if (me.isError) {
    return (
      <p role="alert" className="p-8 text-destructive">
        {t('common.loadError')}
      </p>
    )
  }
  if (me.data?.role !== 'employer') {
    return <Navigate to="/login" replace />
  }
  return <Outlet />
}
