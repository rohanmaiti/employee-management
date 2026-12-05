import { Navigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useMe } from '@/features/auth/use-me'

// A full-page navigation: the API redirects to Google and back.
const GOOGLE_LOGIN_URL = '/api/v1/auth/google/login'

const KNOWN_ERRORS = ['not_allowed', 'oauth_failed'] as const
type LoginError = (typeof KNOWN_ERRORS)[number]

export function LoginPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const me = useMe()

  if (me.data?.role === 'employer') {
    return <Navigate to="/employer" replace />
  }

  const errorParam = params.get('error')
  const error = KNOWN_ERRORS.includes(errorParam as LoginError) ? (errorParam as LoginError) : null

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>{t('login.heading')}</CardTitle>
        <CardDescription>{t('login.intro')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            {t(`login.error.${error}`)}
          </p>
        )}
        <Button asChild size="lg">
          <a href={GOOGLE_LOGIN_URL}>{t('login.google')}</a>
        </Button>
        <p className="text-sm text-muted-foreground">{t('login.contactUs')}</p>
      </CardContent>
    </Card>
  )
}
