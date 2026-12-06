"""Payment receipts for employees.

After a payment commits, `queue` records one row per channel (``pending``, or
``skipped`` when the channel cannot reach this employee) and the route hands the pending
ids to `deliver` as a background task, which runs after the response is sent. Nothing
here can fail or roll back a payment: `deliver` catches every channel error and records
it on the row.

WhatsApp and SMS are not server channels: `whatsapp_url` builds a wa.me link and
`sms_url` an sms: link with the receipt filled in, and the employer sends it from their
own phone (the SMS goes on their own SIM plan; no gateway or DLT registration needed).

Never log phone numbers or Aadhaar digits.
"""

import logging
import smtplib
from collections.abc import Callable, Iterable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from email.message import EmailMessage
from typing import Protocol
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Employee, Employer, Notification, Payment
from app.services import ledger

log = logging.getLogger(__name__)

# --- the receipt ---------------------------------------------------------------------

MONTHS = {
    "en": "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(),
    "bn": "জানু ফেব্রু মার্চ এপ্রিল মে জুন জুলাই আগস্ট সেপ্টে অক্টো নভে ডিসে".split(),
}
METHODS = {"en": {"cash": "Cash"}, "bn": {"cash": "নগদ"}}


@dataclass(frozen=True)
class Receipt:
    employer_name: str
    employee_name: str
    amount: Decimal
    paid_on: date
    method: str
    # After this payment. Positive: still due; negative: an advance (overpaid).
    balance: Decimal
    language: str  # "en" | "bn"
    # The employer's company, if they set one: printed on its own line above the thanks.
    company_name: str = ""


def money(value: Decimal) -> str:
    """₹1,250 or ₹1,250.50: paise only when there are some."""
    text = f"{abs(value):,.2f}".removesuffix(".00")
    return f"₹{text}"


def _date(day: date, language: str) -> str:
    return f"{day.day} {MONTHS[language][day.month - 1]} {day.year}"


def receipt_text(receipt: Receipt) -> tuple[str, str]:
    """The subject and body, in the employee's language."""
    r = receipt
    lang = r.language if r.language in MONTHS else "en"
    method = METHODS[lang].get(r.method, r.method)
    when = _date(r.paid_on, lang)
    company = f"{r.company_name.strip()}\n" if r.company_name.strip() else ""
    if lang == "bn":
        if r.balance > 0:
            balance = f"বাকি পাওনা: {money(r.balance)}"
        elif r.balance < 0:
            balance = f"অগ্রিম দেওয়া হয়েছে: {money(r.balance)}"
        else:
            balance = "সব পাওনা মিটে গেছে।"
        subject = f"{r.employer_name}-এর থেকে {money(r.amount)} পেমেন্ট"
        body = (
            f"নমস্কার {r.employee_name},\n\n"
            f"{r.employer_name} আপনাকে {when} তারিখে {money(r.amount)} দিয়েছেন ({method})।\n"
            f"{balance}\n\n"
            f"{company}ধন্যবাদ।"
        )
    else:
        if r.balance > 0:
            balance = f"Still due to you: {money(r.balance)}"
        elif r.balance < 0:
            balance = f"Paid in advance: {money(r.balance)}"
        else:
            balance = "You are fully paid."
        subject = f"Payment of {money(r.amount)} from {r.employer_name}"
        body = (
            f"Hello {r.employee_name},\n\n"
            f"{r.employer_name} paid you {money(r.amount)} on {when} ({method}).\n"
            f"{balance}\n\n"
            f"{company}Thank you."
        )
    return subject, body


def build_receipt(db: Session, payment: Payment) -> Receipt:
    employment = payment.employment
    employer = db.get(Employer, employment.employer_id)
    employee = employment.employee
    return Receipt(
        employer_name=(employer.name if employer else "") or (employer.email if employer else ""),
        employee_name=employee.name,
        amount=payment.amount,
        paid_on=payment.paid_on,
        method=payment.method.value,
        balance=ledger.balance_after(db, payment),
        language=employee.language,
        company_name=(employer.company_name if employer else "") or "",
    )


def whatsapp_url(db: Session, payment: Payment) -> str | None:
    """wa.me link to the employee's number with the receipt filled in.

    None unless the employer marked the number as being on WhatsApp: then only SMS is offered.
    """
    if not payment.employment.has_whatsapp:
        return None
    _, body = receipt_text(build_receipt(db, payment))
    number = payment.employment.employee.phone.lstrip("+")
    return f"https://wa.me/{number}?text={quote(body, safe='')}"


def sms_url(db: Session, payment: Payment) -> str:
    """sms: link that opens the phone's Messages app with the receipt filled in.

    `?&body=` (not `?body=`) is the form both Android and iOS read.
    """
    _, body = receipt_text(build_receipt(db, payment))
    number = payment.employment.employee.phone
    return f"sms:{number}?&body={quote(body, safe='')}"


# --- channels ------------------------------------------------------------------------


class Channel(Protocol):
    name: str

    def can_send(self, employee: Employee) -> str | None:
        """None if it can, else the reason it is skipped."""
        ...

    def send(self, employee: Employee, receipt: Receipt) -> None: ...


def send_mail(message: EmailMessage) -> None:
    """Hand one message to the SMTP server. Tests replace this."""
    s = get_settings()
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
        if s.smtp_starttls:
            smtp.starttls()
        if s.smtp_user:
            smtp.login(s.smtp_user, s.smtp_password)
        smtp.send_message(message)


class EmailChannel:
    name = "email"

    def can_send(self, employee: Employee) -> str | None:
        if not employee.email:
            return "No email on file"
        if not get_settings().smtp_host:
            return "Email is not set up on the server"
        return None

    def send(self, employee: Employee, receipt: Receipt) -> None:
        s = get_settings()
        subject, body = receipt_text(receipt)
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = s.smtp_from or s.smtp_user
        message["To"] = employee.email
        message.set_content(body)
        send_mail(message)


CHANNELS: list[Channel] = [EmailChannel()]


# --- queue and deliver ---------------------------------------------------------------


def queue(db: Session, payments: Iterable[Payment], *, retry_only: bool = False) -> list[int]:
    """Record each channel for each payment and commit; return the ids to deliver.

    New rows start pending or skipped. With `retry_only`, rows that already exist are
    sent again only if they failed or were skipped (a resend); sent and pending rows stay.
    """
    to_send: list[int] = []
    for payment in payments:
        existing = {n.channel: n for n in payment.notifications}
        for channel in CHANNELS:
            row = existing.get(channel.name)
            if row is not None and not (retry_only and row.status in ("failed", "skipped")):
                continue
            if row is None:
                row = Notification(payment_id=payment.id, channel=channel.name)
                db.add(row)
            reason = channel.can_send(payment.employment.employee)
            row.status, row.error = ("skipped", reason) if reason else ("pending", None)
            if reason and channel.name == "email" and payment.employment.employee.email:
                _log_unsent(db, payment)
            db.flush()
            if row.status == "pending":
                to_send.append(row.id)
    db.commit()
    for payment in payments:
        db.refresh(payment, ["notifications"])
    return to_send


def _log_unsent(db: Session, payment: Payment) -> None:
    """With no SMTP in development, show the receipt in the log instead."""
    if get_settings().is_production:
        return
    subject, body = receipt_text(build_receipt(db, payment))
    log.info(
        "Receipt email not sent (no SMTP) for payment %s:\n%s\n\n%s", payment.id, subject, body
    )


SessionScope = Callable[[], AbstractContextManager[Session]]


def deliver(session_scope: SessionScope, notification_ids: list[int]) -> None:
    """Send pending receipts. Runs after the response; records every outcome."""
    if not notification_ids:
        return
    channels = {c.name: c for c in CHANNELS}
    with session_scope() as db:
        rows = db.scalars(select(Notification).where(Notification.id.in_(notification_ids)))
        for row in rows.all():
            if row.status != "pending":
                continue
            try:
                payment = db.get(Payment, row.payment_id)
                assert payment is not None
                channels[row.channel].send(payment.employment.employee, build_receipt(db, payment))
            except Exception as error:  # noqa: BLE001 - any failure is recorded, never raised
                row.status = "failed"
                row.error = f"{type(error).__name__}: {error}"[:300]
                log.warning(
                    "Receipt %s for payment %s failed: %s",
                    row.channel,
                    row.payment_id,
                    type(error).__name__,
                )
            else:
                row.status, row.error = "sent", None
                row.sent_at = datetime.now(UTC)
            db.commit()
