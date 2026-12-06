"""Payments: paying one employee, group payouts, the feed, summaries and details."""

import datetime as dt
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import BaseModel, BeforeValidator, Field, model_validator

from app.models import PaymentMethod
from app.schemas.common import GroupRef

Amount = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]


def _blank_to_none(value: object) -> object:
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


# The length limit sits on the str alone: on the whole union it would also be applied
# to the None a blank note becomes, and fail with a 500.
Note = Annotated[Annotated[str, Field(max_length=200)] | None, BeforeValidator(_blank_to_none)]


class PersonRef(BaseModel):
    id: int
    name: str


class PersonContact(PersonRef):
    phone: str


class BatchRef(BaseModel):
    id: int
    group_id: int
    group_name: str


NotificationStatus = Literal["pending", "sent", "failed", "skipped"]


class NotificationOut(BaseModel):
    """A receipt to the employee. `pending` until the send after the response finishes."""

    channel: Literal["email"]
    status: NotificationStatus
    # Why it failed or was skipped, e.g. "No email on file".
    error: str | None = None


class PaymentOut(BaseModel):
    id: int
    date: dt.date
    amount: Decimal
    note: str | None
    method: PaymentMethod
    batch: BatchRef | None
    notifications: list[NotificationOut]


class PaymentDetail(PaymentOut):
    employment: PersonContact
    # Open the employer's WhatsApp / Messages app with the receipt filled in.
    # None when the number is not marked as on WhatsApp.
    whatsapp_url: str | None
    sms_url: str


class PaymentCreate(BaseModel):
    employment_id: int
    amount: Amount
    note: Note = None
    method: PaymentMethod = PaymentMethod.cash


class PaymentSaved(BaseModel):
    payment: PaymentOut
    # The employee's balance after this payment (negative: an advance).
    balance: Decimal
    # None when the number is not marked as on WhatsApp.
    whatsapp_url: str | None
    sms_url: str


class BatchItemIn(BaseModel):
    employment_id: int
    amount: Amount


class BatchCreate(BaseModel):
    group_id: int
    note: Note = None
    method: PaymentMethod = PaymentMethod.cash
    items: list[BatchItemIn] = Field(min_length=1)

    @model_validator(mode="after")
    def _each_once(self) -> Self:
        ids = [i.employment_id for i in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each employee may appear only once")
        return self


class BatchMember(BaseModel):
    payment_id: int
    employment_id: int
    name: str
    amount: Decimal
    notifications: list[NotificationOut]


class BatchDetail(BaseModel):
    id: int
    date: dt.date
    note: str | None
    method: PaymentMethod
    group: GroupRef
    items: list[BatchMember]
    total: Decimal


class MemberBalance(BaseModel):
    employment_id: int
    balance: Decimal
    # None when the number is not marked as on WhatsApp.
    whatsapp_url: str | None
    sms_url: str


class BatchSaved(BaseModel):
    batch: BatchDetail
    total: Decimal
    balances: list[MemberBalance]


class FeedIndividual(BaseModel):
    kind: Literal["individual"] = "individual"
    id: int
    date: dt.date
    amount: Decimal
    note: str | None
    employment: PersonRef


class FeedGroup(BaseModel):
    kind: Literal["group"] = "group"
    batch_id: int
    date: dt.date
    note: str | None
    group: GroupRef
    people_count: int
    # With `employment_ids`, only the selected people's share.
    amount: Decimal


FeedItem = Annotated[FeedIndividual | FeedGroup, Field(discriminator="kind")]


class PaymentFeed(BaseModel):
    items: list[FeedItem]
    count: int
    total_amount: Decimal
    due_amount: Decimal = Field(
        description="What is still owed today to the people this filter covers (the chosen "
        "employees, else active employees matching the search, else everyone active)"
    )


SummaryRange = Literal["week", "month", "last_month", "quarter", "all"]


class PaymentSummary(BaseModel):
    paid_in_range: Decimal
    count_in_range: int
    due_total: Decimal
    due_count: int
    batch_count: int
    paid_via_groups: Decimal


class EmployeePaymentsPage(BaseModel):
    items: list[PaymentOut]
    # Rows matching the filters, and all of this employee's payments.
    total: int
    total_count_unfiltered: int
    # Σ over every filtered row, not just this page.
    total_amount: Decimal
    page: int
    page_size: int


class GroupPayout(BaseModel):
    batch_id: int
    date: dt.date
    note: str | None
    employee_count: int
    total: Decimal
