"""Group lookups and the settings-history entries every group change writes."""

from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Employer, Group, GroupEvent

TERM_FIELDS = ("rate", "ot_rate", "work_hours")


def get_group(db: Session, employer: Employer, group_id: int) -> Group:
    """My group, or 404 (another employer's group looks exactly like a missing one)."""
    group = db.scalars(select(Group).filter_by(id=group_id, employer_id=employer.id)).one_or_none()
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")
    return group


def _str(value: Decimal | str | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, Decimal):
        # "120.00" -> "120", "7.50" -> "7.5": the history shows numbers, not columns.
        return format(value.normalize(), "f")
    return value


def change(field: str, before: Decimal | str | None, after: Decimal | str | None) -> dict:
    return {"field": field, "from": _str(before), "to": _str(after)}


def record_created(db: Session, group: Group) -> None:
    db.add(
        GroupEvent(
            group=group,
            kind="created",
            changes=[change(f, None, getattr(group, f)) for f in TERM_FIELDS],
            created_on=clock.today(),
        )
    )


def record_update(db: Session, group: Group, changes: list[dict]) -> None:
    if changes:
        db.add(GroupEvent(group=group, kind="update", changes=changes, created_on=clock.today()))


def record_members(db: Session, group: Group, action: str, names: list[str]) -> None:
    if names:
        db.add(
            GroupEvent(
                group=group,
                kind="members",
                action=action,
                names=names,
                created_on=clock.today(),
            )
        )
