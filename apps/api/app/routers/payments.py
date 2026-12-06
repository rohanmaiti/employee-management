"""Payments: pay one employee, pay a group, and the views over what was paid.

Payments are final: there is no edit, delete or void route. Any positive amount is
allowed; paying more than is due is an advance that future earnings absorb. Both POSTs
take an Idempotency-Key header so a double tap pays once.
"""

import datetime as dt
from collections.abc import Callable
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.db import get_db, get_session_scope
from app.core.security import get_current_employer
from app.models import (
    Employee,
    Employer,
    Employment,
    IdempotencyKey,
    Payment,
    PaymentBatch,
)
from app.routers.employees import get_employment
from app.schemas.common import GroupRef
from app.schemas.payments import (
    BatchCreate,
    BatchDetail,
    BatchMember,
    BatchRef,
    BatchSaved,
    EmployeePaymentsPage,
    FeedGroup,
    FeedIndividual,
    GroupPayout,
    MemberBalance,
    NotificationOut,
    PaymentCreate,
    PaymentDetail,
    PaymentFeed,
    PaymentOut,
    PaymentSaved,
    PaymentSummary,
    PersonContact,
    PersonRef,
    SummaryRange,
)
from app.services import ledger, notifications
from app.services.groups import get_group

router = APIRouter(tags=["payments"])

ZERO = Decimal("0.00")
NOT_FOUND = {404: {"description": "No such payment, batch, employee or group for this employer"}}
IdempotencyHeader = Header(
    None,
    alias="Idempotency-Key",
    max_length=100,
    description="Repeat a request with the same key to get the first result, not a second payment",
)


def _not_found(what: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found")


def _group_ref(batch: PaymentBatch) -> GroupRef:
    return GroupRef(id=batch.group.id, name=batch.group.name, color=batch.group.color)


def _notifications(payment: Payment) -> list[NotificationOut]:
    return [
        NotificationOut(channel=n.channel, status=n.status, error=n.error)  # type: ignore[arg-type]
        for n in payment.notifications
    ]


def _payment_out(payment: Payment) -> PaymentOut:
    batch = payment.batch
    return PaymentOut(
        id=payment.id,
        date=payment.paid_on,
        amount=payment.amount,
        note=payment.note,
        method=payment.method,
        batch=BatchRef(id=batch.id, group_id=batch.group_id, group_name=batch.group.name)
        if batch
        else None,
        notifications=_notifications(payment),
    )


def _batch_detail(batch: PaymentBatch) -> BatchDetail:
    live = [p for p in batch.payments if p.voided_at is None]
    return BatchDetail(
        id=batch.id,
        date=batch.paid_on,
        note=batch.note,
        method=live[0].method if live else "cash",  # type: ignore[arg-type]
        group=_group_ref(batch),
        items=[
            BatchMember(
                payment_id=p.id,
                employment_id=p.employment_id,
                name=p.employment.employee.name,
                amount=p.amount,
                notifications=_notifications(p),
            )
            for p in live
        ],
        total=sum((p.amount for p in live), ZERO),
    )


def _my_payment(db: Session, employer: Employer, payment_id: int) -> Payment:
    payment = db.scalars(
        select(Payment)
        .join(Payment.employment)
        .where(Payment.id == payment_id, Employment.employer_id == employer.id)
    ).one_or_none()
    if payment is None:
        raise _not_found("Payment")
    return payment


def _my_batch(db: Session, employer: Employer, batch_id: int) -> PaymentBatch:
    batch = db.scalars(
        select(PaymentBatch).filter_by(id=batch_id, employer_id=employer.id)
    ).one_or_none()
    if batch is None:
        raise _not_found("Group payout")
    return batch


# --- idempotency ---------------------------------------------------------------------


def _replayed(db: Session, employer: Employer, key: str | None, kind: str) -> int | None:
    """The id the first request with this key created, if there was one."""
    if not key:
        return None
    claim = db.scalars(
        select(IdempotencyKey).filter_by(employer_id=employer.id, key=key)
    ).one_or_none()
    if claim is None:
        return None
    if claim.kind != kind:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This Idempotency-Key was used for a different request",
        )
    return claim.target_id


def _commit_once(
    db: Session, employer: Employer, key: str | None, kind: str, target_id: Callable[[], int]
) -> int | None:
    """Commit the new rows, claiming the key in the same transaction.

    Returns None when this request's rows were saved, or the id the winning request
    created when another request with the same key committed first.
    """
    if key:
        db.add(IdempotencyKey(employer_id=employer.id, key=key, kind=kind, target_id=target_id()))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        winner = _replayed(db, employer, key, kind)
        if winner is None:
            raise
        return winner
    return None


# --- pay -----------------------------------------------------------------------------


def _saved_payment(db: Session, employer: Employer, payment_id: int) -> PaymentSaved:
    payment = _my_payment(db, employer, payment_id)
    balance = ledger.balances(db, [payment.employment_id])[payment.employment_id]
    return PaymentSaved(
        payment=_payment_out(payment),
        balance=balance,
        whatsapp_url=notifications.whatsapp_url(db, payment),
        sms_url=notifications.sms_url(db, payment),
    )


@router.post("/payments", status_code=status.HTTP_201_CREATED, responses=NOT_FOUND)
def pay_employee(
    body: PaymentCreate,
    background: BackgroundTasks,
    idempotency_key: str | None = IdempotencyHeader,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
    session_scope: notifications.SessionScope = Depends(get_session_scope),
) -> PaymentSaved:
    """Pay one employee in cash. More than is due is fine: the rest is an advance.

    The receipt goes out after the response (see services/notifications.py); it can
    never fail the payment.
    """
    if (replay := _replayed(db, employer, idempotency_key, "payment")) is not None:
        return _saved_payment(db, employer, replay)

    employment = get_employment(db, employer, body.employment_id)
    payment = Payment(
        employment_id=employment.id,
        amount=body.amount,
        method=body.method,
        note=body.note,
        paid_on=clock.today(),
    )
    db.add(payment)
    db.flush()
    winner = _commit_once(db, employer, idempotency_key, "payment", lambda: payment.id)
    if winner is None:
        _notify(db, background, session_scope, [payment])
    return _saved_payment(db, employer, winner or payment.id)


def _notify(
    db: Session,
    background: BackgroundTasks,
    session_scope: notifications.SessionScope,
    payments: list[Payment],
) -> None:
    """Record the receipts and send them after the response. Never raises."""
    try:
        pending = notifications.queue(db, payments)
    except Exception:  # noqa: BLE001 - the payment is committed; a receipt must not undo it
        db.rollback()
        return
    background.add_task(notifications.deliver, session_scope, pending)


def _saved_batch(db: Session, employer: Employer, batch_id: int) -> BatchSaved:
    batch = _my_batch(db, employer, batch_id)
    detail = _batch_detail(batch)
    ids = [item.employment_id for item in detail.items]
    balances = ledger.balances(db, ids)
    wa = {p.employment_id: notifications.whatsapp_url(db, p) for p in batch.payments}
    sms = {p.employment_id: notifications.sms_url(db, p) for p in batch.payments}
    return BatchSaved(
        batch=detail,
        total=detail.total,
        balances=[
            MemberBalance(employment_id=i, balance=balances[i], whatsapp_url=wa[i], sms_url=sms[i])
            for i in ids
        ],
    )


@router.post(
    "/payment-batches",
    status_code=status.HTTP_201_CREATED,
    responses={**NOT_FOUND, 409: {"description": "Someone is not an active member of the group"}},
)
def pay_group(
    body: BatchCreate,
    background: BackgroundTasks,
    idempotency_key: str | None = IdempotencyHeader,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
    session_scope: notifications.SessionScope = Depends(get_session_scope),
) -> BatchSaved:
    """Pay several members of a group at once: one batch, one payment each, all or nothing."""
    if (replay := _replayed(db, employer, idempotency_key, "batch")) is not None:
        return _saved_batch(db, employer, replay)

    group = get_group(db, employer, body.group_id)
    ids = [item.employment_id for item in body.items]
    employments = {
        e.id: e
        for e in db.scalars(
            select(Employment).where(Employment.id.in_(ids), Employment.employer_id == employer.id)
        ).unique()
    }
    if len(employments) != len(ids):
        raise _not_found("Employee")
    for employment in employments.values():
        if employment.group_id != group.id or employment.status != "active":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Employee {employment.id} is not an active member of this group",
            )

    today = clock.today()
    batch = PaymentBatch(employer_id=employer.id, group_id=group.id, note=body.note, paid_on=today)
    db.add(batch)
    db.flush()
    for item in body.items:
        db.add(
            Payment(
                employment_id=item.employment_id,
                amount=item.amount,
                method=body.method,
                note=body.note,
                paid_on=today,
                batch_id=batch.id,
            )
        )
    db.flush()
    winner = _commit_once(db, employer, idempotency_key, "batch", lambda: batch.id)
    db.expire_all()
    if winner is None:
        _notify(db, background, session_scope, list(_my_batch(db, employer, batch.id).payments))
    return _saved_batch(db, employer, winner or batch.id)


# --- views ---------------------------------------------------------------------------


def _range_start(range_: SummaryRange, today: dt.date) -> tuple[dt.date | None, dt.date]:
    if range_ == "week":
        return today - dt.timedelta(days=6), today
    if range_ == "month":
        return today.replace(day=1), today
    if range_ == "last_month":
        end = today.replace(day=1) - dt.timedelta(days=1)
        return end.replace(day=1), end
    if range_ == "quarter":
        return today - dt.timedelta(days=89), today
    return None, today


@router.get("/payments/summary")
def payment_summary(
    range_: SummaryRange = Query("month", alias="range"),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> PaymentSummary:
    """The Payments page's cards: paid in a period, total due, and group payouts."""
    mine = (Employment.employer_id == employer.id, Payment.voided_at.is_(None))
    start, end = _range_start(range_, clock.today())
    in_range = (
        select(func.coalesce(func.sum(Payment.amount), ZERO), func.count())
        .join(Payment.employment)
        .where(*mine, Payment.paid_on <= end)
    )
    if start is not None:
        in_range = in_range.where(Payment.paid_on >= start)
    paid_in_range, count_in_range = db.execute(in_range).one()

    via_groups = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), ZERO))
        .join(Payment.employment)
        .where(*mine, Payment.batch_id.is_not(None))
    )
    batch_count = db.scalar(
        select(func.count())
        .select_from(PaymentBatch)
        .where(PaymentBatch.employer_id == employer.id)
    )

    active = db.scalars(
        select(Employment.id).where(
            Employment.employer_id == employer.id, Employment.status == "active"
        )
    ).all()
    dues = [b for b in ledger.balances(db, active).values() if b > 0]
    return PaymentSummary(
        paid_in_range=paid_in_range,
        count_in_range=count_in_range,
        due_total=sum(dues, ZERO),
        due_count=len(dues),
        batch_count=batch_count or 0,
        paid_via_groups=via_groups or ZERO,
    )


def _ids(value: str | None) -> set[int] | None:
    return {int(part) for part in value.split(",") if part} if value else None


@router.get("/payments/feed")
def payment_feed(
    type_: str = Query("all", alias="type", pattern="^(all|individual|group)$"),
    search: str | None = Query(None, max_length=100),
    from_: dt.date | None = Query(None, alias="from"),
    to: dt.date | None = None,
    min_: Decimal | None = Query(None, alias="min", ge=0),
    max_: Decimal | None = Query(None, alias="max", ge=0),
    employment_ids: str | None = Query(
        None,
        pattern=r"^\d+(,\d+)*$",
        description="Comma-separated. Group payouts then count only these people's share",
    ),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> PaymentFeed:
    """Individual payments and group payouts, newest first; a payout is one row."""
    people = _ids(employment_ids)
    term = (search or "").strip().lower()

    def in_dates(day: dt.date) -> bool:
        return (from_ is None or day >= from_) and (to is None or day <= to)

    def in_amounts(amount: Decimal) -> bool:
        return (min_ is None or amount >= min_) and (max_ is None or amount <= max_)

    rows: list[tuple[dt.datetime, FeedIndividual | FeedGroup]] = []
    if type_ != "group":
        for p in db.scalars(
            select(Payment)
            .join(Payment.employment)
            .where(
                Employment.employer_id == employer.id,
                Payment.batch_id.is_(None),
                Payment.voided_at.is_(None),
            )
        ).unique():
            name = p.employment.employee.name
            if people is not None and p.employment_id not in people:
                continue
            if term and term not in name.lower():
                continue
            if not (in_dates(p.paid_on) and in_amounts(p.amount)):
                continue
            rows.append(
                (
                    p.paid_at,
                    FeedIndividual(
                        id=p.id,
                        date=p.paid_on,
                        amount=p.amount,
                        note=p.note,
                        employment=PersonRef(id=p.employment_id, name=name),
                    ),
                )
            )
    if type_ != "individual":
        for batch in db.scalars(
            select(PaymentBatch).where(PaymentBatch.employer_id == employer.id)
        ).unique():
            live = [p for p in batch.payments if p.voided_at is None]
            share = [p for p in live if people is None or p.employment_id in people]
            if people is not None and not share:
                continue
            names = [p.employment.employee.name.lower() for p in live]
            if term and term not in batch.group.name.lower() and not any(term in n for n in names):
                continue
            amount = sum((p.amount for p in share), ZERO)
            if not (in_dates(batch.paid_on) and in_amounts(amount)):
                continue
            rows.append(
                (
                    batch.created_at,
                    FeedGroup(
                        batch_id=batch.id,
                        date=batch.paid_on,
                        note=batch.note,
                        group=_group_ref(batch),
                        people_count=len(live),
                        amount=amount,
                    ),
                )
            )

    rows.sort(key=lambda r: (r[1].date, r[0]), reverse=True)
    items = [item for _, item in rows]

    # Due is "owed now", so the date and amount filters do not narrow it.
    covered = select(Employment.id).where(Employment.employer_id == employer.id)
    if people is not None:
        covered = covered.where(Employment.id.in_(people))
    else:
        covered = covered.where(Employment.status == "active")
        if term:
            covered = covered.join(Employment.employee).where(
                func.lower(Employee.name).contains(term)
            )
    due = sum((b for b in ledger.balances(db, db.scalars(covered).all()).values() if b > 0), ZERO)
    return PaymentFeed(
        items=items,
        count=len(items),
        total_amount=sum((i.amount for i in items), ZERO),
        due_amount=due,
    )


@router.get("/employees/{employment_id}/payments", responses=NOT_FOUND)
def employee_payments(
    employment_id: int,
    from_: dt.date | None = Query(None, alias="from"),
    to: dt.date | None = None,
    min_: Decimal | None = Query(None, alias="min", ge=0),
    max_: Decimal | None = Query(None, alias="max", ge=0),
    page: int = Query(1, ge=1),
    page_size: int = Query(5, ge=1, le=100),
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> EmployeePaymentsPage:
    """One employee's payments, newest first, 5 a page; the total covers every filtered row."""
    employment = get_employment(db, employer, employment_id)
    base = select(Payment).where(
        Payment.employment_id == employment.id, Payment.voided_at.is_(None)
    )
    filtered = base
    if from_ is not None:
        filtered = filtered.where(Payment.paid_on >= from_)
    if to is not None:
        filtered = filtered.where(Payment.paid_on <= to)
    if min_ is not None:
        filtered = filtered.where(Payment.amount >= min_)
    if max_ is not None:
        filtered = filtered.where(Payment.amount <= max_)

    unfiltered = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    sub = filtered.subquery()
    total, total_amount = db.execute(
        select(func.count(), func.coalesce(func.sum(sub.c.amount), ZERO))
    ).one()
    items = db.scalars(
        filtered.order_by(Payment.paid_on.desc(), Payment.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).unique()
    return EmployeePaymentsPage(
        items=[_payment_out(p) for p in items],
        total=total,
        total_count_unfiltered=unfiltered,
        total_amount=total_amount,
        page=page,
        page_size=page_size,
    )


@router.get("/groups/{group_id}/payouts", responses=NOT_FOUND)
def group_payouts(
    group_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> list[GroupPayout]:
    """This group's payouts, newest first."""
    group = get_group(db, employer, group_id)
    batches = db.scalars(
        select(PaymentBatch)
        .where(PaymentBatch.group_id == group.id)
        .order_by(PaymentBatch.paid_on.desc(), PaymentBatch.id.desc())
    ).unique()
    out = []
    for batch in batches:
        live = [p for p in batch.payments if p.voided_at is None]
        out.append(
            GroupPayout(
                batch_id=batch.id,
                date=batch.paid_on,
                note=batch.note,
                employee_count=len(live),
                total=sum((p.amount for p in live), ZERO),
            )
        )
    return out


# --- details -------------------------------------------------------------------------


@router.get("/payments/{payment_id}", responses=NOT_FOUND)
def get_payment(
    payment_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> PaymentDetail:
    payment = _my_payment(db, employer, payment_id)
    employee = payment.employment.employee
    return PaymentDetail(
        **_payment_out(payment).model_dump(),
        employment=PersonContact(
            id=payment.employment_id, name=employee.name, phone=employee.phone
        ),
        whatsapp_url=notifications.whatsapp_url(db, payment),
        sms_url=notifications.sms_url(db, payment),
    )


@router.post("/payments/{payment_id}/notify", responses=NOT_FOUND)
def resend_receipt(
    payment_id: int,
    background: BackgroundTasks,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
    session_scope: notifications.SessionScope = Depends(get_session_scope),
) -> list[NotificationOut]:
    """Send the receipt again on every channel that failed or was skipped."""
    payment = _my_payment(db, employer, payment_id)
    pending = notifications.queue(db, [payment], retry_only=True)
    background.add_task(notifications.deliver, session_scope, pending)
    return _notifications(payment)


@router.get("/payment-batches/{batch_id}", responses=NOT_FOUND)
def get_batch(
    batch_id: int,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> BatchDetail:
    return _batch_detail(_my_batch(db, employer, batch_id))
