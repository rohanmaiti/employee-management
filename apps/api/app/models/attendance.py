"""One row per employment per day: present (with hours) or absent.

Nobody is "not marked": a day with no row reads as absent. The rate and OT rate in force
when the row was saved are copied onto it, so later changes to group or own terms never
rewrite what a past day earned.
"""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Attendance(Base):
    __tablename__ = "attendance"

    id: Mapped[int] = mapped_column(primary_key=True)
    employment_id: Mapped[int] = mapped_column(ForeignKey("employments.id"))
    date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(7))
    regular_hours: Mapped[Decimal] = mapped_column(Numeric(4, 2))
    overtime_hours: Mapped[Decimal] = mapped_column(Numeric(4, 2))
    # Frozen from the effective terms when saved (ot_rate already resolved to rate if empty).
    rate: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    ot_rate: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    earned_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        # Also the index for "this employment's days" and "this employment on this day".
        UniqueConstraint("employment_id", "date"),
        CheckConstraint("status IN ('present', 'absent')", name="status_valid"),
        CheckConstraint(
            "regular_hours >= 0 AND overtime_hours >= 0 AND regular_hours + overtime_hours <= 24",
            name="hours_valid",
        ),
        CheckConstraint(
            "status = 'present' "
            "OR (regular_hours = 0 AND overtime_hours = 0 AND earned_amount = 0)",
            name="absent_is_zero",
        ),
        CheckConstraint("earned_amount >= 0", name="earned_not_negative"),
    )
