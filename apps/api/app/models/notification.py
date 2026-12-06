"""Receipts sent to employees after a payment: one row per payment and channel.

A row starts `pending` (the send runs after the payment commits and the response is
out), then becomes `sent`, `failed` or `skipped`. Resending a failed or skipped channel
updates the same row. WhatsApp is not here: the employer sends it from their own phone.
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

STATUSES = ("pending", "sent", "failed", "skipped")


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    # The unique (payment_id, channel) constraint also serves as the payment_id index.
    payment_id: Mapped[int] = mapped_column(ForeignKey("payments.id"))
    channel: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(8))
    # Why it failed or was skipped. Never holds phone numbers or Aadhaar digits.
    error: Mapped[str | None] = mapped_column(String(300))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("payment_id", "channel"),
        CheckConstraint("status IN ('pending', 'sent', 'failed', 'skipped')", name="status_valid"),
    )
