# Step 6 — Dashboard

**Goal:** the employer's landing page summarises money and attendance at a glance. Screen and API follow `design/employer-panel/SPEC.md` §4.1 and §6.6.

## API
`GET /dashboard` returns everything in one call:

```
paid_all_time         sum of payments, all time
paid_this_month       sum of payments this month
due_total, due_count  sum and count of positive balances of active employees
active_count          count of active employments
inactive_count        count of inactive employments
group_count           count of groups
today                 {present, active}
months                last 6 months incl. the current one: [{month, earned, paid}]
recent_payments       6 latest payments (individual, or group with the group name)
highest_dues          top 6 positive balances: [{employment_id, name, group_name, balance}]
```

There is no overpaid / advance total. All aggregates are done in SQL, ignore voided payments and are scoped to the employer. Add indexes on `attendance(employment_id, date)` and `payments(employment_id, paid_at)` if not already present.

## Web
- `/employer` (Dashboard is the first sidebar item and the post-login landing page).
- Header: long date, greeting by local time, "Here's how {employer} is doing today.", **Mark attendance** and **Pay now**.
- 4 KPI cards: Total money paid (foot: this month), Total due (foot: employees to pay), Active employees (foot: groups · inactive), Today's attendance (`present / active` with a bar; click goes to Attendance). No overpaid card.
- Chart (Recharts, hidden on mobile): "Monthly total vs monthly paid", grouped bars for the last 6 months, the current one labelled "(so far)".
- Recent payments ("View all" goes to Payments) and Highest dues (each with a **Pay** button that opens Pay now preselected; empty state "Everyone is settled 🎉").
- Empty state for a new employer: three steps — add employees, mark attendance, make a payment.
- Sidebar "Today's attendance" card uses the same `today` figures.
- Amounts formatted as Indian rupees (`en-IN` grouping); Bengali numerals are not used, so figures stay unambiguous. **(assumed)**

## Tests
- Summary numbers match fixtures built from known attendance and payments.
- Voided payments (if any) excluded; inactive employments excluded from `active_count` and `due_total`.
- `months` has 6 entries ending with the current month.
- Another employer's data never appears.
- Empty employer returns zeros, not errors.

## Done when
The dashboard figures for a seeded employer match the totals on the Payments page, and a new payment appears in "Recent payments" and updates the due figures straight away.
