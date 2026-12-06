"""The employer's landing page: money and attendance at a glance."""

import datetime as dt
from decimal import Decimal

from pydantic import BaseModel

from app.schemas.payments import PersonRef


class TodayCount(BaseModel):
    present: int
    # Active employees on today's roster (joined on or before today).
    active: int


class MonthTotals(BaseModel):
    month: str  # YYYY-MM
    earned: Decimal
    paid: Decimal


class RecentPayment(BaseModel):
    id: int
    date: dt.date
    amount: Decimal
    employment: PersonRef
    # Set when the payment was part of a group payout.
    group_name: str | None


class HighestDue(BaseModel):
    employment_id: int
    name: str
    group_name: str | None
    balance: Decimal


class Dashboard(BaseModel):
    paid_all_time: Decimal
    paid_this_month: Decimal
    due_total: Decimal
    due_count: int
    active_count: int
    inactive_count: int
    group_count: int
    today: TodayCount
    # The last 6 months, oldest first, ending with this month.
    months: list[MonthTotals]
    recent_payments: list[RecentPayment]
    highest_dues: list[HighestDue]
