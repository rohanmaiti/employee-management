import { useTranslation } from 'react-i18next'

import { Icon } from '@/features/employer/ui/icon'
import { mailtoUrl, OWNER, whatsappUrl } from '@/lib/owner'

/** Help: who to contact, with one-tap WhatsApp and email. */
export function HelpPage() {
  const { t } = useTranslation()

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('help.title')}</h1>
          <p className="sub">{t('help.sub')}</p>
        </div>
      </div>

      <div className="card prof-page">
        <div className="card-body">
          <p style={{ marginBottom: 16 }}>{t('help.contactLead', { name: OWNER.name })}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <a
              className="btn primary block"
              href={whatsappUrl(t('help.whatsappText'))}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="chat" size={16} />
              {t('help.whatsapp', { phone: OWNER.phone })}
            </a>
            <a className="btn block" href={mailtoUrl(t('help.emailSubject'))}>
              <Icon name="mail" size={16} />
              {t('help.email', { email: OWNER.email })}
            </a>
          </div>
        </div>
      </div>
    </>
  )
}
