# Step 3 — Groups and wage terms

**Goal:** employers group employees under shared wage terms (hourly rate, OT rate, working hours), with a colour and a settings history; group members are locked to the group's terms. Also adds the global search. Screens and API follow `design/employer-panel/SPEC.md` §3 (global search), §4.5–4.7, §6.3 and §6.6.

## Data
- `groups`: `id`, `employer_id`, `name` (unique per employer), `color` (one of the 8 swatches), `rate`, `ot_rate` (nullable = same as rate), `work_hours`, `created_at`.
- `group_events`: `id`, `group_id`, `kind` (`created`|`update`|`members`), `title`, `note`, `changes` (`[{field, from, to}]`), `created_at`.
- `employments.group_id` now has a foreign key to `groups`. An employee is in at most one group per employer.
- No `default_ot_hours` on groups: OT always prefills as 0.

The working hours prefill the attendance record in Step 4, where they can be changed for today. They do not cap or reclassify hours.

## Effective terms
`services/terms.py` — one function used everywhere:

```
effective(employment) -> {rate, ot_rate, work_hours, source, group}
    in a group:  rate = group.rate, ot_rate = group.ot_rate ?? group.rate,
                 work_hours = group.work_hours, source = "group"
    otherwise:   the employment's own values (ot_rate empty = rate), source = "own"
```

Shape: `{ rate, ot_rate, work_hours, source: "group" | "own", group: {id, name, color} | null }`.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/groups` | `[{id, name, color, rate, ot_rate, work_hours, created_at, member_count, member_preview (first 4), due_total}]` |
| POST | `/groups` | `{name, color, rate, ot_rate?, work_hours, employment_ids?}`. Writes a `created` event and a `members` event |
| GET | `/groups/{id}` | Group, `kpis {member_count, paid_all_time, paid_this_month, pending_total, overpaid_total}`, `members: [{employment_id, name, balance}]` |
| PATCH | `/groups/{id}` | `{name?, color?, rate?, ot_rate?, work_hours?}`. Writes an `update` event with `changes` |
| GET | `/groups/{id}/events` | Settings history, newest first: `[{kind, title, note, changes, created_at}]` |
| POST | `/groups/{id}/members` | `{employment_ids}`. Clears the members' own terms |
| DELETE | `/groups/{id}/members/{employment_id}` | Copies the current group terms onto the employment, then ungroups it |
| GET | `/groups/{id}/payouts` | `[{batch_id, date, note, employee_count, total}]` (empty until Step 5) |
| GET | `/search?q=` | `{ employees: [{employment_id, name, phone, group_name, balance}] ≤6, groups: [{id, name, color, member_count, rate}] ≤3 }` |

- Adding a member who already has a group → 409 (on `POST /groups` and `POST /groups/{id}/members`).
- `PATCH /employees/{id}` with `group_id` (Step 2 route) follows the same rules: joining clears own terms, leaving copies the group's terms; both write `group_events`.
- Name, rate and work hours are required on create. Validation: rate > 0, `ot_rate` > 0 if given, work hours ≥ 0 and ≤ 24.
- A new group takes the next colour in the swatch list by default.
- Search: from 1 character; a digit query of 3+ characters also matches phones. No Aadhaar in results.
- Money values that depend on attendance and payments (`due_total`, `kpis`, `balance`) read 0 until Steps 4–5.

## Web
- Groups list: header copy, info banner listing active employees with no group, card grid (colour strip, name, members · created date, avatar stack, rate / OT / work tiles, due footer), dashed "New group" card.
- Create group modal: name, colour swatches, wage terms (OT rate mirrors the rate until edited, work hours default 8), members checklist with already-grouped people disabled ("Already in {group} — remove there first").
- Group detail: header with **Add members** and **Pay group** (Pay group is wired in Step 5), 4 KPI cards, default wage terms form with a "Update group terms?" confirm showing the diff, settings history timeline, members table with **Remove** (confirm), group payouts list.
- Add members modal with the same checklist rules.
- Employee add/edit modal: picking a group fills in and locks the three term fields.
- Global search in the top bar (⌘/Ctrl+K, ↑/↓, Enter, Esc), with Employees and Groups sections.

## Tests
- Effective terms: group member gets the group's values (ot_rate falls back to rate); ungrouped gets own values.
- Changing a group's terms changes effective terms for all members and writes an `update` event.
- Adding an already-grouped employment → 409; removing a member copies the group terms onto them.
- Events: `created`, `members` and `update` entries, newest first.
- Group name unique per employer.
- Search matches name, phone (3+ digits) and group name; scoped to the employer.
- Cannot add another employer's employment to my group; another employer's group id → 404 on every route.

## Done when
Changing a group's terms updates what every member shows and appears in the settings history; a member already in a group cannot be added to another; and a removed member keeps the group's terms as their own.
