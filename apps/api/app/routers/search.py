"""Global search across my employees and groups (the top bar's search box)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_current_employer
from app.models import Employee, Employer, Employment, Group
from app.routers.employees import escape_like
from app.schemas.groups import SearchEmployee, SearchGroup, SearchResult
from app.services import ledger

router = APIRouter(tags=["search"])


@router.get("/search")
def search(
    q: str = Query(..., min_length=1, max_length=100),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> SearchResult:
    """Up to 6 employees (by name; 3+ digits also match phones) and 3 groups (by name; none
    when group features are off)."""
    term = q.strip()
    if not term:
        return SearchResult(employees=[], groups=[])
    pattern = f"%{escape_like(term)}%"

    conditions = [Employee.name.ilike(pattern, escape="\\")]
    digits = "".join(ch for ch in term if ch.isdigit())
    if len(digits) >= 3:
        conditions.append(Employee.phone.like(f"%{digits}%"))
    employments = db.scalars(
        select(Employment)
        .join(Employment.employee)
        .where(Employment.employer_id == employer.id, or_(*conditions))
        .order_by(Employment.status, func.lower(Employee.name), Employment.id)
        .limit(6)
    ).all()
    balances = ledger.balances(db, [e.id for e in employments])

    member_count = (
        select(func.count(Employment.id))
        .where(Employment.group_id == Group.id, Employment.status == "active")
        .scalar_subquery()
    )
    groups = (
        db.execute(
            select(Group, member_count)
            .where(Group.employer_id == employer.id, Group.name.ilike(pattern, escape="\\"))
            .order_by(func.lower(Group.name))
            .limit(3)
        ).all()
        if employer.enable_group_features
        else []
    )

    return SearchResult(
        employees=[
            SearchEmployee(
                employment_id=e.id,
                name=e.employee.name,
                phone=e.employee.phone,
                group_name=e.group.name if e.group else None,
                balance=balances[e.id],
            )
            for e in employments
        ],
        groups=[
            SearchGroup(id=g.id, name=g.name, color=g.color, member_count=n, rate=g.rate)
            for g, n in groups
        ],
    )
