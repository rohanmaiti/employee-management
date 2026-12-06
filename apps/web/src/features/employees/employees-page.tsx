import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { useGroupsEnabled } from '@/features/auth/use-me'
import { useEmployees, type EmploymentStatus } from '@/features/employees/api'
import { EmployeeFormModal } from '@/features/employees/employee-form'
import { Icon } from '@/features/employer/ui/icon'
import { Avatar, BalanceTag, GroupChip, LoadError, StatusPill } from '@/features/employer/ui/shared'
import { useGroups } from '@/features/groups/api'
import { formatPhone, money, num } from '@/lib/format'

type StatusFilter = EmploymentStatus | 'all'
const STATUS_FILTERS: StatusFilter[] = ['active', 'inactive', 'all']

/** The employees list (design: viewEmployees, empListHTML). */
export function EmployeesPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('active')
  const [adding, setAdding] = useState(false)

  const groups = useGroups()
  const groupsEnabled = useGroupsEnabled()
  const list = useEmployees({
    search: search.trim(),
    status: status === 'all' ? undefined : status,
    group: group === 'all' ? undefined : group,
  })
  const activeCount = useEmployees({ status: 'active', pageSize: 1 }).data?.total
  const inactiveCount = useEmployees({ status: 'inactive', pageSize: 1 }).data?.total

  return (
    <div className="fill-m">
      <div className="page-head">
        <div className="title-row">
          <h1>{t('employer.nav.employees')}</h1>
          <p className="sub">
            {t('ep.emp.counts', { active: activeCount ?? '–', inactive: inactiveCount ?? '–' })}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn primary" onClick={() => setAdding(true)}>
            <Icon name="userplus" />
            {t('employees.add.button')}
          </button>
        </div>
      </div>
      <section className="card flat-m">
        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={16} />
            <input
              className="input"
              placeholder={t('ep.emp.search')}
              aria-label={t('ep.emp.search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {groupsEnabled && (
            <select
              className="input"
              aria-label={t('ep.emp.groupFilter')}
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="all">{t('ep.allGroups')}</option>
              {groups.data?.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.name}
                </option>
              ))}
              <option value="none">{t('ep.noGroup')}</option>
            </select>
          )}
          <div className="seg" role="group" aria-label={t('employees.list.statusFilter')}>
            {STATUS_FILTERS.map((s) => (
              <button
                key={s}
                type="button"
                className={status === s ? 'on' : ''}
                aria-pressed={status === s}
                onClick={() => setStatus(s)}
              >
                {t(`employees.list.filter.${s}`)}
              </button>
            ))}
          </div>
        </div>
        {list.isError ? (
          <LoadError />
        ) : !list.data ? (
          <div className="empty" role="status">
            {t('common.loading')}
          </div>
        ) : list.data.items.length === 0 ? (
          <div className="empty">
            <Icon name="search" size={28} />
            <div className="strong" style={{ color: 'var(--text)' }}>
              {t('ep.emp.empty')}
            </div>
            <div>{t('ep.emp.emptyHint')}</div>
          </div>
        ) : (
          <div className="table-wrap scroll-m">
            <table className="table list-m">
              <thead>
                <tr>
                  <th>{t('ep.emp.col.employee')}</th>
                  {groupsEnabled && <th>{t('ep.emp.col.group')}</th>}
                  <th>{t('ep.terms.rate')}</th>
                  <th>{t('ep.terms.otRate')}</th>
                  <th>{t('ep.emp.col.workHrs')}</th>
                  <th>{t('ep.emp.col.today')}</th>
                  <th className="r">{t('ep.emp.col.due')}</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((e) => {
                  const terms = e.effective_terms
                  const open = () => void navigate(`/employer/employees/${e.id}`)
                  const inactive = e.status === 'inactive'
                  return (
                    <tr
                      key={e.id}
                      className="click"
                      onClick={open}
                      tabIndex={0}
                      role="link"
                      onKeyDown={(ev) => ev.key === 'Enter' && open()}
                    >
                      <td className="c-main">
                        <div className="person">
                          <Avatar name={e.name} />
                          <div style={{ minWidth: 0 }}>
                            <div className="nm">
                              {e.name}{' '}
                              {inactive && (
                                <span className="pill slate" style={{ height: 20, fontSize: 11 }}>
                                  {t('employees.status.inactive')}
                                </span>
                              )}
                            </div>
                            <div className="meta">{formatPhone(e.phone)}</div>
                            <div className="m-meta">
                              {groupsEnabled && <>{terms.group?.name ?? t('ep.noGroup')} · </>}
                              {money(terms.rate)}/h ·{' '}
                              {inactive
                                ? t('employees.status.inactive')
                                : t(`ep.emp.today.${e.today_status}`)}
                            </div>
                          </div>
                        </div>
                      </td>
                      {groupsEnabled && (
                        <td>
                          <GroupChip group={terms.group ?? null} />
                        </td>
                      )}
                      <td className="num-t strong">{money(terms.rate)}</td>
                      <td className="num-t">{money(terms.ot_rate)}</td>
                      <td className="num-t">{num(terms.work_hours)}h</td>
                      <td>
                        {inactive ? (
                          <span className="muted">—</span>
                        ) : (
                          <StatusPill status={e.today_status} />
                        )}
                      </td>
                      <td className="r c-end">
                        <BalanceTag balance={e.balance} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {adding && <EmployeeFormModal onClose={() => setAdding(false)} />}
    </div>
  )
}
