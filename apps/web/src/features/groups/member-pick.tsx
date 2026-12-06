import { useTranslation } from 'react-i18next'

import { useEmployees } from '@/features/employees/api'
import { Avatar } from '@/features/employer/ui/shared'

/**
 * Checklist of active employees not in `groupId`. People already in another group are
 * shown disabled: a person can be in one group at most.
 */
export function MemberPick({
  groupId,
  selected,
  onChange,
}: {
  groupId: number | null
  selected: Set<number>
  onChange: (next: Set<number>) => void
}) {
  const { t } = useTranslation()
  const employees = useEmployees({ status: 'active', pageSize: 100 })
  const rows = (employees.data?.items ?? [])
    .filter((e) => groupId === null || e.group_id !== groupId)
    .sort((a, b) => Number(a.group_id != null) - Number(b.group_id != null))

  if (employees.data && rows.length === 0)
    return (
      <div className="member-pick">
        <div className="empty">{t('ep.grp.noneAvailable')}</div>
      </div>
    )

  return (
    <div className="member-pick">
      {rows.map((e) => {
        const group = e.effective_terms.group
        const toggle = (on: boolean) => {
          const next = new Set(selected)
          if (on) next.add(e.id)
          else next.delete(e.id)
          onChange(next)
        }
        return (
          <label key={e.id} className={group ? 'dis' : ''}>
            <input
              type="checkbox"
              className="cb"
              disabled={!!group}
              checked={selected.has(e.id)}
              onChange={(ev) => toggle(ev.target.checked)}
            />
            <Avatar name={e.name} size="sm" />
            <span style={{ flex: 1 }}>
              <b>{e.name}</b>
              <span className="small muted" style={{ display: 'block' }}>
                {group ? t('ep.grp.alreadyIn', { name: group.name }) : t('ep.noGroup')}
              </span>
            </span>
          </label>
        )
      })}
    </div>
  )
}
