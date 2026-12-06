"""GET /dashboard: totals, today's attendance, months, recent payments and top dues."""

from collections.abc import Callable
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Payment

EMPLOYEES = "/api/v1/employees"
GROUPS = "/api/v1/groups"
TODAY = "/api/v1/attendance/today"
PAYMENTS = "/api/v1/payments"
BATCHES = "/api/v1/payment-batches"
DASHBOARD = "/api/v1/dashboard"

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


def work(client: TestClient, *ids: int, hours: str = "8") -> None:
    present = [{"employment_id": i, "regular_hours": hours, "overtime_hours": "0"} for i in ids]
    assert client.put(TODAY, json={"present": present}).status_code == 200


def pay(client: TestClient, employment_id: int, amount: str) -> dict:
    response = client.post(PAYMENTS, json={"employment_id": employment_id, "amount": amount})
    assert response.status_code == 201, response.text
    return response.json()


def test_empty_employer_gets_zeros(a: TestClient) -> None:
    body = a.get(DASHBOARD).json()
    assert body["paid_all_time"] == "0.00"
    assert body["due_total"] == "0.00"
    assert (body["due_count"], body["active_count"], body["inactive_count"]) == (0, 0, 0)
    assert body["today"] == {"present": 0, "active": 0}
    assert [m["month"] for m in body["months"]] == [
        "2026-01",
        "2026-02",
        "2026-03",
        "2026-04",
        "2026-05",
        "2026-06",
    ]
    assert body["recent_payments"] == [] and body["highest_dues"] == []


def test_figures_match_attendance_and_payments(a: TestClient, now: Clock, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    anita = employee(a, "Anita", "9876543211")
    sumit = employee(a, "Sumit", "9876543212")
    masons = a.post(
        GROUPS,
        json={
            "name": "Masons",
            "color": "#0ea5e9",
            "rate": "100",
            "work_hours": "8",
            "employment_ids": [anita["id"], sumit["id"]],
        },
    ).json()

    now.day = date(2026, 5, 20)
    work(a, ravi["id"], anita["id"])  # 800 each in May
    pay(a, ravi["id"], "300")
    now.day = date(2026, 6, 15)
    work(a, ravi["id"], sumit["id"])  # 800 each in June
    pay(a, ravi["id"], "500")
    batch = a.post(
        BATCHES,
        json={"group_id": masons["id"], "items": [{"employment_id": sumit["id"], "amount": "800"}]},
    )
    assert batch.status_code == 201
    voided = pay(a, anita["id"], "100")
    db.execute(
        update(Payment)
        .where(Payment.id == voided["payment"]["id"])
        .values(voided_at=datetime.now(UTC))
    )
    db.commit()
    # Inactive people count in neither the active total nor the due.
    gone = employee(a, "Gone", "9876543213")
    a.post(f"{EMPLOYEES}/{gone['id']}/deactivate")

    body = a.get(DASHBOARD).json()
    assert body["paid_all_time"] == "1600.00"
    assert body["paid_this_month"] == "1300.00"
    # Ravi 1600 − 800 = 800, Anita 800, Sumit 0.
    assert (body["due_total"], body["due_count"]) == ("1600.00", 2)
    assert (body["active_count"], body["inactive_count"], body["group_count"]) == (3, 1, 1)
    assert body["today"] == {"present": 2, "active": 3}
    assert body["months"][-2:] == [
        {"month": "2026-05", "earned": "1600.00", "paid": "300.00"},
        {"month": "2026-06", "earned": "1600.00", "paid": "1300.00"},
    ]
    recent = [
        (p["employment"]["name"], p["amount"], p["group_name"]) for p in body["recent_payments"]
    ]
    assert recent == [
        ("Sumit", "800.00", "Masons"),
        ("Ravi", "500.00", None),
        ("Ravi", "300.00", None),
    ]
    dues = [(d["name"], d["balance"], d["group_name"]) for d in body["highest_dues"]]
    assert dues == [("Anita", "800.00", "Masons"), ("Ravi", "800.00", None)]


def test_other_employers_data_never_appears(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    work(a, ravi["id"])
    pay(a, ravi["id"], "100")
    body = b.get(DASHBOARD).json()
    assert body["paid_all_time"] == "0.00"
    assert body["active_count"] == 0
    assert body["recent_payments"] == [] and body["highest_dues"] == []


def test_needs_sign_in(client: TestClient) -> None:
    assert client.get(DASHBOARD).status_code == 401
