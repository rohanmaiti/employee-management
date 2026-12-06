"""Effective wage terms: the one place that decides what an employment is paid.

In a group, the group's terms apply (members have no terms of their own). Otherwise the
employment's own terms apply. An empty OT rate means "same as the hourly rate".
"""

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.models import Employment, Group

ZERO = Decimal("0")


@dataclass(frozen=True)
class Terms:
    rate: Decimal
    ot_rate: Decimal
    work_hours: Decimal
    source: Literal["group", "own"]
    group: Group | None


def effective_terms(employment: Employment) -> Terms:
    group = employment.group
    if group is not None:
        return Terms(
            rate=group.rate,
            ot_rate=group.ot_rate if group.ot_rate is not None else group.rate,
            work_hours=group.work_hours,
            source="group",
            group=group,
        )
    rate = employment.rate if employment.rate is not None else ZERO
    return Terms(
        rate=rate,
        ot_rate=employment.ot_rate if employment.ot_rate is not None else rate,
        work_hours=employment.work_hours if employment.work_hours is not None else ZERO,
        source="own",
        group=None,
    )


def copy_group_terms(employment: Employment) -> None:
    """Give an employment leaving its group the group's current terms as its own."""
    group = employment.group
    if group is None:
        return
    employment.rate = group.rate
    employment.ot_rate = group.ot_rate
    employment.work_hours = group.work_hours


def clear_own_terms(employment: Employment) -> None:
    """Members are locked to the group's terms, so they keep none of their own."""
    employment.rate = None
    employment.ot_rate = None
    employment.work_hours = None
