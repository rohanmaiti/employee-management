# Step 7 — Notifications

**Goal:** after a payment, the employee receives a receipt, at no cost to us.

## Design
A channel interface so delivery methods can be added without touching payment code:

```python
class Channel(Protocol):
    name: str
    def can_send(self, employee) -> bool: ...
    def send(self, employee, receipt) -> None: ...
```

`services/notifications.py` builds the receipt (employer name, amount, date, method, balance after payment — pending or overpaid) in the employee's language (`en` / `bn`), then runs every enabled channel. It is triggered from a FastAPI background task after the payment transaction commits. **A notification failure never fails or rolls back a payment.**

`notifications`: `id`, `payment_id`, `channel`, `status` (`sent`|`failed`|`skipped`), `error`, `sent_at`.

## Channels in this step

### 1. Email — automatic
- Sent when the employee has an email.
- Provider behind the interface: SMTP (a Gmail account with an app password) or a transactional service free tier. Configured by `SMTP_*` env vars; if unset, the channel is skipped in development and the email is logged.

### 2. WhatsApp — one tap
- No server-side sending. The API returns `whatsapp_url` = `https://wa.me/<phone>?text=<url-encoded receipt>` with each payment.
- The payment success screen shows **Send receipt on WhatsApp**; tapping opens the employer's own WhatsApp with the message filled in.
- For a group payout, the success screen lists every paid member with their own send button and marks the ones already tapped.

## Optional channels (decide before building; see overview open question 2)
| Channel | Automatic | Cost | Trade-off |
|---|---|---|---|
| WhatsApp Business Cloud API | Yes | Small per-message fee | Needs Meta business verification and an approved template |
| Linked personal WhatsApp (unofficial library) | Yes | Free | Against WhatsApp's terms; number can be banned; needs an always-on server process |
| Android SMS gateway app on a phone | Yes | SIM's SMS plan | Phone must stay online; daily SMS caps per SIM |

Each would be one more `Channel` implementation.

## API
- Payment responses gain `notifications: [{channel, status}]` and `whatsapp_url`.
- `POST /payments/{id}/notify` re-sends failed channels.

## Web
- Success screen: "Email sent to …" / "No email on file", WhatsApp button(s).
- Payment history row shows notification status with a resend action.

## Tests
- Receipt text in English and Bengali, for pending and overpaid balances.
- Email channel with a fake SMTP: sent, skipped (no email), failed (payment still succeeds).
- `whatsapp_url` is correctly encoded, including Bengali text.

## Done when
Paying an employee with an email delivers a receipt email without any extra click, and the WhatsApp button opens a correctly filled message.
