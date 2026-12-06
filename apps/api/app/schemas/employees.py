"""Request and response bodies for /employees."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.core import clock
from app.core.emails import looks_like_email, normalize_email
from app.core.phones import InvalidPhoneError, normalize_phone
from app.schemas.common import EffectiveTerms, Rate, WorkHours

Language = Literal["en", "bn"]
Status = Literal["active", "inactive"]


def _phone(value: str) -> str:
    try:
        return normalize_phone(value)
    except InvalidPhoneError as error:
        raise ValueError(str(error)) from None


def _email(value: str) -> str:
    value = normalize_email(value)
    if not looks_like_email(value):
        raise ValueError("Not a valid email address")
    return value


Phone = Annotated[str, Field(max_length=32), AfterValidator(_phone)]
Email = Annotated[str, Field(max_length=320), AfterValidator(_email)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


def _strip_spaces(value: object) -> object:
    return value.replace(" ", "") if isinstance(value, str) else value


# Typed as "1234 5678 9012" or "123456789012"; stored as 12 digits, encrypted.
AadhaarNumber = Annotated[str, BeforeValidator(_strip_spaces), Field(pattern=r"^\d{12}$")]


def _not_in_future(value: date) -> date:
    if value > clock.today():
        raise ValueError("Joining date cannot be in the future")
    return value


JoinedAt = Annotated[date, AfterValidator(_not_in_future)]


class TermsIn(BaseModel):
    """Group and wage terms given when adding someone.

    In a group, the group's terms apply and own terms must be left out. Without a group,
    `rate` and `work_hours` are required; an empty `ot_rate` means "same as rate".
    """

    group_id: int | None = None
    rate: Rate | None = None
    ot_rate: Rate | None = None
    work_hours: WorkHours | None = None
    joined_at: JoinedAt | None = None
    # Whether the phone number is on WhatsApp (the employer's say-so; off by default).
    has_whatsapp: bool = False

    @model_validator(mode="after")
    def _terms_match_group(self) -> Self:
        own = (self.rate, self.ot_rate, self.work_hours)
        if self.group_id is not None and any(v is not None for v in own):
            raise ValueError("Group members use the group's terms")
        if self.group_id is None and (self.rate is None or self.work_hours is None):
            raise ValueError("Without a group, rate and work_hours are required")
        return self


class EmployeeCreate(TermsIn):
    """Add a person who is not in the system yet."""

    model_config = ConfigDict(extra="forbid")

    name: Name
    phone: Phone
    email: Email | None = None
    aadhaar_number: AadhaarNumber | None = None
    language: Language = "bn"


class EmployeeLink(TermsIn):
    """Link a person who is already in the system.

    The phone or email the employer typed must match the person, so the endpoint cannot be
    used to link (and so read the details of) arbitrary employee ids.
    """

    model_config = ConfigDict(extra="forbid")

    employee_id: int
    phone: Phone | None = None
    email: Email | None = None


class EmploymentUpdate(BaseModel):
    """Fields left out are unchanged. Identity fields need `can_edit_identity`.

    `group_id: null` takes them out of their group: the rate, OT rate and work hours given
    become their own, and any not given are copied from the group they leave.
    """

    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    phone: Phone | None = None
    email: Email | None = None
    aadhaar_number: AadhaarNumber | None = None
    language: Language | None = None
    joined_at: JoinedAt | None = None
    group_id: int | None = None
    rate: Rate | None = None
    ot_rate: Rate | None = None
    work_hours: WorkHours | None = None
    has_whatsapp: bool | None = None


class EmployeeMatch(BaseModel):
    """The least needed to recognise a person: enough to confirm, not enough to harvest."""

    employee_id: int
    name: str
    masked_phone: str
    masked_email: str | None = None
    aadhaar_masked: str | None = None
    # Set when this person is already linked to the signed-in employer.
    employment_id: int | None = None


class LookupResult(BaseModel):
    match: EmployeeMatch | None


class EmployeeConflict(BaseModel):
    """409 body: the phone or email belongs to someone already in the system."""

    detail: str
    field: Literal["phone", "email"]
    match: EmployeeMatch


class EmploymentOut(BaseModel):
    """One of my employees: the shared identity plus my employment of them."""

    id: int
    employee_id: int
    name: str
    phone: str
    email: str | None
    # "XXXX XXXX 1234"; the full number is only on the profile (EmploymentDetail).
    aadhaar_masked: str | None
    language: Language
    status: Status
    joined_at: date
    has_whatsapp: bool
    group_id: int | None
    # Own terms; all empty while in a group. What is actually paid is `effective_terms`.
    rate: Decimal | None
    ot_rate: Decimal | None
    work_hours: Decimal | None
    effective_terms: EffectiveTerms
    # Earned minus paid: above 0 is due, below 0 is an advance.
    balance: Decimal
    today_status: Literal["present", "absent"]
    # False when another employer added this person; then only employment fields are editable.
    can_edit_identity: bool


class EmploymentDetail(EmploymentOut):
    """The profile: adds the full Aadhaar (for Show) and the all-time totals."""

    aadhaar_number: str | None
    earned_total: Decimal
    paid_total: Decimal
    payments_count: int
    last_payment_date: date | None


class EmploymentPage(BaseModel):
    items: list[EmploymentOut]
    total: int
    page: int
    page_size: int
