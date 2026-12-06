"""Employers and the allowlist that decides who may become one."""

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, String, func, true
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class EmployerAllowlist(Base):
    """Emails allowed to sign in as an employer. Managed only by the CLI (`app.cli`)."""

    __tablename__ = "employer_allowlist"

    # Stored lower-case so lookups are a plain equality match.
    email: Mapped[str] = mapped_column(String(320), primary_key=True)
    note: Mapped[str | None] = mapped_column(String(500))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (CheckConstraint("email = lower(email)", name="email_lowercase"),)


class Employer(Base):
    """An employer account, created on its first successful Google login."""

    __tablename__ = "employers"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    name: Mapped[str] = mapped_column(String(200), default="")
    # Filled in by the employer on their profile page. `name` follows first + last once set.
    company_name: Mapped[str] = mapped_column(String(200), default="", server_default="")
    first_name: Mapped[str] = mapped_column(String(100), default="", server_default="")
    last_name: Mapped[str] = mapped_column(String(100), default="", server_default="")
    # E.164. Never log it.
    phone: Mapped[str | None] = mapped_column(String(20))
    language: Mapped[str] = mapped_column(String(2), default="en", server_default="en")
    # Set by an admin through the CLI. Off hides groups and group payouts for this employer.
    enable_group_features: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=true()
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint("language IN ('en', 'bn')", name="language_valid"),
    )
