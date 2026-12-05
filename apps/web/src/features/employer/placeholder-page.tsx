import { useTranslation } from 'react-i18next'

import type { EmployerSection } from '@/features/employer/sections'

/** Stand-in for a section that a later build step fills in. */
export function PlaceholderPage({ section }: { section: EmployerSection }) {
  const { t } = useTranslation()
  return (
    <section>
      <h1 className="text-xl font-semibold">{t(`employer.nav.${section}`)}</h1>
      <p className="mt-2 text-muted-foreground">{t('employer.comingSoon')}</p>
    </section>
  )
}
