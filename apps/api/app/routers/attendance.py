"""Attendance: the day sheet, saving today, and an employee's month calendar.

Everyone is absent unless marked present. Only today (Asia/Kolkata) can be written; past
days are read only. Each saved row freezes the rate and OT rate in force at that moment.
"""

import calendar
import datetime as dt
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core import clock
from app.core.db import get_db
from app.core.security import get_current_employer
from app.models import Attendance, Employee, Employer, Employment, Payment
from app.routers.employees import escape_like, get_employment, terms_out
from app.schemas.attendance import (
    AttendanceDay,
    AttendanceRecord,
    AttendanceRow,
    AttendanceSave,
    AttendanceSummary,
    CalendarDay,
    CalendarMonth,
    CalendarSummary,
)
from app.services.groups import get_group
from app.services.ledger import LIVE
from app.services.terms import effective_terms
from app.services.wages import ZERO, day_earnings

router = APIRouter(tags=["attendance"])

NOT_FOUND = {404: {"description": "No such employee (or group) for this employer"}}
NOT_TODAY = {409: {"description": "Only today's attendance can be written"}}


def _roster(db: Session, employer: Employer, day: dt.date):
    """Who is on the sheet for a day: active employments that had joined by then."""
    return (
        select(Employment)
        .join(Employment.employee)
        .where(
            Employment.employer_id == employer.id,
            Employment.status == "active",
            Employment.joined_at <= day,
        )
    )


def _record(row: Attendance) -> AttendanceRecord:
    return AttendanceRecord(
        status=row.status,  # type: ignore[arg-type]
        regular_hours=row.regular_hours,
        overtime_hours=row.overtime_hours,
        rate=row.rate,
        ot_rate=row.ot_rate,
        earned=row.earned_amount,
    )


def _day(
    db: Session,
    employer: Employer,
    day: dt.date,
    search: str | None = None,
    group_id: str | None = None,
) -> AttendanceDay:
    everyone = list(db.scalars(_roster(db, employer, day)).unique())
    records = {
        row.employment_id: row
        for row in db.scalars(
            select(Attendance).where(
                Attendance.date == day,
                Attendance.employment_id.in_([e.id for e in everyone]),
            )
        )
    }
    present = [r for e in everyone if (r := records.get(e.id)) and r.status == "present"]
    summary = AttendanceSummary(
        total=len(everyone),
        present=len(present),
        absent=len(everyone) - len(present),
        wages=sum((r.earned_amount for r in present), ZERO),
        ot_hours=sum((r.overtime_hours for r in present), ZERO),
    )

    query = _roster(db, employer, day)
    if group_id == "none":
        query = query.where(Employment.group_id.is_(None))
    elif group_id is not None:
        query = query.where(Employment.group_id == get_group(db, employer, int(group_id)).id)
    if search and search.strip():
        term = search.strip()
        conditions = [Employee.name.ilike(f"%{escape_like(term)}%", escape="\\")]
        digits = "".join(ch for ch in term if ch.isdigit())
        if len(digits) >= 3:
            conditions.append(Employee.phone.like(f"%{digits}%"))
        query = query.where(or_(*conditions))
    shown = db.scalars(query.order_by(func.lower(Employee.name), Employment.id)).unique()

    rows = [
        AttendanceRow(
            employment_id=e.id,
            name=e.employee.name,
            phone=e.employee.phone,
            effective_terms=terms_out(e),
            record=_record(records[e.id]) if e.id in records else None,
        )
        for e in shown
    ]
    return AttendanceDay(date=day, editable=day == clock.today(), summary=summary, rows=rows)


@router.get("/attendance", responses=NOT_FOUND)
def get_attendance(
    date: dt.date | None = Query(None, description="Defaults to today"),
    search: str | None = Query(None, max_length=100),
    group_id: str | None = Query(
        None, pattern=r"^(none|\d+)$", description="A group id, or `none` for no group"
    ),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> AttendanceDay:
    """The day sheet: everyone on the roster that day and their record, if any."""
    today = clock.today()
    day = date or today
    if day > today:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="That day hasn't happened"
        )
    return _day(db, employer, day, search, group_id)


@router.put(
    "/attendance/today",
    responses={
        **NOT_FOUND,
        409: {"description": "Not today, or an employee who is inactive or not yet joined"},
    },
)
def save_today(
    body: AttendanceSave,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> AttendanceDay:
    """Mark people present (with hours) or back to absent, for today only."""
    today = clock.today()
    if body.date is not None and body.date != today:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only today's attendance can be marked or edited",
        )

    ids = [p.employment_id for p in body.present] + body.absent
    employments = {
        e.id: e
        for e in db.scalars(
            select(Employment)
            .where(Employment.id.in_(ids), Employment.employer_id == employer.id)
            .with_for_update(of=Employment)
        ).unique()
    }
    if len(employments) != len(ids):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")
    for employment in employments.values():
        if employment.status != "active" or employment.joined_at > today:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Employee {employment.id} is not on today's roster",
            )

    values = []
    for p in body.present:
        terms = effective_terms(employments[p.employment_id])
        values.append(
            {
                "employment_id": p.employment_id,
                "status": "present",
                "regular_hours": p.regular_hours,
                "overtime_hours": p.overtime_hours,
                "earned_amount": day_earnings(p.regular_hours, p.overtime_hours, terms),
                "rate": terms.rate,
                "ot_rate": terms.ot_rate,
            }
        )
    for employment_id in body.absent:
        terms = effective_terms(employments[employment_id])
        values.append(
            {
                "employment_id": employment_id,
                "status": "absent",
                "regular_hours": ZERO,
                "overtime_hours": ZERO,
                "earned_amount": ZERO,
                "rate": terms.rate,
                "ot_rate": terms.ot_rate,
            }
        )
    for v in values:
        v["date"] = today

    statement = insert(Attendance).values(values)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[Attendance.employment_id, Attendance.date],
            set_={
                column: statement.excluded[column]
                for column in (
                    "status",
                    "regular_hours",
                    "overtime_hours",
                    "earned_amount",
                    "rate",
                    "ot_rate",
                )
            }
            | {"updated_at": func.now()},
        )
    )
    db.commit()
    return _day(db, employer, today)


@router.get("/employees/{employment_id}/calendar", responses=NOT_FOUND)
def get_calendar(
    employment_id: int,
    month: str | None = Query(
        None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="YYYY-MM; defaults to this month"
    ),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> CalendarMonth:
    """One month of an employee's days.

    Every finished day (from joining up to yesterday) is listed: one with no row is absent,
    since an unmarked day becomes absent once it is over. Today is listed only once it has a
    row or a payment, as it can still be marked.
    """
    employment = get_employment(db, employer, employment_id)
    today = clock.today()
    year, mon = (int(part) for part in month.split("-")) if month else (today.year, today.month)
    start = dt.date(year, mon, 1)
    end = dt.date(year, mon, calendar.monthrange(year, mon)[1])

    rows = db.scalars(
        select(Attendance)
        .where(
            Attendance.employment_id == employment.id,
            Attendance.date.between(start, end),
        )
        .order_by(Attendance.date)
    ).all()
    paid_rows = db.execute(
        select(Payment.paid_on, func.sum(Payment.amount))
        .where(
            Payment.employment_id == employment.id,
            Payment.paid_on.between(start, end),
            LIVE,
        )
        .group_by(Payment.paid_on)
    ).all()
    paid_on: dict[dt.date, Decimal] = {d: amount for d, amount in paid_rows}
    by_date = {r.date: r for r in rows}
    first, last = max(start, employment.joined_at), min(end, today - dt.timedelta(days=1))
    finished = {first + dt.timedelta(days=n) for n in range((last - first).days + 1)}
    days = []
    for day in sorted(by_date.keys() | paid_on.keys() | finished):
        r = by_date.get(day)
        unmarked = "absent" if day < today and day >= employment.joined_at else None
        days.append(
            CalendarDay(
                date=day,
                status=r.status if r else unmarked,  # type: ignore[arg-type]
                regular_hours=r.regular_hours if r else ZERO,
                overtime_hours=r.overtime_hours if r else ZERO,
                earned=r.earned_amount if r else ZERO,
                paid=paid_on.get(day, ZERO),
            )
        )
    present = [r for r in rows if r.status == "present"]
    summary = CalendarSummary(
        present=len(present),
        absent=sum(1 for d in days if d.status == "absent"),
        ot_hours=sum((r.overtime_hours for r in present), ZERO),
        earned=sum((r.earned_amount for r in rows), ZERO),
        paid=sum(paid_on.values(), ZERO),
    )
    return CalendarMonth(month=f"{year:04d}-{mon:02d}", days=days, summary=summary)
