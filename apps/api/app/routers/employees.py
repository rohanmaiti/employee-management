"""An employer's employees: look up, add or link, list, view, edit, deactivate.

Every route is scoped to the signed-in employer through `employments`. An employment that
belongs to another employer is reported as 404, exactly like one that does not exist.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.aadhaar import decrypt_aadhaar, encrypt_aadhaar, mask_aadhaar
from app.core.db import get_db
from app.core.phones import mask_phone
from app.core.security import get_current_employer
from app.models import Employee, Employer, Employment
from app.schemas.common import EffectiveTerms, GroupRef
from app.schemas.employees import (
    Email,
    EmployeeConflict,
    EmployeeCreate,
    EmployeeLink,
    EmployeeMatch,
    EmploymentDetail,
    EmploymentOut,
    EmploymentPage,
    EmploymentUpdate,
    LookupResult,
    Phone,
    Status,
    TermsIn,
)
from app.services import ledger
from app.services.groups import get_group, record_members
from app.services.terms import clear_own_terms, copy_group_terms, effective_terms

router = APIRouter(prefix="/employees", tags=["employees"])

NOT_FOUND = {404: {"description": "No such employee (or group) for this employer"}}
CONFLICT = {409: {"model": EmployeeConflict, "description": "Phone or email already in use"}}

IDENTITY_FIELDS = ("name", "phone", "email", "aadhaar_number", "language")
REQUIRED_FIELDS = ("name", "phone", "language", "joined_at")
TERM_FIELDS = ("rate", "ot_rate", "work_hours")


# --- helpers -------------------------------------------------------------------------


def terms_out(employment: Employment) -> EffectiveTerms:
    terms = effective_terms(employment)
    group = terms.group
    return EffectiveTerms(
        rate=terms.rate,
        ot_rate=terms.ot_rate,
        work_hours=terms.work_hours,
        source=terms.source,
        group=GroupRef(id=group.id, name=group.name, color=group.color) if group else None,
    )


def _fields(employment: Employment, employer: Employer) -> dict:
    employee = employment.employee
    return {
        "id": employment.id,
        "employee_id": employee.id,
        "name": employee.name,
        "phone": employee.phone,
        "email": employee.email,
        "aadhaar_masked": mask_aadhaar(employee.aadhaar_last4),
        "language": employee.language,
        "status": employment.status,
        "joined_at": employment.joined_at,
        "has_whatsapp": employment.has_whatsapp,
        "group_id": employment.group_id,
        "rate": employment.rate,
        "ot_rate": employment.ot_rate,
        "work_hours": employment.work_hours,
        "effective_terms": terms_out(employment),
        "can_edit_identity": employee.created_by_employer_id == employer.id,
    }


def _out_many(
    db: Session, employments: list[Employment], employer: Employer
) -> list[EmploymentOut]:
    ids = [e.id for e in employments]
    balances = ledger.balances(db, ids)
    today = ledger.today_statuses(db, ids)
    return [
        EmploymentOut(**_fields(e, employer), balance=balances[e.id], today_status=today[e.id])
        for e in employments
    ]


def _out(db: Session, employment: Employment, employer: Employer) -> EmploymentOut:
    return _out_many(db, [employment], employer)[0]


def _detail(db: Session, employment: Employment, employer: Employer) -> EmploymentDetail:
    employee = employment.employee
    totals = ledger.totals(db, employment.id)
    today = ledger.today_statuses(db, [employment.id])[employment.id]
    return EmploymentDetail(
        **_fields(employment, employer),
        balance=totals.balance,
        today_status=today,
        aadhaar_number=(
            decrypt_aadhaar(employee.aadhaar_encrypted) if employee.aadhaar_encrypted else None
        ),
        earned_total=totals.earned,
        paid_total=totals.paid,
        payments_count=totals.payments_count,
        last_payment_date=totals.last_payment_date,
    )


def get_employment(db: Session, employer: Employer, employment_id: int) -> Employment:
    employment = db.scalars(
        select(Employment).filter_by(id=employment_id, employer_id=employer.id)
    ).one_or_none()
    if employment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")
    return employment


def _my_employment(db: Session, employer: Employer, employee_id: int) -> Employment | None:
    return db.scalars(
        select(Employment).filter_by(employer_id=employer.id, employee_id=employee_id)
    ).one_or_none()


def _mask_email(email: str | None) -> str | None:
    """ "shankar.pal@gmail.com" -> "sh*********@gmail.com"."""
    if not email:
        return None
    local, _, domain = email.partition("@")
    return local[:2] + "*" * max(len(local) - 2, 1) + "@" + domain


def _match(db: Session, employer: Employer, employee: Employee) -> EmployeeMatch:
    mine = _my_employment(db, employer, employee.id)
    return EmployeeMatch(
        employee_id=employee.id,
        name=employee.name,
        masked_phone=mask_phone(employee.phone),
        masked_email=_mask_email(employee.email),
        aadhaar_masked=mask_aadhaar(employee.aadhaar_last4),
        employment_id=mine.id if mine else None,
    )


def _find_existing(
    db: Session, phone: str | None, email: str | None, exclude_id: int | None = None
) -> tuple[Literal["phone", "email"], Employee] | None:
    """The person who already has this phone (checked first) or email, if any."""
    for field, value in (("phone", phone), ("email", email)):
        if value is None:
            continue
        query = select(Employee).where(getattr(Employee, field) == value)
        if exclude_id is not None:
            query = query.where(Employee.id != exclude_id)
        employee = db.scalars(query).one_or_none()
        if employee is not None:
            return field, employee  # type: ignore[return-value]
    return None


def _conflict(
    db: Session, employer: Employer, field: Literal["phone", "email"], employee: Employee
) -> JSONResponse:
    body = EmployeeConflict(
        detail=f"An employee with this {field} is already in the system",
        field=field,
        match=_match(db, employer, employee),
    )
    return JSONResponse(status_code=status.HTTP_409_CONFLICT, content=body.model_dump())


def escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _set_aadhaar(employee: Employee, number: str | None) -> None:
    employee.aadhaar_encrypted = encrypt_aadhaar(number) if number else None
    employee.aadhaar_last4 = number[-4:] if number else None


def _new_employment(
    db: Session, employer: Employer, employee: Employee, terms: TermsIn
) -> Employment:
    """An employment of `employee` on the given terms (group checked to be mine)."""
    group = get_group(db, employer, terms.group_id) if terms.group_id is not None else None
    employment = Employment(
        employer_id=employer.id,
        employee=employee,
        group=group,
        rate=terms.rate,
        ot_rate=terms.ot_rate,
        work_hours=terms.work_hours,
        has_whatsapp=terms.has_whatsapp,
    )
    if terms.joined_at is not None:
        employment.joined_at = terms.joined_at
    db.add(employment)
    if group is not None:
        record_members(db, group, "added", [employee.name])
    return employment


# --- routes --------------------------------------------------------------------------


@router.get("/lookup")
def lookup_employee(
    phone: Phone | None = None,
    email: Email | None = None,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> LookupResult:
    """Is this person already in the system? Returns only masked details to confirm them."""
    if phone is None and email is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Give a phone or an email"
        )
    found = _find_existing(db, phone, email)
    return LookupResult(match=_match(db, employer, found[1]) if found else None)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        200: {"model": EmploymentOut, "description": "Already linked"},
        **NOT_FOUND,
        **CONFLICT,
    },
)
def add_employee(
    body: EmployeeCreate | EmployeeLink,
    response: Response,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmploymentOut:
    """Create a new employee and link them to me, or link an existing one by `employee_id`.

    Either way the group / wage terms and joining date in the body apply to my employment.
    Linking someone already linked to me returns that employment (200), reactivating it.
    """
    if isinstance(body, EmployeeLink):
        return _link(body, response, employer, db)  # type: ignore[return-value]

    existing = _find_existing(db, body.phone, body.email)
    if existing is not None:
        return _conflict(db, employer, *existing)  # type: ignore[return-value]

    employee = Employee(
        name=body.name,
        phone=body.phone,
        email=body.email,
        language=body.language,
        created_by_employer_id=employer.id,
    )
    _set_aadhaar(employee, body.aadhaar_number)
    employment = _new_employment(db, employer, employee, body)
    try:
        db.commit()
    except IntegrityError:
        # Someone else added the same phone/email between our check and our insert.
        db.rollback()
        existing = _find_existing(db, body.phone, body.email)
        if existing is None:
            raise
        return _conflict(db, employer, *existing)  # type: ignore[return-value]
    db.refresh(employment)
    return _out(db, employment, employer)


def _link(body: EmployeeLink, response: Response, employer: Employer, db: Session) -> EmploymentOut:
    if body.phone is None and body.email is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Give the phone or email you looked the person up by",
        )
    employee = db.get(Employee, body.employee_id)
    matches = employee is not None and (
        (body.phone is not None and body.phone == employee.phone)
        or (body.email is not None and body.email == employee.email)
    )
    if employee is None or not matches:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")

    employment = _my_employment(db, employer, employee.id)
    if employment is not None:
        response.status_code = status.HTTP_200_OK
        if employment.status != "active":
            employment.status = "active"
            db.commit()
        return _out(db, employment, employer)

    employment = _new_employment(db, employer, employee, body)
    try:
        db.commit()
    except IntegrityError:
        # A double click linked them in a parallel request; return that link.
        db.rollback()
        employment = _my_employment(db, employer, employee.id)
        if employment is None:
            raise
        response.status_code = status.HTTP_200_OK
        return _out(db, employment, employer)
    db.refresh(employment)
    return _out(db, employment, employer)


@router.get("", responses=NOT_FOUND)
def list_employees(
    search: str | None = Query(None, max_length=100),
    status_: Status | None = Query(None, alias="status"),
    group_id: str | None = Query(
        None, pattern=r"^(none|\d+)$", description="A group id, or `none` for no group"
    ),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmploymentPage:
    """My employees, by name. `search` matches name, email or part of the phone number."""
    query = (
        select(Employment).join(Employment.employee).where(Employment.employer_id == employer.id)
    )
    if status_ is not None:
        query = query.where(Employment.status == status_)
    if group_id == "none":
        query = query.where(Employment.group_id.is_(None))
    elif group_id is not None:
        query = query.where(Employment.group_id == get_group(db, employer, int(group_id)).id)
    if search and search.strip():
        term = search.strip()
        pattern = f"%{escape_like(term)}%"
        conditions = [
            Employee.name.ilike(pattern, escape="\\"),
            Employee.email.ilike(pattern, escape="\\"),
        ]
        digits = "".join(ch for ch in term if ch.isdigit())
        if len(digits) >= 3:
            conditions.append(Employee.phone.like(f"%{digits}%"))
        query = query.where(or_(*conditions))

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(
        query.order_by(func.lower(Employee.name), Employment.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return EmploymentPage(
        items=_out_many(db, list(rows), employer), total=total, page=page, page_size=page_size
    )


@router.get("/{employment_id}", responses=NOT_FOUND)
def get_employee(
    employment_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmploymentDetail:
    """The profile, including the full Aadhaar number for the employer's Show."""
    return _detail(db, get_employment(db, employer, employment_id), employer)


@router.patch(
    "/{employment_id}",
    responses={
        403: {"description": "Identity fields belong to the employer who added this person"},
        **NOT_FOUND,
        **CONFLICT,
    },
)
def update_employee(
    employment_id: int,
    body: EmploymentUpdate,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmploymentDetail:
    """Edit an employee. Fields left out are unchanged; `email` and `aadhaar_number` may be null.

    Moving into or out of a group is recorded in the groups' settings history.
    """
    employment = get_employment(db, employer, employment_id)
    employee = employment.employee
    changes = body.model_dump(exclude_unset=True)

    for field in REQUIRED_FIELDS:
        if field in changes and changes[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"{field} cannot be empty"
            )

    identity = {k: v for k, v in changes.items() if k in IDENTITY_FIELDS}
    if identity and employee.created_by_employer_id != employer.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the employer who added this person can change their details",
        )

    existing = _find_existing(
        db, identity.get("phone"), identity.get("email"), exclude_id=employee.id
    )
    if existing is not None:
        return _conflict(db, employer, *existing)  # type: ignore[return-value]

    _apply_terms(db, employer, employment, changes)

    for field, value in identity.items():
        if field == "aadhaar_number":
            _set_aadhaar(employee, value)
        else:
            setattr(employee, field, value)
    if "joined_at" in changes:
        employment.joined_at = changes["joined_at"]
    if changes.get("has_whatsapp") is not None:
        employment.has_whatsapp = changes["has_whatsapp"]
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _find_existing(
            db, identity.get("phone"), identity.get("email"), exclude_id=employee.id
        )
        if existing is None:
            raise
        return _conflict(db, employer, *existing)  # type: ignore[return-value]
    db.refresh(employment)
    return _detail(db, employment, employer)


def _invalid(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail)


def _apply_terms(db: Session, employer: Employer, employment: Employment, changes: dict) -> None:
    """Group moves and own terms. Members are locked to their group's terms."""
    given = {k: changes[k] for k in TERM_FIELDS if k in changes}
    old_group = employment.group
    new_group = old_group
    if "group_id" in changes:
        gid = changes["group_id"]
        new_group = get_group(db, employer, gid) if gid is not None else None

    if new_group is not None and given:
        raise _invalid("Group members use the group's terms")

    if new_group is not old_group:
        name = employment.employee.name
        if old_group is not None:
            copy_group_terms(employment)
            record_members(db, old_group, "removed", [name])
        if new_group is not None:
            clear_own_terms(employment)
            record_members(db, new_group, "added", [name])
        employment.group = new_group

    if new_group is None and (given or "group_id" in changes):
        for field, value in given.items():
            setattr(employment, field, value)
        if employment.rate is None or employment.work_hours is None:
            raise _invalid("Without a group, rate and work_hours are required")


def _set_status(
    db: Session, employer: Employer, employment_id: int, value: Status
) -> EmploymentDetail:
    employment = get_employment(db, employer, employment_id)
    employment.status = value
    db.commit()
    return _detail(db, employment, employer)


@router.post("/{employment_id}/deactivate", responses=NOT_FOUND)
def deactivate_employee(
    employment_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmploymentDetail:
    """Unlink without deleting: history stays, and the employee can be reactivated."""
    return _set_status(db, employer, employment_id, "inactive")


@router.post("/{employment_id}/reactivate", responses=NOT_FOUND)
def reactivate_employee(
    employment_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmploymentDetail:
    return _set_status(db, employer, employment_id, "active")
