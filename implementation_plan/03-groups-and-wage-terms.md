# Step 3 — Groups and wage terms

**Goal:** employers can set hourly rate, default working hours and default OT hours per employee or per group, with group values inherited.

## Data
- `groups`: `id`, `employer_id`, `name` (unique per employer), `hourly_rate`, `default_work_hours`, `default_ot_hours` (default 0).
- `employments.group_id`, `hourly_rate`, `default_work_hours`, `default_ot_hours` (added in Step 2) are now used. An employee is in at most one group per employer.

The two hour fields are **defaults only**: they prefill the attendance record in Step 4, where they can be changed for any day. They do not cap or reclassify hours. There is no overtime rate: OT hours are paid at the same hourly rate.

## Effective terms
`services/terms.py` — one function used everywhere:

```
effective(employment) -> {hourly_rate, default_work_hours, default_ot_hours,
                          source per field}
    field = employment.field if set, else group.field, else None
```

An employment with no rate from either source is "terms not set"; attendance can still be marked, but the UI warns and earnings are 0 until a rate exists.

## API
| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/groups` | List (with member count) / create |
| GET / PATCH / DELETE | `/groups/{id}` | Detail with members / edit / delete |
| PUT | `/groups/{id}/members` | Set members (list of employment ids) |
| PATCH | `/employees/{employment_id}/terms` | Set or clear the per-employee override and group |

- Employee responses now include `effective_terms` with the source of each value (`own` | `group`).
- Deleting a group ungroups its members; it does not delete them. Members without their own rate become "terms not set".
- Validation: rate > 0, hours ≥ 0, `default_work_hours + default_ot_hours` ≤ 24.

## Web
- Groups list and group page: name, hourly rate, default working hours, default OT hours, member picker.
- Employee profile → Wage tab: group selector plus override fields, each showing "inherited from *Group*" when empty.
- Employees list shows group and effective hourly rate.

## Tests
- Resolution: own value wins; falls back to group; none → not set.
- Changing a group's rate or default hours changes effective values for members without an override and not for those with one.
- Moving an employee between groups; deleting a group.
- Cannot add another employer's employment to my group.

## Done when
Changing a group's rate or default hours updates what is shown for inheriting members, while overridden members keep theirs.
