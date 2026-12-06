"""Groups of an employer's employees that share wage terms, and their settings history."""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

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
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base

# The 8 swatches a group can be painted with, in the order new groups take them.
GROUP_COLORS = (
    "#0ea5e9",
    "#8b5cf6",
    "#f59e0b",
    "#e11d48",
    "#10b981",
    "#6366f1",
    "#f97316",
    "#64748b",
)


class Group(Base):
    """Members of a group are paid the group's terms; they have no terms of their own."""

    __tablename__ = "groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    # The unique (employer_id, name) constraint also serves as the employer_id index.
    employer_id: Mapped[int] = mapped_column(ForeignKey("employers.id"))
    name: Mapped[str] = mapped_column(String(100))
    color: Mapped[str] = mapped_column(String(7))
    rate: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    # Empty means "same as the hourly rate".
    ot_rate: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    work_hours: Mapped[Decimal] = mapped_column(Numeric(4, 2))
    created_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("employer_id", "name"),
        CheckConstraint("rate > 0", name="rate_positive"),
        CheckConstraint("ot_rate > 0", name="ot_rate_positive"),
        CheckConstraint("work_hours > 0 AND work_hours <= 24", name="work_hours_valid"),
        CheckConstraint("color ~ '^#[0-9a-f]{6}$'", name="color_hex"),
    )


class GroupEvent(Base):
    """One entry of a group's settings history.

    kind "created" and "update" carry `changes` ([{field, from, to}], values as strings or
    null); kind "members" carries `action` ("added" | "removed") and the member `names`.
    The UI turns these into translated titles.
    """

    __tablename__ = "group_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(8))
    action: Mapped[str | None] = mapped_column(String(8))
    names: Mapped[list[str] | None] = mapped_column(JSONB)
    changes: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB)
    created_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    group: Mapped[Group] = relationship()

    __table_args__ = (
        CheckConstraint("kind IN ('created', 'update', 'members')", name="kind_valid"),
        CheckConstraint("action IN ('added', 'removed')", name="action_valid"),
    )
