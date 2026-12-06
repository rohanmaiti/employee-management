import { useTranslation } from 'react-i18next'

import type { EmployerSection } from '@/features/employer/sections'
import { Icon } from '@/features/employer/ui/icon'

/** Stand-in for a section that a later build step fills in. */
export function PlaceholderPage({ section }: { section: EmployerSection }) {
  const { t } = useTranslation()
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t(`employer.nav.${section}`)}</h1>
        </div>
      </div>
      <section className="card empty">
        <Icon name="hourglass" size={28} />
        <div>{t('employer.comingSoon')}</div>
      </section>
    </>
  )
}
