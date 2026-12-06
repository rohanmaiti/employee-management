"""Attendance: the day sheet, saving today, and an employee's month calendar."""

import datetime as dt
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import EffectiveTerms

AttendanceStatus = Literal["present", "absent"]
Hours = Annotated[Decimal, Field(ge=0, le=24, max_digits=4, decimal_places=2)]


class AttendanceRecord(BaseModel):
    status: AttendanceStatus
    regular_hours: Decimal
    overtime_hours: Decimal
    # The rates frozen on the row when it was saved.
    rate: Decimal
    ot_rate: Decimal
    earned: Decimal


class AttendanceRow(BaseModel):
    employment_id: int
    name: str
    phone: str
    effective_terms: EffectiveTerms
    record: AttendanceRecord | None


class AttendanceSummary(BaseModel):
    """Over the whole roster for the day, whatever the search or group filter."""

    total: int
    present: int
    absent: int
    wages: Decimal
    ot_hours: Decimal


class AttendanceDay(BaseModel):
    date: dt.date
    editable: bool
    summary: AttendanceSummary
    rows: list[AttendanceRow]


class PresentIn(BaseModel):
    employment_id: int
    regular_hours: Hours
    overtime_hours: Hours

    @model_validator(mode="after")
    def _total_hours(self) -> Self:
        total = self.regular_hours + self.overtime_hours
        if not Decimal(1) <= total <= Decimal(24):
            raise ValueError("Regular and overtime hours together must be 1 to 24")
        return self


class AttendanceSave(BaseModel):
    present: list[PresentIn] = []
    # Previously present people who are being unticked.
    absent: list[int] = []
    # The day the page was showing. A page left open past midnight must not write
    # yesterday's sheet into today, so a date other than today is refused (409).
    date: dt.date | None = None

    @model_validator(mode="after")
    def _each_once(self) -> Self:
        ids = [p.employment_id for p in self.present] + self.absent
        if len(ids) != len(set(ids)):
            raise ValueError("Each employee may appear only once")
        if not ids:
            raise ValueError("Nothing to save")
        return self


class CalendarDay(BaseModel):
    date: dt.date
    status: AttendanceStatus | None
    regular_hours: Decimal
    overtime_hours: Decimal
    earned: Decimal
    paid: Decimal


class CalendarSummary(BaseModel):
    present: int
    absent: int
    ot_hours: Decimal
    earned: Decimal
    paid: Decimal


class CalendarMonth(BaseModel):
    month: str
    days: list[CalendarDay]
    summary: CalendarSummary
