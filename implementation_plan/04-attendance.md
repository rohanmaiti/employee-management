# Step 4 — Attendance

**Goal:** employers tick who is present today, with regular and OT hours; everyone else is absent. Earnings use the hourly rate and OT rate and are frozen per day. Screens and API follow `design/employer-panel/SPEC.md` §4.4 (calendar), §4.8, §5 and §6.2/§6.4.

## Data
`attendance`: `id`, `employment_id`, `date`, `status` (`present`|`absent`), `regular_hours`, `overtime_hours`, `rate`, `ot_rate` (both frozen from the effective terms when saved), `earned_amount`. Unique on (`employment_id`, `date`).

## Hours
- `regular_hours` and `overtime_hours` are two separate inputs.
- Regular hours are **prefilled** from the effective working hours, OT hours from **0**; both are **editable** for today.
- Nothing is derived by threshold: what the employer enters is what is stored and paid.

## Earnings calculation (`services/wages.py`)
Computed when a row is saved, from the effective terms at that moment:

```
earned_amount = regular_hours * rate + overtime_hours * ot_rate
```

- `rate` and `ot_rate` are copied onto the row (`ot_rate` = rate when the terms have none).
- `absent` → hours and earnings are zero.
- Use `Decimal`; round `earned_amount` to 2 places.
- The stored value is a snapshot. A later terms change does not alter past days. Re-saving today recomputes today with the current terms.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/attendance?date=YYYY-MM-DD&search=&group_id=` | `{ date, editable: date == today, summary: {total, present, absent, wages, ot_hours}, rows: [{employment_id, name, group, effective_terms, record \| null}] }`. Roster = active employments with `joined_at ≤ date` |
| PUT | `/attendance/today` | `{ present: [{employment_id, regular_hours, overtime_hours}], absent: [employment_id] }`; `absent` lists previously-present people being unticked. Returns the same shape as GET |
| GET | `/employees/{employment_id}/calendar?month=YYYY-MM` | `{ month, days: [{date, status, regular_hours, overtime_hours, earned, paid}], summary: {present, absent, ot_hours, earned, paid} }`. Only days with a row or a payment are listed |

- **Only today** (Asia/Kolkata) can be written; any other date → 409.
- Each present person's `regular_hours + overtime_hours` must be 1–24.
- Each id must be an active employment of this employer (another employer's id → 404).
- The upsert is one transaction and freezes `rate` and `ot_rate` on each row.
- `paid` in the calendar reads 0 until Step 5.

## Web
- Attendance page: date control (prev / date input max today / next, "Today · editable" pill or a **Today** button), KPI cards (total, present, absent, wages for the day), search + group select, All / Present / Absent chips.
- Today: everyone is absent by default; tick who is present. Ticked rows show **Regular** and **Overtime** steppers (1h steps, 0–24) and live earnings. Saved present rows show an **Edit** button; unticking while editing saves them as absent.
- Sticky action bar with select-all and **Make present (n)**, which opens the "Make present?" confirm (per-person `8h × ₹120 + 2h OT × ₹150`, anyone changing to absent, totals).
- Past day: lock banner "{date} is locked…", read-only rows, "Nothing recorded" when empty. No "not marked" state anywhere.
- Mobile: the list starts within the top third of a 375×812 screen.
- Employee profile → calendar card: month grid (present green, absent red, future and pre-joining dashed), day detail box (hours, earned, paid), month summary line. No attendance log table.

## Tests
- Calculation: default hours, edited regular hours, edited OT hours, zero OT, OT rate different from rate, empty OT rate falls back to rate, absent.
- Upsert is idempotent; editing today recomputes it; unticking makes the row absent with 0 earned.
- Changing group or own terms afterwards leaves earlier rows unchanged (earned uses the frozen rates).
- Any date other than today → 409; hours outside 1–24 → 422; inactive employment rejected.
- Calendar lists only days with a row or payment and the summary matches.
- Another employer's employment → 404 on every route.

## Done when
Today's attendance can be marked for a group using the prefilled hours, with some OT added and some people unticked; past days are read only; and the profile calendar's month totals match a hand calculation using each row's frozen rate and OT rate.
