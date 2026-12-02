# Step 4 — Attendance

**Goal:** employers record daily attendance with working hours and OT hours; earnings are calculated per hour and frozen per day.

## Data
`attendance`: `id`, `employment_id`, `date`, `status` (`present`|`absent`|`leave`), `regular_hours`, `overtime_hours`, `earned_amount`. Unique on (`employment_id`, `date`).

## Hours
- `regular_hours` and `overtime_hours` are two separate inputs.
- Both are **prefilled** from the employee's effective `default_work_hours` and `default_ot_hours`, and both are **editable** for that record.
- Nothing is derived by threshold: what the employer enters is what is stored and paid.

## Earnings calculation (`services/wages.py`)
Computed when a row is saved, from the effective rate at that moment:

```
earned_amount = (regular_hours + overtime_hours) * rate
```

- OT hours are paid at the same hourly rate. They are stored separately only so totals can show working hours and OT hours apart.
- `absent` / `leave` → hours and earnings are zero.
- Use `Decimal`; hours allow fractions (e.g. 7.5); round `earned_amount` to 2 places.
- The stored value is a snapshot. A later wage change does not alter past days. Re-saving a day recomputes that day with the current rate.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/attendance?date=&group_id=` | Day sheet: every active employee with that day's entry, or their defaults if unmarked |
| PUT | `/attendance` | Bulk upsert for one date: `[{employment_id, status, regular_hours, overtime_hours}]` |
| GET | `/employees/{employment_id}/attendance?month=YYYY-MM` | Month view with totals |

- Future dates are rejected. Dates before `joined_at` are rejected.
- For `present`: hours ≥ 0 and `regular_hours + overtime_hours` ≤ 24. If hours are omitted, the server applies the defaults.
- Bulk upsert is one transaction.

## Web
- Attendance page: date picker (default today), group filter, table of employees with status toggle, **Working hours** input and **OT hours** input, both prefilled.
- "Mark all present" marks everyone with their default working and OT hours; any row can then be adjusted.
- Each row shows that day's earnings as you type.
- Employee profile → Attendance tab: month calendar, totals for days present, working hours, OT hours, earned.

## Tests
- Calculation: defaults only, edited working hours, edited OT hours, zero OT, fractional hours, absent, no rate set.
- Omitted hours fall back to the defaults.
- Upsert is idempotent; editing a day recomputes it.
- Raising a rate or changing defaults afterwards leaves earlier rows unchanged.
- Future date rejected; other employer's employment rejected.

## Done when
A month of attendance can be entered for a group using the prefilled hours, with some days edited, and the month totals match a hand calculation.
