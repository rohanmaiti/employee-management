"""Request and response bodies for /groups and /search."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import GROUP_COLORS
from app.schemas.common import Rate, WorkHours

GroupName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
GroupColor = Literal[GROUP_COLORS]  # type: ignore[valid-type]
EmploymentIds = Annotated[list[int], Field(max_length=500)]


class GroupCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: GroupName
    color: GroupColor
    rate: Rate
    # Empty means "same as rate".
    ot_rate: Rate | None = None
    work_hours: WorkHours
    # Members to add straight away. Each must be my active employee with no group.
    employment_ids: EmploymentIds = []


class GroupUpdate(BaseModel):
    """Fields left out are unchanged; `ot_rate: null` means "same as rate"."""

    model_config = ConfigDict(extra="forbid")

    name: GroupName | None = None
    color: GroupColor | None = None
    rate: Rate | None = None
    ot_rate: Rate | None = None
    work_hours: WorkHours | None = None


class MembersAdd(BaseModel):
    model_config = ConfigDict(extra="forbid")

    employment_ids: Annotated[list[int], Field(min_length=1, max_length=500)]


class MemberPreview(BaseModel):
    employment_id: int
    name: str


class GroupOut(BaseModel):
    id: int
    name: str
    color: str
    rate: Decimal
    # Null means "same as rate".
    ot_rate: Decimal | None
    work_hours: Decimal
    created_on: date
    member_count: int


class GroupListItem(GroupOut):
    # The first 4 active members, by name.
    member_preview: list[MemberPreview]
    # Sum of the members' positive balances.
    due_total: Decimal


class GroupKpis(BaseModel):
    member_count: int
    paid_all_time: Decimal
    paid_this_month: Decimal
    pending_total: Decimal
    overpaid_total: Decimal


class GroupMember(BaseModel):
    employment_id: int
    name: str
    balance: Decimal


class GroupDetail(GroupOut):
    kpis: GroupKpis
    members: list[GroupMember]


class TermChange(BaseModel):
    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)

    field: str
    from_: str | None = Field(alias="from")
    to: str | None


class GroupEventOut(BaseModel):
    """One settings-history entry. The UI words the title from `kind` and `action`."""

    model_config = ConfigDict(serialize_by_alias=True)

    id: int
    kind: Literal["created", "update", "members"]
    action: Literal["added", "removed"] | None
    names: list[str]
    changes: list[TermChange]
    created_on: date
    created_at: datetime


class SearchEmployee(BaseModel):
    employment_id: int
    name: str
    phone: str
    group_name: str | None
    balance: Decimal


class SearchGroup(BaseModel):
    id: int
    name: str
    color: str
    member_count: int
    rate: Decimal


class SearchResult(BaseModel):
    employees: list[SearchEmployee]
    groups: list[SearchGroup]
