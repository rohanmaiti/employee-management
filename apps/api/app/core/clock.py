"""The business date. Employers are in India, so "today" is the Asia/Kolkata date."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

BUSINESS_TZ = ZoneInfo("Asia/Kolkata")


def today() -> date:
    return datetime.now(BUSINESS_TZ).date()
