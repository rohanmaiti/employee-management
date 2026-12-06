"""Groups: employees who share wage terms. Members are locked to the group's terms.

Every route is scoped to the signed-in employer; another employer's group or employment
is 404. Adding someone who is already in a group is 409 (remove them there first).
With group features turned off for the employer (`app.cli employer groups`), all are 404.
"""

from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.db import get_db
from app.core.security import get_current_employer
from app.models import Employee, Employer, Employment, Group, GroupEvent
from app.routers.employees import get_employment
from app.schemas.groups import (
    GroupCreate,
    GroupDetail,
    GroupEventOut,
    GroupKpis,
    GroupListItem,
    GroupMember,
    GroupOut,
    GroupUpdate,
    MemberPreview,
    MembersAdd,
    TermChange,
)
from app.services import ledger
from app.services.groups import (
    TERM_FIELDS,
    change,
    get_group,
    record_created,
    record_members,
    record_update,
    require_group_features,
)
from app.services.terms import clear_own_terms, copy_group_terms

# Every route is 404 for an employer whose group features an admin has turned off.
router = APIRouter(
    prefix="/groups", tags=["groups"], dependencies=[Depends(require_group_features)]
)

NOT_FOUND = {404: {"description": "No such group or employee for this employer"}}
CONFLICT = {409: {"description": "Name taken, or an employee is already in a group"}}


def _conflict(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def _name_taken(db: Session, employer: Employer, name: str, exclude_id: int | None) -> bool:
    query = select(Group.id).where(
        Group.employer_id == employer.id, func.lower(Group.name) == name.lower()
    )
    if exclude_id is not None:
        query = query.where(Group.id != exclude_id)
    return db.scalar(query) is not None


def _active_members(db: Session, group: Group) -> list[Employment]:
    return list(
        db.scalars(
            select(Employment)
            .join(Employment.employee)
            .where(Employment.group_id == group.id, Employment.status == "active")
            .order_by(func.lower(Employee.name), Employment.id)
        ).all()
    )


def _out_fields(group: Group, member_count: int) -> dict:
    return {
        "id": group.id,
        "name": group.name,
        "color": group.color,
        "rate": group.rate,
        "ot_rate": group.ot_rate,
        "work_hours": group.work_hours,
        "created_on": group.created_on,
        "member_count": member_count,
    }


def _joinable(db: Session, employer: Employer, employment_ids: list[int]) -> list[Employment]:
    """My active employments with no group, or 404 / 409."""
    employments = [get_employment(db, employer, i) for i in dict.fromkeys(employment_ids)]
    for employment in employments:
        if employment.status != "active":
            raise _conflict(f"{employment.employee.name} is inactive")
        if employment.group_id is not None:
            raise _conflict(f"{employment.employee.name} is already in a group")
    return employments


def _join(db: Session, group: Group, employments: list[Employment]) -> None:
    for employment in employments:
        clear_own_terms(employment)
        employment.group = group
    record_members(db, group, "added", [e.employee.name for e in employments])


@router.get("")
def list_groups(
    employer: Employer = Depends(get_current_employer), db: Session = Depends(get_db)
) -> list[GroupListItem]:
    groups = db.scalars(
        select(Group).where(Group.employer_id == employer.id).order_by(Group.id)
    ).all()
    items = []
    for group in groups:
        members = _active_members(db, group)
        balances = ledger.balances(db, [m.id for m in members])
        items.append(
            GroupListItem(
                **_out_fields(group, len(members)),
                member_preview=[
                    MemberPreview(employment_id=m.id, name=m.employee.name) for m in members[:4]
                ],
                due_total=sum((b for b in balances.values() if b > 0), Decimal("0.00")),
            )
        )
    return items


@router.post("", status_code=status.HTTP_201_CREATED, responses={**NOT_FOUND, **CONFLICT})
def create_group(
    body: GroupCreate,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> GroupOut:
    """Create a group, optionally with members (who then lose their own terms)."""
    if _name_taken(db, employer, body.name, None):
        raise _conflict("A group with this name already exists")
    employments = _joinable(db, employer, body.employment_ids)
    group = Group(
        employer_id=employer.id,
        name=body.name,
        color=body.color,
        rate=body.rate,
        ot_rate=body.ot_rate,
        work_hours=body.work_hours,
        created_on=clock.today(),
    )
    db.add(group)
    record_created(db, group)
    _join(db, group, employments)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _conflict("A group with this name already exists") from None
    return GroupOut(**_out_fields(group, len(employments)))


@router.get("/{group_id}", responses=NOT_FOUND)
def get_group_detail(
    group_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> GroupDetail:
    group = get_group(db, employer, group_id)
    members = _active_members(db, group)
    ids = [m.id for m in members]
    balances = ledger.balances(db, ids)
    month_start = clock.today().replace(day=1)
    return GroupDetail(
        **_out_fields(group, len(members)),
        kpis=GroupKpis(
            member_count=len(members),
            paid_all_time=ledger.paid_between(db, ids),
            paid_this_month=ledger.paid_between(db, ids, month_start),
            pending_total=sum((b for b in balances.values() if b > 0), Decimal("0.00")),
            overpaid_total=-sum((b for b in balances.values() if b < 0), Decimal("0.00")),
        ),
        members=[
            GroupMember(employment_id=m.id, name=m.employee.name, balance=balances[m.id])
            for m in members
        ],
    )


@router.patch("/{group_id}", responses={**NOT_FOUND, **CONFLICT})
def update_group(
    group_id: int,
    body: GroupUpdate,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> GroupOut:
    """Edit the group. New terms apply to every member from their next attendance."""
    group = get_group(db, employer, group_id)
    updates = body.model_dump(exclude_unset=True)
    for field in ("name", "color", "rate", "work_hours"):
        if field in updates and updates[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"{field} cannot be empty"
            )
    if "name" in updates and _name_taken(db, employer, updates["name"], group.id):
        raise _conflict("A group with this name already exists")

    changes = []
    for field in ("name", *TERM_FIELDS):
        if field in updates and updates[field] != getattr(group, field):
            changes.append(change(field, getattr(group, field), updates[field]))
    for field, value in updates.items():
        setattr(group, field, value)
    record_update(db, group, changes)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _conflict("A group with this name already exists") from None
    return GroupOut(**_out_fields(group, len(_active_members(db, group))))


@router.get("/{group_id}/events", responses=NOT_FOUND)
def group_events(
    group_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> list[GroupEventOut]:
    """Settings history, newest first."""
    group = get_group(db, employer, group_id)
    events = db.scalars(
        select(GroupEvent)
        .where(GroupEvent.group_id == group.id)
        .order_by(GroupEvent.created_at.desc(), GroupEvent.id.desc())
    ).all()
    return [
        GroupEventOut(
            id=e.id,
            kind=e.kind,  # type: ignore[arg-type]
            action=e.action,  # type: ignore[arg-type]
            names=e.names or [],
            changes=[TermChange.model_validate(c) for c in e.changes or []],
            created_on=e.created_on,
            created_at=e.created_at,
        )
        for e in events
    ]


@router.post("/{group_id}/members", responses={**NOT_FOUND, **CONFLICT})
def add_members(
    group_id: int,
    body: MembersAdd,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> GroupOut:
    """Add members. Their own terms are cleared; they are paid the group's terms."""
    group = get_group(db, employer, group_id)
    _join(db, group, _joinable(db, employer, body.employment_ids))
    db.commit()
    return GroupOut(**_out_fields(group, len(_active_members(db, group))))


@router.delete(
    "/{group_id}/members/{employment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=NOT_FOUND,
)
def remove_member(
    group_id: int,
    employment_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> Response:
    """Take someone out of the group. They keep the group's current terms as their own."""
    group = get_group(db, employer, group_id)
    employment = get_employment(db, employer, employment_id)
    if employment.group_id != group.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not in this group")
    copy_group_terms(employment)
    employment.group = None
    record_members(db, group, "removed", [employment.employee.name])
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
