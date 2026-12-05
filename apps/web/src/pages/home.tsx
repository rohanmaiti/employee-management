import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      // A 503 (database down) comes back as `error`, not a thrown exception.
      const { data } = await api.GET('/api/v1/health')
      return data?.status === 'ok' ? 'ok' : 'down'
    },
    retry: false,
  })
}

export function HomePage() {
  const { t } = useTranslation()
  const health = useHealth()

  const status = health.isPending ? 'checking' : health.data === 'ok' ? 'ok' : 'down'

  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>{t('home.heading')}</CardTitle>
        <CardDescription>{t('home.intro')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p role="status" className={status === 'down' ? 'text-destructive' : undefined}>
          {t('home.apiStatus', { status: t(`home.status.${status}`) })}
        </p>
        <Button asChild>
          <Link to="/login">{t('home.signIn')}</Link>
        </Button>
      </CardContent>
    </Card>
  )
}
