import { useEffect, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  useAttendanceDay,
  useSaveToday,
  type AttendanceRow,
} from '@/features/attendance/api'
import { Icon } from '@/features/employer/ui/icon'
import { ConfirmDialog } from '@/features/employer/ui/modal'
import { useToast } from '@/features/employer/ui/panel'
import { Avatar, Kpi, LoadError, Loading, StatusPill } from '@/features/employer/ui/shared'
import { useGroups } from '@/features/groups/api'
import { addDays, longDate, money, num, todayIso } from '@/lib/format'

type Filter = 'all' | 'present' | 'absent'
/** Hours as typed, so "7." survives while it is being typed. */
type Draft = { sel: boolean; reg: string; ot: string }

const clampHours = (v: string) => Math.max(0, Math.min(24, parseFloat(v) || 0))
const hoursOut = (v: string) => String(Math.round(clampHours(v) * 100) / 100)
const earn = (d: Draft, row: AttendanceRow) =>
  clampHours(d.reg) * Number(row.effective_terms.rate) +
  clampHours(d.ot) * Number(row.effective_terms.ot_rate)
const isPresent = (row: AttendanceRow) => row.record?.status === 'present'

/**
 * The day sheet (design: viewAttendance, attRowHTML, renderAttBar, confirmAttendance).
 * Everyone is absent by default; tick who is present. Only today can be changed.
 */
export function AttendancePage() {
  const [date, setDate] = useState(todayIso)
  // A new day starts with a clean sheet: no half-ticked boxes carried over.
  return (
    <DaySheet
      key={date}
      date={date}
      setDate={(v) => setDate(v > todayIso() ? todayIso() : v)}
    />
  )
}

function DaySheet({ date, setDate }: { date: string; setDate: (date: string) => void }) {
  const { t, i18n } = useTranslation()
  const query = useAttendanceDay(date)
  const day = query.data
  const error = query.isError
  const lng = i18n.resolvedLanguage ?? 'en'
  const toast = useToast()
  const groups = useGroups()
  const save = useSaveToday()
  const today = todayIso()
  const isToday = date === today

  const [q, setQ] = useState('')
  const [group, setGroup] = useState('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [editing, setEditing] = useState<Set<number>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [flash, setFlash] = useState<Set<number>>(new Set())

  useEffect(() => {
    if (!flash.size) return
    const timer = setTimeout(() => setFlash(new Set()), 1600)
    return () => clearTimeout(timer)
  }, [flash])

  const editable = day?.editable ?? false
  const rows = day?.rows ?? []

  const draftFor = (row: AttendanceRow): Draft => {
    const saved = drafts[row.employment_id]
    if (saved) return saved
    const r = row.record
    return r && r.status === 'present'
      ? { sel: true, reg: num(r.regular_hours), ot: num(r.overtime_hours) }
      : { sel: false, reg: num(row.effective_terms.work_hours), ot: '0' }
  }
  const setDraft = (row: AttendanceRow, change: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [row.employment_id]: { ...draftFor(row), ...change } }))
  const isEditable = (row: AttendanceRow) =>
    editable && (!row.record || editing.has(row.employment_id))
  const isLocked = (row: AttendanceRow) => !!row.record && !editing.has(row.employment_id)

  const term = q.trim().toLowerCase()
  const digits = term.replace(/\D/g, '')
  const filtered = rows.filter(
    (r) =>
      (!term || r.name.toLowerCase().includes(term) || (digits && r.phone.includes(digits))) &&
      (group === 'all' ||
        (group === 'none' ? !r.effective_terms.group : String(r.effective_terms.group?.id) === group)),
  )
  const counts = {
    all: filtered.length,
    present: filtered.filter(isPresent).length,
    absent: filtered.filter((r) => !isPresent(r)).length,
  }
  const visible = filtered
    .filter((r) => filter === 'all' || (filter === 'present') === isPresent(r))
    .sort((a, b) => Number(isLocked(a)) - Number(isLocked(b)))

  const editableRows = rows.filter(isEditable)
  const selected = editableRows.filter((r) => draftFor(r).sel)
  const toAbsent = editableRows.filter((r) => editing.has(r.employment_id) && !draftFor(r).sel)
  const selectedTotal = selected.reduce((s, r) => s + earn(draftFor(r), r), 0)
  const visibleEditable = visible.filter(isEditable)
  const allOn = visibleEditable.length > 0 && visibleEditable.every((r) => draftFor(r).sel)
  const canSave = selected.length > 0 || editing.size > 0

  const selectAll = (on: boolean) =>
    setDrafts((all) => {
      const next = { ...all }
      visibleEditable.forEach((r) => {
        next[r.employment_id] = { ...draftFor(r), sel: on }
      })
      return next
    })

  const forget = (ids: number[]) => {
    setDrafts((all) => {
      const next = { ...all }
      ids.forEach((id) => delete next[id])
      return next
    })
    setEditing((all) => {
      const next = new Set(all)
      ids.forEach((id) => next.delete(id))
      return next
    })
  }

  const startEdit = (row: AttendanceRow) => {
    forget([row.employment_id])
    setEditing((all) => new Set(all).add(row.employment_id))
  }

  const review = () => {
    const bad = selected.find((r) => {
      const d = draftFor(r)
      const total = clampHours(d.reg) + clampHours(d.ot)
      return total > 24 || total === 0
    })
    if (bad) {
      toast(t('ep.att.checkHours', { name: bad.name }), t('ep.att.checkHoursSub'))
      return
    }
    if (!selected.length && !toAbsent.length) {
      forget([...editing])
      return
    }
    setConfirming(true)
  }

  const confirm = () => {
    const presentIds = selected.map((r) => r.employment_id)
    const absentIds = toAbsent.map((r) => r.employment_id)
    save.mutate(
      {
        date,
        present: selected.map((r) => {
          const d = draftFor(r)
          return {
            employment_id: r.employment_id,
            regular_hours: hoursOut(d.reg),
            overtime_hours: hoursOut(d.ot),
          }
        }),
        absent: absentIds,
      },
      {
        onSuccess: (result) => {
          setConfirming(false)
          if (result.kind === 'not-today') {
            toast(t('ep.att.dayChanged'), t('ep.att.dayChangedSub'))
            setDate(todayIso())
            return
          }
          forget([...presentIds, ...absentIds])
          setFlash(new Set([...presentIds, ...absentIds]))
          const sub = t('ep.att.earnedToday', { amount: money(selectedTotal) })
          toast(
            t('ep.att.markedPresent', { count: presentIds.length }),
            absentIds.length
              ? `${sub} · ${t('ep.att.changedCount', { count: absentIds.length })}`
              : sub,
          )
        },
        onError: () => toast(t('common.saveError')),
      },
    )
  }

  const summary = day?.summary
  const total = summary?.total ?? 0

  return (
    <>
      <div className="page-head att-head">
        <div style={{ minWidth: 0 }}>
          <h1>{t('employer.nav.attendance')}</h1>
          <p className="sub hide-m">{isToday ? t('ep.att.subToday') : t('ep.att.subPast')}</p>
          <div className="att-sum show-m">
            <b>{summary?.present ?? 0}</b> {t('ep.att.nPresent')} · <b>{summary?.absent ?? 0}</b>{' '}
            {t('ep.att.nAbsent')}
          </div>
        </div>
        <div className="date-bar">
          <button
            type="button"
            className="icon-btn bordered"
            onClick={() => setDate(addDays(date, -1))}
            aria-label={t('ep.att.prevDay')}
          >
            <Icon name="left" size={16} />
          </button>
          <input
            className="input"
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            aria-label={t('ep.att.dateLabel')}
          />
          <button
            type="button"
            className="icon-btn bordered"
            onClick={() => setDate(addDays(date, 1))}
            disabled={isToday}
            aria-label={t('ep.att.nextDay')}
          >
            <Icon name="right" size={16} />
          </button>
          {isToday ? (
            <span className="pill green hide-m">
              <span className="dot" />
              {t('ep.att.todayEditable')}
            </span>
          ) : (
            <button type="button" className="btn sm" onClick={() => setDate(today)}>
              {t('ep.today')}
            </button>
          )}
        </div>
      </div>

      {!isToday && (
        <div className="banner lock" style={{ marginBottom: 16 }}>
          <Icon name="lock" size={18} />
          <div>
            <b>{t('ep.att.lockedTitle', { date: longDate(date, lng) })}</b>
            {t('ep.att.lockedBody')}
          </div>
        </div>
      )}

      {error ? (
        <LoadError />
      ) : !day ? (
        <Loading />
      ) : (
        <>
          <div className="kpis c4 hide-m">
            <Kpi
              label={t('ep.att.totalEmployees')}
              value={total}
              foot={isToday ? t('ep.att.activeToday') : t('ep.att.onRoster')}
              icon="users"
              tone="slate"
            />
            <Kpi
              label={t('ep.att.present')}
              value={day.summary.present}
              foot={
                total ? t('ep.att.pctWorkforce', { pct: Math.round((day.summary.present / total) * 100) }) : '—'
              }
              icon="usercheck"
              tone="green"
              className={filter === 'present' ? 'sel' : ''}
              onClick={() => setFilter(filter === 'present' ? 'all' : 'present')}
            />
            <Kpi
              label={t('ep.att.absent')}
              value={day.summary.absent}
              foot={isToday ? t('ep.att.absentFootToday') : t('ep.att.absentFootPast')}
              icon="userx"
              tone="red"
              className={filter === 'absent' ? 'sel' : ''}
              onClick={() => setFilter(filter === 'absent' ? 'all' : 'absent')}
            />
            <Kpi
              label={t('ep.att.wages')}
              value={money(day.summary.wages)}
              foot={
                Number(day.summary.ot_hours)
                  ? t('ep.att.otIncluded', { hours: num(day.summary.ot_hours) })
                  : t('ep.att.noOt')
              }
              icon="coins"
              tone="brand"
            />
          </div>

          <section className="card flat-m">
            <div className="toolbar att-tools">
              <div className="search">
                <Icon name="search" size={16} />
                <input
                  className="input"
                  placeholder={t('ep.att.search')}
                  aria-label={t('ep.att.search')}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <select
                className="input"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                aria-label={t('ep.emp.groupFilter')}
              >
                <option value="all">{t('ep.allGroups')}</option>
                {groups.data?.map((g) => (
                  <option key={g.id} value={String(g.id)}>
                    {g.name}
                  </option>
                ))}
                <option value="none">{t('ep.noGroup')}</option>
              </select>
              <div className="chips" style={{ width: '100%' }}>
                {(['all', 'present', 'absent'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`chip ${filter === k ? 'on' : ''}`}
                    aria-pressed={filter === k}
                    onClick={() => setFilter(k)}
                  >
                    {k === 'all' ? t('employees.list.filter.all') : t(`ep.att.${k}`)}
                    <span className="n">{counts[k]}</span>
                  </button>
                ))}
              </div>
            </div>

            {editable && (
              <div className="att-bar">
                <label className="check">
                  <input
                    type="checkbox"
                    className="cb"
                    checked={allOn}
                    disabled={!visibleEditable.length}
                    onChange={(e) => selectAll(e.target.checked)}
                    aria-label={t('ep.att.selectAll')}
                  />
                  <span className="hide-m">{t('ep.att.selectAll')}</span>
                </label>
                <div className="info">
                  {selected.length ? (
                    <>
                      <b>{t('ep.att.nSelected', { count: selected.length })}</b> ·{' '}
                      {money(selectedTotal)}
                    </>
                  ) : editableRows.length ? (
                    t('ep.att.tick')
                  ) : (
                    t('ep.att.saved')
                  )}
                </div>
                <button type="button" className="btn primary sm" onClick={review} disabled={!canSave}>
                  <Icon name="check" size={15} />
                  {selected.length
                    ? t('ep.att.makePresentN', { count: selected.length })
                    : t('ep.att.makePresent')}
                </button>
              </div>
            )}

            <div className="att-row att-th">
              <div className="ar-c" />
              <div className="ar-p">{t('ep.att.colName')}</div>
              <div className="ar-h">{t('ep.att.colHours')}</div>
              <div className="ar-e">{t('ep.att.colEarned')}</div>
              <div className="ar-a" />
            </div>
            <div>
              {visible.length ? (
                visible.map((row) =>
                  isEditable(row) ? (
                    <EditRow
                      key={row.employment_id}
                      row={row}
                      draft={draftFor(row)}
                      flash={flash.has(row.employment_id)}
                      onChange={(change) => setDraft(row, change)}
                      onCancel={row.record ? () => forget([row.employment_id]) : undefined}
                    />
                  ) : (
                    <ReadRow
                      key={row.employment_id}
                      row={row}
                      flash={flash.has(row.employment_id)}
                      onEdit={editable ? () => startEdit(row) : undefined}
                    />
                  ),
                )
              ) : (
                <div className="empty">
                  <Icon name="search" size={28} />
                  <div>{t('ep.att.empty')}</div>
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {confirming && (
        <ConfirmDialog
          title={t('ep.att.confirmTitle')}
          confirmText={t('ep.att.confirm')}
          icon="usercheck"
          iconTone="t-green"
          busy={save.isPending}
          onConfirm={confirm}
          onClose={() => setConfirming(false)}
        >
          <p style={{ margin: 0 }} className="muted">
            {longDate(date, lng)}
          </p>
          {selected.length > 0 && (
            <div className="c-list">
              {selected.map((r) => {
                const d = draftFor(r)
                const terms = r.effective_terms
                return (
                  <div className="list-row" key={r.employment_id}>
                    <Avatar name={r.name} size="sm" />
                    <div className="grow">
                      <b>{r.name}</b>
                      <div className="small muted">
                        {t('ep.att.calcLine', { hours: hoursOut(d.reg), rate: money(terms.rate) })}
                        {clampHours(d.ot) > 0 &&
                          ` + ${t('ep.att.calcOt', { hours: hoursOut(d.ot), rate: money(terms.ot_rate) })}`}
                      </div>
                    </div>
                    <span className="amt">{money(earn(d, r))}</span>
                  </div>
                )
              })}
            </div>
          )}
          {toAbsent.length > 0 && (
            <div className="banner warn" style={{ marginTop: 12 }}>
              <Icon name="alert" size={16} />
              <div>{t('ep.att.willBeAbsent', { names: toAbsent.map((r) => r.name).join(', ') })}</div>
            </div>
          )}
          <dl className="summary">
            <dt>{t('ep.att.present')}</dt>
            <dd>{selected.length}</dd>
            {selected.some((r) => clampHours(draftFor(r).ot) > 0) && (
              <>
                <dt>{t('ep.att.overtime')}</dt>
                <dd>
                  {num(selected.reduce((s, r) => s + clampHours(draftFor(r).ot), 0))}h
                </dd>
              </>
            )}
            <div className="total">
              <span>{t('ep.att.earnedTodayLabel')}</span>
              <b>{money(selectedTotal)}</b>
            </div>
          </dl>
          <p className="small muted" style={{ margin: '10px 0 0' }}>
            {t('ep.att.confirmNote')}
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}

function Person({ row }: { row: AttendanceRow }) {
  const { t } = useTranslation()
  const terms = row.effective_terms
  return (
    <div className="ar-p person">
      <Avatar name={row.name} />
      <div style={{ minWidth: 0 }}>
        <div className="nm">{row.name}</div>
        <div className="meta">
          {terms.group?.name ?? t('ep.noGroup')} · {money(terms.rate)}/h
        </div>
      </div>
    </div>
  )
}

function Stepper({
  label,
  value,
  ot,
  less,
  more,
  onChange,
}: {
  label: string
  value: string
  ot?: boolean
  less: string
  more: string
  onChange: (value: string) => void
}) {
  const step = (delta: number) => onChange(String(clampHours(String(clampHours(value) + delta))))
  return (
    <div className={`hnum ${ot ? 'ot' : ''}`}>
      <label>{label}</label>
      <div className="stepper">
        <button type="button" onClick={() => step(-1)} aria-label={less}>
          −
        </button>
        <input
          className="input"
          inputMode="decimal"
          aria-label={label}
          value={value}
          onChange={(e) => {
            const v = e.target.value
            onChange(parseFloat(v) > 24 ? '24' : v)
          }}
        />
        <button type="button" onClick={() => step(1)} aria-label={more}>
          +
        </button>
      </div>
    </div>
  )
}

function EditRow({
  row,
  draft,
  flash,
  onChange,
  onCancel,
}: {
  row: AttendanceRow
  draft: Draft
  flash: boolean
  onChange: (change: Partial<Draft>) => void
  onCancel?: () => void
}) {
  const { t } = useTranslation()
  const toggle = () => onChange({ sel: !draft.sel })
  const onRowClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('input,button,.hours')) return
    toggle()
  }
  return (
    <div className={`att-row edit ${draft.sel ? 'on' : ''} ${flash ? 'flash' : ''}`} onClick={onRowClick}>
      <div className="ar-c">
        <input
          type="checkbox"
          className="cb"
          checked={draft.sel}
          onChange={toggle}
          aria-label={t('ep.att.markLabel', { name: row.name })}
        />
      </div>
      <Person row={row} />
      <div className="ar-h">
        {draft.sel ? (
          <div className="hours">
            <Stepper
              label={t('ep.att.regular')}
              value={draft.reg}
              less={t('ep.att.lessHours')}
              more={t('ep.att.moreHours')}
              onChange={(reg) => onChange({ reg })}
            />
            <Stepper
              ot
              label={t('ep.att.overtime')}
              value={draft.ot}
              less={t('ep.att.lessOt')}
              more={t('ep.att.moreOt')}
              onChange={(ot) => onChange({ ot })}
            />
          </div>
        ) : (
          <span className="no-hours">
            {row.record ? t('ep.att.willBeSavedAbsent') : t('ep.att.absent')}
          </span>
        )}
      </div>
      <div className="ar-e">
        <div className="earn">{money(draft.sel ? earn(draft, row) : 0)}</div>
      </div>
      <div className="ar-a">
        {onCancel && (
          <button type="button" className="btn sm" onClick={onCancel}>
            <Icon name="x" size={14} />
            {t('common.cancel')}
          </button>
        )}
      </div>
    </div>
  )
}

function ReadRow({
  row,
  flash,
  onEdit,
}: {
  row: AttendanceRow
  flash: boolean
  onEdit?: () => void
}) {
  const { t } = useTranslation()
  const r = row.record
  if (!r) {
    return (
      <div className="att-row">
        <div className="ar-c" />
        <Person row={row} />
        <div className="ar-h">
          <span className="no-hours">{t('ep.att.nothing')}</span>
        </div>
        <div className="ar-e">
          <div className="earn">{money(0)}</div>
        </div>
        <div className="ar-a" />
      </div>
    )
  }
  const present = r.status === 'present'
  return (
    <div className={`att-row ${flash ? 'flash' : ''}`}>
      <div className="ar-c">
        <span className={`st-ic ${r.status}`}>
          <Icon name={present ? 'check' : 'x'} size={13} />
        </span>
      </div>
      <Person row={row} />
      <div className="ar-h">
        <span className="ro-hours">
          <StatusPill status={r.status} />
          {present && (
            <>
              <b className="num-t">{num(r.regular_hours)}h</b>
              {Number(r.overtime_hours) > 0 && (
                <span className="pill violet">
                  {t('ep.att.otPill', { hours: num(r.overtime_hours) })}
                </span>
              )}
            </>
          )}
        </span>
      </div>
      <div className="ar-e">
        <div className="earn">{money(r.earned)}</div>
      </div>
      <div className="ar-a">
        {onEdit && (
          <button type="button" className="btn sm" onClick={onEdit}>
            <Icon name="edit" size={14} />
            {t('employees.profile.edit')}
          </button>
        )}
      </div>
    </div>
  )
}
