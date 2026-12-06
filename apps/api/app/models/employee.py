"""Employees (global identity) and employments (the employer–employee link).

An employee exists once, however many employers they work for. Everything an employer
does (wages, attendance, payments) hangs off their employment, never off the employee,
so one employer's data stays invisible to another.
"""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    LargeBinary,
    Numeric,
    String,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    # E.164, e.g. +919876543210 (see app/core/phones.py).
    phone: Mapped[str] = mapped_column(String(16), unique=True)
    email: Mapped[str | None] = mapped_column(String(320), unique=True)
    # The full 12-digit Aadhaar, Fernet-encrypted (app/core/aadhaar.py). The last 4 digits
    # are kept in clear beside it for the masked display ("XXXX XXXX 1234").
    aadhaar_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    aadhaar_last4: Mapped[str | None] = mapped_column(String(4))
    language: Mapped[str] = mapped_column(String(2), default="bn", server_default="bn")
    # The employer who added this person. Only they may edit the shared identity fields;
    # employers who linked an existing person edit only their own employment.
    created_by_employer_id: Mapped[int | None] = mapped_column(
        ForeignKey("employers.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("phone ~ '^\\+[1-9][0-9]{7,14}$'", name="phone_e164"),
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint("aadhaar_last4 ~ '^[0-9]{4}$'", name="aadhaar_last4_digits"),
        CheckConstraint("language IN ('en', 'bn')", name="language_valid"),
    )


class Employment(Base):
    __tablename__ = "employments"

    id: Mapped[int] = mapped_column(primary_key=True)
    # The unique (employer_id, employee_id) constraint also serves as the employer_id index.
    employer_id: Mapped[int] = mapped_column(ForeignKey("employers.id"))
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    # In a group, the group's terms apply and the three own-term columns are empty.
    # Without a group, they hold this employment's own terms (see services/terms.py).
    group_id: Mapped[int | None] = mapped_column(
        ForeignKey("groups.id", ondelete="SET NULL"), index=True
    )
    rate: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    # Empty means "same as the hourly rate".
    ot_rate: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    work_hours: Mapped[Decimal | None] = mapped_column(Numeric(4, 2))
    status: Mapped[str] = mapped_column(String(8), default="active", server_default="active")
    joined_at: Mapped[date] = mapped_column(Date, server_default=func.current_date())
    # The employer says this number is on WhatsApp; only then is a WhatsApp receipt offered.
    has_whatsapp: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())

    employee: Mapped[Employee] = relationship(lazy="joined")
    group: Mapped["Group | None"] = relationship(lazy="joined")  # noqa: F821

    __table_args__ = (
        UniqueConstraint("employer_id", "employee_id"),
        CheckConstraint("status IN ('active', 'inactive')", name="status_valid"),
        CheckConstraint("rate > 0", name="rate_positive"),
        CheckConstraint("ot_rate > 0", name="ot_rate_positive"),
        CheckConstraint("work_hours > 0 AND work_hours <= 24", name="work_hours_valid"),
    )
