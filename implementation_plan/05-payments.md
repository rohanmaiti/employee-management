# Step 5 — Payments

**Goal:** employers pay one employee or a whole group in cash; balances track pending and overpaid amounts.

## Data
- `payments`: `id`, `employment_id`, `amount` (> 0), `method` (enum, only `cash` for now), `paid_at`, `batch_id` (nullable), `note`, `voided_at` (nullable).
- `payment_batches`: `id`, `employer_id`, `group_id`, `created_at` — groups the rows of one group payout.

## Balance (`services/balances.py`)
```
balance = sum(attendance.earned_amount) - sum(non-voided payments.amount)     per employment
balance > 0  → pending (employer owes)
balance = 0  → settled
balance < 0  → overpaid / surplus (advance), absorbed by future earnings
```
Computed with SQL aggregates, not stored. One function returns balances for a list of employments in a single query.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/payments/dues?group_id=` | Each employee with earned, paid, balance |
| POST | `/payments` | Pay one employee: `{employment_id, amount, method, note}` |
| POST | `/payments/batch` | Pay a group: `{group_id, method, items: [{employment_id, amount}]}` |
| GET | `/payments?employment_id=&group_id=&from=&to=` | History (paginated) |
| GET | `/employees/{employment_id}/ledger` | Earnings and payments merged by date with running balance |

- Any positive amount is allowed. Paying more than the balance is an advance, not an error.
- A batch is one transaction: all rows are created or none.
- `method` is validated against the enum so adding UPI later is a new enum value plus a provider, not a schema change.
- Payments cannot be edited or deleted; there is no PATCH or DELETE route. A mistake is corrected by `POST /payments/{id}/void`, which sets `voided_at` and excludes the row from balances, followed by a new payment. Voided payments stay visible in history, marked as void.
- Every POST accepts an `Idempotency-Key` header so a double tap on "Pay" cannot pay twice.

## Web
- Payments page: dues table (earned, paid, balance with Pending / Settled / Overpaid badge), history tab.
- Pay employee dialog: amount prefilled with the pending balance, method selector showing only Cash, note. If the amount exceeds the balance, show "₹X will be recorded as an advance" before confirming.
- Pay group: table of members with editable amounts prefilled with each pending balance (0 for settled/overpaid), total at the bottom, confirm.
- Success screen with receipt summary (the notification actions from Step 7 attach here).
- Employee profile: balance card with **Overpaid ₹X** state, and a Ledger tab.

## Tests
- Balance: pending, settled, overpaid; later earnings absorb an advance.
- Batch atomicity: one invalid item rolls back all.
- Idempotency key replays return the original payment.
- Voided payment is excluded from balance.
- Cannot pay another employer's employment.

## Done when
After paying more than is due, the employee profile shows the surplus as Overpaid, and marking further attendance reduces it.
