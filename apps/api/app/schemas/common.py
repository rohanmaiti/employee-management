"""Types shared by several routers' request and response bodies."""

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field

# Money and hours are decimals (JSON strings in responses), never floats.
Rate = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
WorkHours = Annotated[Decimal, Field(gt=0, le=24, max_digits=4, decimal_places=2)]


class GroupRef(BaseModel):
    id: int
    name: str
    color: str


class EffectiveTerms(BaseModel):
    """What this employment is paid now: its group's terms, or its own."""

    rate: Decimal
    # Already resolved: equals `rate` when no separate OT rate is set.
    ot_rate: Decimal
    work_hours: Decimal
    source: Literal["group", "own"]
    group: GroupRef | None
