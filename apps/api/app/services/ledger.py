"""Balances and today's attendance for employments.

Balance = Σ earned (attendance) − Σ non-voided payments, computed in SQL, never stored.

Earnings come from attendance rows, payments from `payments`. Voided payments (nothing
voids one yet; the column is kept for later) are ignored by every sum.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Attendance, Payment

ZERO = Decimal("0.00")

TodayStatus = Literal["present", "absent"]


@dataclass(frozen=True)
class Totals:
    earned: Decimal
    paid: Decimal
    payments_count: int
    last_payment_date: date | None

    @property
    def balance(self) -> Decimal:
        return self.earned - self.paid


def earned(db: Session, employment_ids: Iterable[int]) -> dict[int, Decimal]:
    """Σ earned per employment, over every attendance row."""
    ids = list(employment_ids)
    result = {employment_id: ZERO for employment_id in ids}
    if ids:
        rows = db.execute(
            select(Attendance.employment_id, func.sum(Attendance.earned_amount))
            .where(Attendance.employment_id.in_(ids))
            .group_by(Attendance.employment_id)
        )
        for employment_id, total in rows:
            result[employment_id] = total
    return result


LIVE = Payment.voided_at.is_(None)


def paid(db: Session, employment_ids: Iterable[int]) -> dict[int, Decimal]:
    """Σ non-voided payments per employment."""
    ids = list(employment_ids)
    result = {employment_id: ZERO for employment_id in ids}
    if ids:
        rows = db.execute(
            select(Payment.employment_id, func.sum(Payment.amount))
            .where(Payment.employment_id.in_(ids), LIVE)
            .group_by(Payment.employment_id)
        )
        for employment_id, total in rows:
            result[employment_id] = total
    return result


def balances(db: Session, employment_ids: Iterable[int]) -> dict[int, Decimal]:
    ids = list(employment_ids)
    earned_by, paid_by = earned(db, ids), paid(db, ids)
    return {i: earned_by[i] - paid_by[i] for i in ids}


def today_statuses(db: Session, employment_ids: Iterable[int]) -> dict[int, TodayStatus]:
    """Present if today's row says so; everyone else is absent."""
    ids = list(employment_ids)
    result: dict[int, TodayStatus] = {employment_id: "absent" for employment_id in ids}
    if ids:
        present = db.scalars(
            select(Attendance.employment_id).where(
                Attendance.employment_id.in_(ids),
                Attendance.date == clock.today(),
                Attendance.status == "present",
            )
        )
        for employment_id in present:
            result[employment_id] = "present"
    return result


def totals(db: Session, employment_id: int) -> Totals:
    total, count, last = db.execute(
        select(
            func.coalesce(func.sum(Payment.amount), ZERO),
            func.count(),
            func.max(Payment.paid_on),
        ).where(Payment.employment_id == employment_id, LIVE)
    ).one()
    return Totals(
        earned=earned(db, [employment_id])[employment_id],
        paid=total,
        payments_count=count,
        last_payment_date=last,
    )


def paid_between(db: Session, employment_ids: Iterable[int], start: date | None = None) -> Decimal:
    """Σ non-voided payments to these employments, from `start` (inclusive) if given."""
    ids = list(employment_ids)
    if not ids:
        return ZERO
    query = select(func.coalesce(func.sum(Payment.amount), ZERO)).where(
        Payment.employment_id.in_(ids), LIVE
    )
    if start is not None:
        query = query.where(Payment.paid_on >= start)
    return db.scalar(query) or ZERO


def balance_after(db: Session, payment: Payment) -> Decimal:
    """The balance just after this payment: earned up to its day − payments up to it."""
    earned_then = db.scalar(
        select(func.coalesce(func.sum(Attendance.earned_amount), ZERO)).where(
            Attendance.employment_id == payment.employment_id,
            Attendance.date <= payment.paid_on,
        )
    )
    paid_then = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), ZERO)).where(
            Payment.employment_id == payment.employment_id, LIVE, Payment.id <= payment.id
        )
    )
    return earned_then - paid_then
