"""GET /dashboard: every figure on the landing page in one call."""

import datetime as dt

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.db import get_db
from app.core.security import get_current_employer
from app.models import Attendance, Employee, Employer, Employment, Group, Payment, PaymentBatch
from app.schemas.dashboard import Dashboard, HighestDue, MonthTotals, RecentPayment, TodayCount
from app.schemas.payments import PersonRef
from app.services import ledger
from app.services.wages import ZERO

router = APIRouter(tags=["dashboard"])

MONTHS = 6
TOP = 6


def _month_starts(today: dt.date) -> list[dt.date]:
    """The first day of each of the last 6 months, oldest first, this month last."""
    starts = []
    year, month = today.year, today.month
    for _ in range(MONTHS):
        starts.append(dt.date(year, month, 1))
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return starts[::-1]


@router.get("/dashboard")
def get_dashboard(
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> Dashboard:
    today = clock.today()
    mine = Employment.employer_id == employer.id
    month_start = today.replace(day=1)

    counts = dict(
        db.execute(
            select(Employment.status, func.count()).where(mine).group_by(Employment.status)
        ).all()
    )
    active = db.execute(
        select(Employment.id, Employment.joined_at, Employee.name, Group.name)
        .join(Employment.employee)
        .outerjoin(Group, Group.id == Employment.group_id)
        .where(mine, Employment.status == "active")
    ).all()
    active_ids = [row[0] for row in active]
    roster = [row[0] for row in active if row[1] <= today]
    statuses = ledger.today_statuses(db, roster)
    balances = ledger.balances(db, active_ids)
    dues = sorted(
        ((row, balances[row[0]]) for row in active if balances[row[0]] > 0),
        key=lambda item: (-item[1], item[0][2].lower()),
    )

    paid_all, paid_month = db.execute(
        select(
            func.coalesce(func.sum(Payment.amount), ZERO),
            func.coalesce(func.sum(Payment.amount).filter(Payment.paid_on >= month_start), ZERO),
        )
        .join(Employment, Employment.id == Payment.employment_id)
        .where(mine, ledger.LIVE)
    ).one()

    starts = _month_starts(today)
    month_key = func.to_char(func.date_trunc("month", Attendance.date), "YYYY-MM")
    earned_by = dict(
        db.execute(
            select(month_key, func.sum(Attendance.earned_amount))
            .join(Employment, Employment.id == Attendance.employment_id)
            .where(mine, Attendance.date >= starts[0], Attendance.date <= today)
            .group_by(month_key)
        ).all()
    )
    pay_key = func.to_char(func.date_trunc("month", Payment.paid_on), "YYYY-MM")
    paid_by = dict(
        db.execute(
            select(pay_key, func.sum(Payment.amount))
            .join(Employment, Employment.id == Payment.employment_id)
            .where(mine, ledger.LIVE, Payment.paid_on >= starts[0])
            .group_by(pay_key)
        ).all()
    )
    months = [
        MonthTotals(
            month=(key := f"{s.year:04d}-{s.month:02d}"),
            earned=earned_by.get(key, ZERO),
            paid=paid_by.get(key, ZERO),
        )
        for s in starts
    ]

    recent = db.execute(
        select(Payment, Employee.name, Group.name)
        .join(Employment, Employment.id == Payment.employment_id)
        .join(Employee, Employee.id == Employment.employee_id)
        .outerjoin(PaymentBatch, PaymentBatch.id == Payment.batch_id)
        .outerjoin(Group, Group.id == PaymentBatch.group_id)
        .where(mine, ledger.LIVE)
        .order_by(Payment.paid_on.desc(), Payment.paid_at.desc(), Payment.id.desc())
        .limit(TOP)
    ).all()

    group_count = (
        db.scalar(select(func.count()).select_from(Group).where(Group.employer_id == employer.id))
        if employer.enable_group_features
        else 0
    )
    return Dashboard(
        paid_all_time=paid_all,
        paid_this_month=paid_month,
        due_total=sum((b for _, b in dues), ZERO),
        due_count=len(dues),
        active_count=counts.get("active", 0),
        inactive_count=counts.get("inactive", 0),
        group_count=group_count or 0,
        today=TodayCount(
            present=sum(1 for s in statuses.values() if s == "present"), active=len(roster)
        ),
        months=months,
        recent_payments=[
            RecentPayment(
                id=p.id,
                date=p.paid_on,
                amount=p.amount,
                employment=PersonRef(id=p.employment_id, name=name),
                group_name=group_name,
            )
            for p, name, group_name in recent
        ],
        highest_dues=[
            HighestDue(employment_id=row[0], name=row[2], group_name=row[3], balance=balance)
            for row, balance in dues[:TOP]
        ],
    )
