import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { api } from '@/api/client'
import { useGroupsEnabled } from '@/features/auth/use-me'
import { Icon } from '@/features/employer/ui/icon'
import { Avatar, BalanceTag } from '@/features/employer/ui/shared'
import { formatPhone, money } from '@/lib/format'

const DEBOUNCE_MS = 150

function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [value])
  return debounced
}

/** The top bar's search over employees and groups. ⌘/Ctrl+K focuses it. */
export function GlobalSearch() {
  const { t } = useTranslation()
  const groupsEnabled = useGroupsEnabled()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const q = useDebounced(value.trim())

  const results = useQuery({
    queryKey: ['search', q],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/search', { params: { query: { q } } })
      if (!data) throw new Error(`GET /search failed: ${response.status}`)
      return data
    },
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const items = [
    ...(results.data?.employees ?? []).map((e) => ({
      key: `e${e.employment_id}`,
      href: `/employer/employees/${e.employment_id}`,
    })),
    ...(results.data?.groups ?? []).map((g) => ({ key: `g${g.id}`, href: `/employer/groups/${g.id}` })),
  ]

  const close = (clear: boolean) => {
    setOpen(false)
    if (clear) {
      setValue('')
      input.current?.blur()
    }
  }
  const go = (href: string) => {
    close(true)
    void navigate(href)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      setHighlight((i) => Math.min(items.length - 1, i + 1))
      e.preventDefault()
    } else if (e.key === 'ArrowUp') {
      setHighlight((i) => Math.max(0, i - 1))
      e.preventDefault()
    } else if (e.key === 'Enter' && items[highlight]) {
      e.preventDefault()
      go(items[highlight].href)
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      close(true)
    }
  }

  const showDrop = open && value.trim().length > 0 && results.data !== undefined
  let index = 0
  const row = (href: string, children: React.ReactNode) => {
    const i = index++
    return (
      <a
        key={href}
        className={`gs-item ${i === highlight ? 'hl' : ''}`}
        href={href}
        role="option"
        aria-selected={i === highlight}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault()
          go(href)
        }}
      >
        {children}
      </a>
    )
  }

  const employees = results.data?.employees ?? []
  const groups = results.data?.groups ?? []

  return (
    <div className="gsearch">
      <Icon name="search" size={16} />
      <input
        ref={input}
        type="search"
        placeholder={t('ep.search.placeholder')}
        autoComplete="off"
        aria-label={t('ep.search.label')}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          setHighlight(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
      />
      <kbd>⌘K</kbd>
      <div className={`gs-drop ${showDrop ? 'open' : ''}`} role="listbox">
        {showDrop && (
          <>
            {employees.length > 0 && <div className="gs-h">{t('employer.nav.employees')}</div>}
            {employees.map((e) =>
              row(
                `/employer/employees/${e.employment_id}`,
                <>
                  <Avatar name={e.name} size="sm" />
                  <span className="t">
                    <b>{e.name}</b>
                    <span className="s">
                      {formatPhone(e.phone)}
                      {groupsEnabled && <> · {e.group_name ?? t('ep.noGroup')}</>}
                    </span>
                  </span>
                  <BalanceTag balance={e.balance} />
                </>,
              ),
            )}
            {groups.length > 0 && <div className="gs-h">{t('employer.nav.groups')}</div>}
            {groups.map((g) =>
              row(
                `/employer/groups/${g.id}`,
                <>
                  <div className="avatar sm" style={{ background: g.color, color: '#fff' }}>
                    <Icon name="layers" size={14} />
                  </div>
                  <span className="t">
                    <b>{g.name}</b>
                    <span className="s">
                      {t('ep.search.groupMeta', { count: g.member_count, rate: money(g.rate) })}
                    </span>
                  </span>
                </>,
              ),
            )}
            {employees.length + groups.length === 0 && (
              <div className="gs-empty">{t('ep.search.empty')}</div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
