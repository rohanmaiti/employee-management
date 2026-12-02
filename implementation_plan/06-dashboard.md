# Step 6 — Dashboard

**Goal:** the employer's landing page summarises money and attendance at a glance.

## API
`GET /dashboard/summary?range=this_month|last_3_months|all` returns everything in one call:

```
cards:
  total_paid            sum of payments in range
  total_earned          sum of earned_amount in range
  total_pending         sum of positive balances (all time, not range-bound)
  total_overpaid        sum of |negative balances| (all time)
  active_employees      count of active employments
  today_attendance      {present, absent, leave, unmarked}
  overtime_hours        sum of overtime_hours in range
monthly:                last 6 months: [{month, earned, paid}]
by_group:               [{group, pending, paid}]
recent_payments:        last 10: employee, amount, method, paid_at, batch flag
top_pending:            5 employees with the highest pending balance
```

All aggregates are done in SQL and scoped to the employer. Add indexes on `attendance(employment_id, date)` and `payments(employment_id, paid_at)` if not already present.

## Web
- `/employer` (Dashboard is the first sidebar item and the post-login landing page).
- Card row: Total paid, Total pending, Total overpaid, Active employees, Today's attendance.
- Charts (Recharts): bar chart of earned vs paid per month; pending by group.
- Recent payments list linking to the employee profile; "Top pending" list with a Pay shortcut.
- Range selector for the range-bound cards.
- Empty state for a new employer: three steps — add employees, mark attendance, make a payment.
- Amounts formatted as Indian rupees (`en-IN` grouping); Bengali numerals are not used, so figures stay unambiguous. **(assumed)**

## Tests
- Summary numbers match fixtures built from known attendance and payments.
- Voided payments excluded; inactive employments excluded from `active_employees` but their balances still counted.
- Another employer's data never appears.
- Empty employer returns zeros, not errors.

## Done when
The dashboard figures for a seeded employer match the totals on the Payments page, and a new payment appears in "recent payments" straight away.
