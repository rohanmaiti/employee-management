"""Group lookups and the settings-history entries every group change writes."""

from decimal import Decimal

from fastapi import Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.security import get_current_employer
from app.models import Employee, Employer, Employment, Group, GroupEvent
from app.services.terms import copy_group_terms

TERM_FIELDS = ("rate", "ot_rate", "work_hours")


def _groups_off() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")


def require_group_features(employer: Employer = Depends(get_current_employer)) -> Employer:
    """Route dependency: 404 when an admin has turned group features off for this employer."""
    if not employer.enable_group_features:
        raise _groups_off()
    return employer


def get_group(db: Session, employer: Employer, group_id: int) -> Group:
    """My group, or 404 (another employer's group looks exactly like a missing one).

    With group features off every group is 404, so no route can use one.
    """
    if not employer.enable_group_features:
        raise _groups_off()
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


def grouped_employments(db: Session, employer: Employer) -> list[Employment]:
    """Every employment of mine (active or not) that is still in a group."""
    return list(
        db.scalars(
            select(Employment)
            .join(Employment.employee)
            .where(Employment.employer_id == employer.id, Employment.group_id.is_not(None))
            .order_by(Employment.group_id, func.lower(Employee.name), Employment.id)
        ).all()
    )


def ungroup_all(db: Session, employer: Employer) -> int:
    """Take everyone out of their group, as a normal removal does. Returns how many.

    Each person keeps their group's current terms as their own, and each group's history
    records who left. The groups themselves are kept. The caller commits.
    """
    employments = grouped_employments(db, employer)
    names_by_group: dict[int, tuple[Group, list[str]]] = {}
    for employment in employments:
        group = employment.group
        assert group is not None
        names_by_group.setdefault(group.id, (group, []))[1].append(employment.employee.name)
        copy_group_terms(employment)
        employment.group = None
    for group, names in names_by_group.values():
        record_members(db, group, "removed", names)
    return len(employments)
