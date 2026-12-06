"""Cash payments to employees, and group payouts (one batch, one payment per member).

Payments are final: nothing edits or deletes them. `voided_at` is kept for later and every
sum already ignores voided rows, but nothing sets it yet.
"""

import enum
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class PaymentMethod(enum.StrEnum):
    # Adding UPI later is a new value here (and in the database enum), not a new column.
    cash = "cash"


class PaymentBatch(Base):
    """One group payout."""

    __tablename__ = "payment_batches"

    id: Mapped[int] = mapped_column(primary_key=True)
    employer_id: Mapped[int] = mapped_column(ForeignKey("employers.id"), index=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id"), index=True)
    note: Mapped[str | None] = mapped_column(String(200))
    # The business (Asia/Kolkata) date it was paid on.
    paid_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    group: Mapped["Group"] = relationship(lazy="joined")  # noqa: F821
    payments: Mapped[list["Payment"]] = relationship(
        back_populates="batch", order_by="Payment.id", lazy="selectin"
    )


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    employment_id: Mapped[int] = mapped_column(ForeignKey("employments.id"))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    method: Mapped[PaymentMethod] = mapped_column(
        Enum(PaymentMethod, name="payment_method", values_callable=lambda e: [m.value for m in e])
    )
    note: Mapped[str | None] = mapped_column(String(200))
    paid_on: Mapped[date] = mapped_column(Date)
    paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("payment_batches.id"), index=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    employment: Mapped["Employment"] = relationship(lazy="joined")  # noqa: F821
    batch: Mapped[PaymentBatch | None] = relationship(back_populates="payments")
    notifications: Mapped[list["Notification"]] = relationship(  # noqa: F821
        order_by="Notification.channel", lazy="selectin"
    )

    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        Index("ix_payments_employment_id_paid_on", "employment_id", "paid_on"),
    )


class IdempotencyKey(Base):
    """A client's Idempotency-Key, so a double tap on "Pay" pays once.

    The key is claimed in the same transaction as the payment it creates; a replay finds
    the claim and returns what the first request created.
    """

    __tablename__ = "idempotency_keys"

    id: Mapped[int] = mapped_column(primary_key=True)
    employer_id: Mapped[int] = mapped_column(ForeignKey("employers.id"))
    key: Mapped[str] = mapped_column(String(100))
    # What the first request created: "payment" or "batch", and its id.
    kind: Mapped[str] = mapped_column(String(8))
    target_id: Mapped[int] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("employer_id", "key"),
        CheckConstraint("kind IN ('payment', 'batch')", name="kind_valid"),
    )
