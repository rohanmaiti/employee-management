# Step 5 — Payments

**Goal:** employers pay one employee or a whole group in cash; balances track due amounts and advances. Payments are final. Screens and API follow `design/employer-panel/SPEC.md` §4.4 (payments card), §4.9–4.11, §5 and §6.2/§6.5.

## Data
- `payments`: `id`, `employment_id`, `amount` (> 0), `method` (enum, only `cash` for now), `paid_at`, `batch_id` (nullable), `note`, `voided_at` (nullable, kept for later; nothing sets it yet).
- `payment_batches`: `id`, `employer_id`, `group_id`, `note`, `created_at` — one group payout; it has one `payments` row per included member.

## Balance (`services/balances.py`)
```
balance = sum(attendance.earned_amount) - sum(non-voided payments.amount)     per employment
balance > 0  → due (employer owes)
balance = 0  → settled
balance < 0  → overpaid / advance, absorbed by future earnings
```
Computed with SQL aggregates, not stored. One function returns balances for a list of employments in a single query. Every sum ignores voided rows.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/payments/summary?range=week\|month\|last_month\|quarter\|all` | `{ paid_in_range, count_in_range, due_total, due_count, batch_count, paid_via_groups }` |
| GET | `/payments/feed?type=all\|individual\|group&search=&from=&to=&min=&max=&employment_ids=` | `{ items: [individual \| group], count, total_amount }`, newest first. With `employment_ids`, a group item's `amount` is the selected people's share, and the amount filter applies to that share |
| POST | `/payments` | `{employment_id, amount > 0, note?, method: "cash"}` → payment plus the new `balance` |
| POST | `/payment-batches` | `{group_id, note?, items: [{employment_id, amount > 0}]}` → batch, its total and members' new balances |
| GET | `/payments/{id}` · `/payment-batches/{id}` | Detail modals |
| GET | `/employees/{employment_id}/payments?from=&to=&min=&max=&page=1&page_size=5` | `{ items: [{id, date, amount, note, method, batch \| null}], total, total_count_unfiltered, total_amount, page, page_size }`; `total_amount` covers all filtered rows |

Feed items: `{kind: "individual", id, date, amount, note, employment: {id, name}}` or `{kind: "group", batch_id, date, note, group: {id, name, color}, people_count, amount}`.

- Any positive amount is allowed. Paying more than the balance is an advance, not an error.
- A batch is one transaction: all rows are created or none. Every item must be an active member of that group.
- `method` is validated against the enum so adding UPI later is a new enum value plus a provider, not a schema change.
- Payments are final: there is no PATCH, DELETE or void route.
- Every POST accepts an `Idempotency-Key` header so a double tap on "Pay" cannot pay twice.
- `POST /payments` and `POST /payment-batches` trigger a notification after commit (Step 7); it never blocks the payment.

## Web
- Payments page: **Pay a group** and **Pay now**; KPI cards Paid (range select, default This month), Total due, Group payouts (mobile: one summary line); Filters button with badge, All / Individual / Group, search; Filters modal (date range, amount range, "Payment includes" employee checklist) with removable chips; table (paid to, date, type, note, amount) and highlighted total row. No void button or voided state.
- **Pay now modal** (Individual / Group payout):
  - Individual: employee picker that collapses to a person card once picked, due box (due / overpaid / settled), amount prefilled with a positive due, quick chips, due-after hint and advance banner, note, method Cash (UPI disabled "Soon").
  - Group: group select, member rows prefilled with each positive due (ticked only if due > 0), "{k} of {n} selected" summary.
  - Review step with due before / after and the warning "Payments can't be edited or deleted once saved", then **Confirm ₹X**.
- Payment detail and batch detail modals (Close only).
- Employee profile: due card (due / all settled / advance paid states) with **Pay now**, total paid card, and the payments card (From / To / Min / Max filters, total row, 5 per page with pager).
- Group page: **Pay group** opens Pay now in group mode; group payouts list opens the batch detail.

## Tests
- Balance: due, settled, overpaid; later earnings absorb an advance; voided rows (if any) are ignored.
- Batch atomicity: one invalid item rolls back all; a non-member or inactive item is rejected.
- Idempotency key replays return the original payment.
- Feed: type filter, search, date and amount filters, `employment_ids` share for group items.
- Summary ranges; profile payments pagination and `total_amount` across all filtered rows.
- Another employer's employment, group, payment or batch → 404 on every route.

## Done when
After paying more than is due, the employee profile shows the advance, marking further attendance reduces it, and a group payout appears as one row in the feed and in the group's payouts with each member's share in the batch detail.
