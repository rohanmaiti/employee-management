"""Payments: balances, advances, group payouts, idempotency, views — and isolation."""

from collections.abc import Callable
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Payment

EMPLOYEES = "/api/v1/employees"
GROUPS = "/api/v1/groups"
PAYMENTS = "/api/v1/payments"
BATCHES = "/api/v1/payment-batches"
TODAY = "/api/v1/attendance/today"

SignIn = Callable[[str], TestClient]


class Clock:
    def __init__(self, day: date) -> None:
        self.day = day

    def __call__(self) -> date:
        return self.day


@pytest.fixture
def now(monkeypatch: pytest.MonkeyPatch) -> Clock:
    fake = Clock(date(2026, 6, 15))
    monkeypatch.setattr(clock, "today", fake)
    return fake


@pytest.fixture
def a(employer_client: SignIn, now: Clock) -> TestClient:
    return employer_client("a@example.com")


@pytest.fixture
def b(employer_client: SignIn, now: Clock) -> TestClient:
    return employer_client("b@example.com")


def employee(client: TestClient, name: str, phone: str, **fields: object) -> dict:
    body = {
        "name": name,
        "phone": phone,
        "rate": "100",
        "work_hours": "8",
        "joined_at": "2026-01-01",
    }
    response = client.post(EMPLOYEES, json={**body, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def group(client: TestClient, name: str = "Masons", **fields: object) -> dict:
    body = {"name": name, "color": "#0ea5e9", "rate": "100", "work_hours": "8", **fields}
    response = client.post(GROUPS, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def work(client: TestClient, *ids: int, hours: str = "8") -> None:
    present = [{"employment_id": i, "regular_hours": hours, "overtime_hours": "0"} for i in ids]
    assert client.put(TODAY, json={"present": present}).status_code == 200


def pay(client: TestClient, employment_id: int, amount: str, **fields: object) -> dict:
    response = client.post(
        PAYMENTS, json={"employment_id": employment_id, "amount": amount, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


def balance(client: TestClient, employment_id: int) -> str:
    return client.get(f"{EMPLOYEES}/{employment_id}").json()["balance"]


# --- balances ------------------------------------------------------------------------


def test_due_settled_and_advance(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    work(a, ravi["id"])  # earns 800
    assert balance(a, ravi["id"]) == "800.00"

    saved = pay(a, ravi["id"], "300", note="  Weekly  ")
    assert saved["balance"] == "500.00"
    assert saved["payment"]["note"] == "Weekly"
    assert saved["payment"]["method"] == "cash"
    assert saved["payment"]["batch"] is None
    assert saved["payment"]["date"] == "2026-06-15"

    assert pay(a, ravi["id"], "500")["balance"] == "0.00"
    # Paying more than is due is an advance, not an error.
    assert pay(a, ravi["id"], "1000")["balance"] == "-1000.00"

    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert (profile["paid_total"], profile["payments_count"]) == ("1800.00", 3)
    assert profile["last_payment_date"] == "2026-06-15"

    # Later earnings absorb the advance.
    now.day = date(2026, 6, 16)
    work(a, ravi["id"])
    assert balance(a, ravi["id"]) == "-200.00"


def test_voided_payments_are_ignored(a: TestClient, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    work(a, ravi["id"])
    paid = pay(a, ravi["id"], "300")
    db.execute(
        update(Payment).where(Payment.id == paid["payment"]["id"]).values(voided_at=clock_now())
    )
    db.commit()

    assert balance(a, ravi["id"]) == "800.00"
    assert a.get(f"{EMPLOYEES}/{ravi['id']}/payments").json()["total"] == 0
    assert a.get(f"{PAYMENTS}/feed").json()["count"] == 0


def clock_now():
    from datetime import UTC, datetime

    return datetime.now(UTC)


@pytest.mark.parametrize(
    "body",
    [
        {"amount": "0"},
        {"amount": "-5"},
        {"amount": "10.001"},
        {"amount": "100", "method": "upi"},
        {"amount": "100", "note": "x" * 201},
    ],
)
def test_payment_is_validated(a: TestClient, body: dict) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    assert a.post(PAYMENTS, json={"employment_id": ravi["id"], **body}).status_code == 422


@pytest.mark.parametrize("note", ["", "   ", None])
def test_blank_note_is_saved_as_none(a: TestClient, note: str | None) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, employment_ids=[ravi["id"]])
    assert pay(a, ravi["id"], "100", note=note)["payment"]["note"] is None
    batch = {
        "group_id": masons["id"],
        "note": note,
        "items": [{"employment_id": ravi["id"], "amount": "1"}],
    }
    response = a.post(BATCHES, json=batch)
    assert response.status_code == 201, response.text
    assert response.json()["batch"]["note"] is None


def test_there_is_no_edit_or_delete(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    paid = pay(a, ravi["id"], "100")
    path = f"{PAYMENTS}/{paid['payment']['id']}"
    assert a.patch(path, json={"amount": "1"}).status_code == 405
    assert a.delete(path).status_code == 405


# --- idempotency ---------------------------------------------------------------------


def test_idempotency_key_pays_once(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    work(a, ravi["id"])
    headers = {"Idempotency-Key": "tap-1"}
    body = {"employment_id": ravi["id"], "amount": "300"}
    first = a.post(PAYMENTS, json=body, headers=headers)
    again = a.post(PAYMENTS, json=body, headers=headers)
    assert first.status_code == again.status_code == 201
    assert first.json()["payment"]["id"] == again.json()["payment"]["id"]
    assert balance(a, ravi["id"]) == "500.00"

    # A different key is a different payment; a key reused for a batch is refused.
    a.post(PAYMENTS, json=body, headers={"Idempotency-Key": "tap-2"})
    assert balance(a, ravi["id"]) == "200.00"
    masons = group(a)
    batch = {"group_id": masons["id"], "items": [{"employment_id": ravi["id"], "amount": "1"}]}
    assert a.post(BATCHES, json=batch, headers=headers).status_code == 409


def test_idempotency_keys_are_per_employer(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    sumit = employee(b, "Sumit", "9000012345")
    headers = {"Idempotency-Key": "same"}
    a.post(PAYMENTS, json={"employment_id": ravi["id"], "amount": "10"}, headers=headers)
    response = b.post(
        PAYMENTS, json={"employment_id": sumit["id"], "amount": "20"}, headers=headers
    )
    assert response.status_code == 201
    assert response.json()["payment"]["amount"] == "20.00"


# --- group payouts -------------------------------------------------------------------


def test_group_payout(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    anita = employee(a, "Anita", "9123456789")
    masons = group(a, employment_ids=[ravi["id"], anita["id"]])
    work(a, ravi["id"], anita["id"])

    body = {
        "group_id": masons["id"],
        "note": "Week 24",
        "items": [
            {"employment_id": ravi["id"], "amount": "800"},
            {"employment_id": anita["id"], "amount": "1000"},
        ],
    }
    response = a.post(BATCHES, json=body)
    assert response.status_code == 201, response.text
    saved = response.json()
    assert saved["total"] == "1800.00"
    assert {(m["employment_id"], m["balance"]) for m in saved["balances"]} == {
        (ravi["id"], "0.00"),
        (anita["id"], "-200.00"),
    }
    batch = saved["batch"]
    assert batch["group"] == {"id": masons["id"], "name": "Masons", "color": "#0ea5e9"}
    assert [(i["name"], i["amount"]) for i in batch["items"]] == [
        ("Ravi", "800.00"),
        ("Anita", "1000.00"),
    ]

    assert a.get(f"{BATCHES}/{batch['id']}").json() == batch
    payouts = a.get(f"{GROUPS}/{masons['id']}/payouts").json()
    assert payouts == [
        {
            "batch_id": batch["id"],
            "date": "2026-06-15",
            "note": "Week 24",
            "employee_count": 2,
            "total": "1800.00",
        }
    ]
    # Each member's payment points back at the batch.
    page = a.get(f"{EMPLOYEES}/{anita['id']}/payments").json()
    assert page["items"][0]["batch"] == {
        "id": batch["id"],
        "group_id": masons["id"],
        "group_name": "Masons",
    }
    detail = a.get(f"{PAYMENTS}/{page['items'][0]['id']}").json()
    assert detail["employment"] == {"id": anita["id"], "name": "Anita", "phone": "+919123456789"}
    # Group KPIs follow.
    kpis = a.get(f"{GROUPS}/{masons['id']}").json()["kpis"]
    assert (kpis["paid_all_time"], kpis["paid_this_month"], kpis["overpaid_total"]) == (
        "1800.00",
        "1800.00",
        "200.00",
    )


def test_group_payout_is_all_or_nothing(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    anita = employee(a, "Anita", "9123456789")
    outsider = employee(a, "Sumit", "9000012345")
    gone = employee(a, "Gone", "9000054321")
    masons = group(a, employment_ids=[ravi["id"], anita["id"], gone["id"]])
    a.post(f"{EMPLOYEES}/{gone['id']}/deactivate")

    def batch(*items: tuple[int, str]) -> int:
        body = {
            "group_id": masons["id"],
            "items": [{"employment_id": i, "amount": amt} for i, amt in items],
        }
        return a.post(BATCHES, json=body).status_code

    assert batch((ravi["id"], "100"), (outsider["id"], "100")) == 409  # not a member
    assert batch((ravi["id"], "100"), (gone["id"], "100")) == 409  # inactive member
    assert batch((ravi["id"], "100"), (anita["id"], "0")) == 422  # bad amount
    assert batch((ravi["id"], "100"), (ravi["id"], "100")) == 422  # twice
    assert a.post(BATCHES, json={"group_id": masons["id"], "items": []}).status_code == 422

    # Nothing was written by any of those.
    assert a.get(f"{GROUPS}/{masons['id']}/payouts").json() == []
    assert a.get(f"{PAYMENTS}/feed").json()["count"] == 0


def test_batch_idempotency(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, employment_ids=[ravi["id"]])
    body = {"group_id": masons["id"], "items": [{"employment_id": ravi["id"], "amount": "50"}]}
    headers = {"Idempotency-Key": "batch-1"}
    first = a.post(BATCHES, json=body, headers=headers).json()
    again = a.post(BATCHES, json=body, headers=headers).json()
    assert first["batch"]["id"] == again["batch"]["id"]
    assert len(a.get(f"{GROUPS}/{masons['id']}/payouts").json()) == 1


# --- views ---------------------------------------------------------------------------


def test_feed(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi Kumar", "9876543210")
    anita = employee(a, "Anita", "9123456789")
    bapi = employee(a, "Bapi", "9000012345")
    masons = group(a, employment_ids=[anita["id"], bapi["id"]])

    now.day = date(2026, 6, 10)
    pay(a, ravi["id"], "500", note="Advance")
    now.day = date(2026, 6, 12)
    body = {
        "group_id": masons["id"],
        "items": [
            {"employment_id": anita["id"], "amount": "700"},
            {"employment_id": bapi["id"], "amount": "300"},
        ],
    }
    batch_id = a.post(BATCHES, json=body).json()["batch"]["id"]
    now.day = date(2026, 6, 14)
    pay(a, ravi["id"], "2000")

    feed = a.get(f"{PAYMENTS}/feed").json()
    assert [(i["kind"], i["date"], i["amount"]) for i in feed["items"]] == [
        ("individual", "2026-06-14", "2000.00"),
        ("group", "2026-06-12", "1000.00"),
        ("individual", "2026-06-10", "500.00"),
    ]
    assert (feed["count"], feed["total_amount"]) == (3, "3500.00")
    group_item = feed["items"][1]
    assert group_item["batch_id"] == batch_id
    assert (group_item["people_count"], group_item["group"]["name"]) == (2, "Masons")
    assert feed["items"][0]["employment"] == {"id": ravi["id"], "name": "Ravi Kumar"}

    def kinds(**params: object) -> list[tuple[str, str]]:
        items = a.get(f"{PAYMENTS}/feed", params=params).json()["items"]
        return [(i["kind"], i["amount"]) for i in items]

    assert kinds(type="group") == [("group", "1000.00")]
    assert kinds(type="individual") == [("individual", "2000.00"), ("individual", "500.00")]
    assert kinds(search="kumar") == [("individual", "2000.00"), ("individual", "500.00")]
    assert kinds(search="mason") == [("group", "1000.00")]
    assert kinds(search="bapi") == [("group", "1000.00")]  # a member's name finds the payout
    assert kinds(**{"from": "2026-06-11", "to": "2026-06-13"}) == [("group", "1000.00")]
    assert kinds(min="600", max="1500") == [("group", "1000.00")]
    # Only Bapi's share of the payout; the amount filter applies to the share.
    assert kinds(employment_ids=str(bapi["id"])) == [("group", "300.00")]
    assert kinds(employment_ids=str(bapi["id"]), min="500") == []
    assert kinds(employment_ids=f"{ravi['id']},{bapi['id']}") == [
        ("individual", "2000.00"),
        ("group", "300.00"),
        ("individual", "500.00"),
    ]
    assert a.get(f"{PAYMENTS}/feed", params={"employment_ids": "1,x"}).status_code == 422


def test_feed_due_follows_the_people_filter(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi Kumar", "9876543210")
    anita = employee(a, "Anita", "9123456789")
    work(a, ravi["id"], anita["id"])  # each earns 8 × their rate
    pay(a, anita["id"], "100")
    ravi_due = balance(a, ravi["id"])
    anita_due = balance(a, anita["id"])

    def due(**params: object) -> str:
        return a.get(f"{PAYMENTS}/feed", params=params).json()["due_amount"]

    total = f"{Decimal(ravi_due) + Decimal(anita_due):.2f}"
    assert due() == total
    assert due(employment_ids=str(anita["id"])) == anita_due
    assert due(search="kumar") == ravi_due
    # Dates and amounts narrow the payments, not what is owed now.
    assert due(**{"from": "2000-01-01", "to": "2000-01-02"}) == total
    # Another employer's people count for nothing.
    assert (
        b.get(f"{PAYMENTS}/feed", params={"employment_ids": str(ravi["id"])}).json()["due_amount"]
        == "0.00"
    )


def test_summary_ranges(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    anita = employee(a, "Anita", "9123456789")
    masons = group(a, employment_ids=[anita["id"]])
    work(a, ravi["id"], anita["id"])  # both earn 800 on 15 Jun

    for day, amount in [
        (date(2026, 3, 1), "100"),
        (date(2026, 5, 20), "200"),
        (date(2026, 6, 2), "300"),
    ]:
        now.day = day
        pay(a, ravi["id"], amount)
    now.day = date(2026, 6, 14)
    a.post(
        BATCHES,
        json={"group_id": masons["id"], "items": [{"employment_id": anita["id"], "amount": "50"}]},
    )
    now.day = date(2026, 6, 15)

    def summary(range_: str) -> dict:
        return a.get(f"{PAYMENTS}/summary", params={"range": range_}).json()

    assert (summary("week")["paid_in_range"], summary("week")["count_in_range"]) == ("50.00", 1)
    assert summary("month")["paid_in_range"] == "350.00"
    assert summary("last_month")["paid_in_range"] == "200.00"
    assert summary("quarter")["paid_in_range"] == "550.00"
    assert summary("all")["paid_in_range"] == "650.00"
    whole = summary("month")
    # Ravi: 800 − 600 = 200 due; Anita: 800 − 50 = 750 due.
    assert (whole["due_total"], whole["due_count"]) == ("950.00", 2)
    assert (whole["batch_count"], whole["paid_via_groups"]) == (1, "50.00")
    assert a.get(f"{PAYMENTS}/summary", params={"range": "year"}).status_code == 422


def test_employee_payments_page(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    for day in range(1, 9):
        now.day = date(2026, 6, day)
        pay(a, ravi["id"], str(day * 100))

    path = f"{EMPLOYEES}/{ravi['id']}/payments"
    first = a.get(path).json()
    assert [i["amount"] for i in first["items"]] == [
        "800.00",
        "700.00",
        "600.00",
        "500.00",
        "400.00",
    ]
    assert (first["total"], first["total_count_unfiltered"], first["total_amount"]) == (
        8,
        8,
        "3600.00",
    )
    assert (first["page"], first["page_size"]) == (1, 5)
    second = a.get(path, params={"page": 2}).json()
    assert [i["amount"] for i in second["items"]] == ["300.00", "200.00", "100.00"]

    filtered = a.get(
        path, params={"from": "2026-06-02", "to": "2026-06-07", "min": "300", "max": "600"}
    ).json()
    # The total covers every filtered row, not only this page.
    assert (filtered["total"], filtered["total_count_unfiltered"], filtered["total_amount"]) == (
        4,
        8,
        "1800.00",
    )


# --- tenant isolation ----------------------------------------------------------------


def test_calendar_shows_what_was_paid_each_day(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    now.day = date(2026, 6, 13)
    work(a, ravi["id"])
    pay(a, ravi["id"], "300")
    pay(a, ravi["id"], "200")
    now.day = date(2026, 6, 14)  # paid on a day with no attendance row
    pay(a, ravi["id"], "100")

    june = a.get(f"{EMPLOYEES}/{ravi['id']}/calendar", params={"month": "2026-06"}).json()
    assert [(d["date"], d["status"], d["earned"], d["paid"]) for d in june["days"][-2:]] == [
        ("2026-06-13", "present", "800.00", "500.00"),
        # Today, still open: not absent yet.
        ("2026-06-14", None, "0.00", "100.00"),
    ]
    assert (june["summary"]["earned"], june["summary"]["paid"]) == ("800.00", "600.00")
    assert june["summary"]["absent"] == 12  # 1-12 June were never marked


def test_other_employers_payments_are_404_everywhere(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, employment_ids=[ravi["id"]])
    paid = pay(a, ravi["id"], "100")
    batch = a.post(
        BATCHES,
        json={"group_id": masons["id"], "items": [{"employment_id": ravi["id"], "amount": "50"}]},
    ).json()
    sumit = employee(b, "Sumit", "9000012345")
    helpers = group(b, "Helpers", employment_ids=[sumit["id"]])

    assert b.post(PAYMENTS, json={"employment_id": ravi["id"], "amount": "1"}).status_code == 404
    assert b.get(f"{PAYMENTS}/{paid['payment']['id']}").status_code == 404
    assert b.get(f"{BATCHES}/{batch['batch']['id']}").status_code == 404
    assert b.get(f"{EMPLOYEES}/{ravi['id']}/payments").status_code == 404
    assert b.get(f"{GROUPS}/{masons['id']}/payouts").status_code == 404
    other_group = {
        "group_id": masons["id"],
        "items": [{"employment_id": sumit["id"], "amount": "1"}],
    }
    assert b.post(BATCHES, json=other_group).status_code == 404
    # My group, their person: still 404.
    mixed = {"group_id": helpers["id"], "items": [{"employment_id": ravi["id"], "amount": "1"}]}
    assert b.post(BATCHES, json=mixed).status_code == 404

    assert b.get(f"{PAYMENTS}/feed").json()["count"] == 0
    summary = b.get(f"{PAYMENTS}/summary", params={"range": "all"}).json()
    assert (summary["paid_in_range"], summary["batch_count"]) == ("0.00", 0)
    assert balance(a, ravi["id"]) == "-150.00"


def test_payments_need_a_signed_in_employer(client: TestClient) -> None:
    assert client.get(f"{PAYMENTS}/feed").status_code == 401
    assert client.post(PAYMENTS, json={}).status_code == 401
    assert client.post(BATCHES, json={}).status_code == 401
