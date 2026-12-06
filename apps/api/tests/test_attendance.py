"""Attendance: earnings, saving today, past days, the calendar, balances — and isolation."""

from collections.abc import Callable
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.core import clock
from app.services.terms import Terms
from app.services.wages import day_earnings

EMPLOYEES = "/api/v1/employees"
GROUPS = "/api/v1/groups"
ATTENDANCE = "/api/v1/attendance"
TODAY = "/api/v1/attendance/today"
JOINED = "2026-01-01"

SignIn = Callable[[str], TestClient]


class Clock:
    """Stands in for the Asia/Kolkata calendar so a test can move between days."""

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
    body = {"name": name, "phone": phone, "rate": "100", "work_hours": "8", "joined_at": JOINED}
    response = client.post(EMPLOYEES, json={**body, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def group(client: TestClient, **fields: object) -> dict:
    body = {"name": "Masons", "color": "#0ea5e9", "rate": "120", "work_hours": "8", **fields}
    response = client.post(GROUPS, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def present(employment_id: int, regular: str = "8", overtime: str = "0") -> dict:
    return {"employment_id": employment_id, "regular_hours": regular, "overtime_hours": overtime}


def row(day: dict, employment_id: int) -> dict:
    return next(r for r in day["rows"] if r["employment_id"] == employment_id)


# --- the calculation -----------------------------------------------------------------


def terms(rate: str, ot_rate: str) -> Terms:
    return Terms(Decimal(rate), Decimal(ot_rate), Decimal(8), "own", None)


@pytest.mark.parametrize(
    ("regular", "overtime", "rate", "ot_rate", "earned"),
    [
        ("8", "0", "120", "120", "960.00"),  # default hours, no OT
        ("6", "0", "120", "120", "720.00"),  # edited regular hours
        ("8", "2", "120", "120", "1200.00"),  # OT at the same rate
        ("8", "2", "120", "150", "1260.00"),  # OT rate different from rate
        ("7.5", "1.25", "99.99", "133.33", "916.59"),  # rounded to the paisa
    ],
)
def test_day_earnings(regular: str, overtime: str, rate: str, ot_rate: str, earned: str) -> None:
    result = day_earnings(Decimal(regular), Decimal(overtime), terms(rate, ot_rate))
    assert result == Decimal(earned)


# --- the day sheet -------------------------------------------------------------------


def test_everyone_is_absent_until_marked(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    day = a.get(ATTENDANCE).json()
    assert day["date"] == "2026-06-15"
    assert day["editable"] is True
    assert day["summary"] == {
        "total": 1,
        "present": 0,
        "absent": 1,
        "wages": "0.00",
        "ot_hours": "0.00",
    }
    assert row(day, ravi["id"])["record"] is None
    assert row(day, ravi["id"])["effective_terms"]["work_hours"] == "8.00"


def test_mark_present_freezes_rates_and_earnings(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210", ot_rate="150")
    anita = employee(a, "Anita", "9123456789")
    sumit = employee(a, "Sumit", "9000012345")

    body = {"present": [present(ravi["id"], "8", "2"), present(anita["id"], "6")]}
    response = a.put(TODAY, json=body)
    assert response.status_code == 200, response.text
    day = response.json()

    assert row(day, ravi["id"])["record"] == {
        "status": "present",
        "regular_hours": "8.00",
        "overtime_hours": "2.00",
        "rate": "100.00",
        "ot_rate": "150.00",
        "earned": "1100.00",
    }
    assert row(day, anita["id"])["record"]["earned"] == "600.00"
    # Empty OT rate falls back to the rate.
    assert row(day, anita["id"])["record"]["ot_rate"] == "100.00"
    assert row(day, sumit["id"])["record"] is None
    assert day["summary"] == {
        "total": 3,
        "present": 2,
        "absent": 1,
        "wages": "1700.00",
        "ot_hours": "2.00",
    }

    # Today's status and the balance follow.
    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert profile["today_status"] == "present"
    assert profile["earned_total"] == "1100.00"
    assert profile["balance"] == "1100.00"


def test_saving_again_is_idempotent_and_editing_recomputes(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    a.put(TODAY, json={"present": [present(ravi["id"])]})
    a.put(TODAY, json={"present": [present(ravi["id"])]})
    assert a.get(f"{EMPLOYEES}/{ravi['id']}").json()["earned_total"] == "800.00"

    a.put(TODAY, json={"present": [present(ravi["id"], "8", "3")]})
    record = row(a.get(ATTENDANCE).json(), ravi["id"])["record"]
    assert (record["overtime_hours"], record["earned"]) == ("3.00", "1100.00")


def test_unticking_makes_them_absent_with_nothing_earned(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    a.put(TODAY, json={"present": [present(ravi["id"], "8", "2")]})
    day = a.put(TODAY, json={"absent": [ravi["id"]]}).json()
    assert row(day, ravi["id"])["record"] == {
        "status": "absent",
        "regular_hours": "0.00",
        "overtime_hours": "0.00",
        "rate": "100.00",
        "ot_rate": "100.00",
        "earned": "0.00",
    }
    assert day["summary"]["present"] == 0
    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert (profile["today_status"], profile["balance"]) == ("absent", "0.00")


def test_resaving_today_uses_the_current_terms(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    a.put(TODAY, json={"present": [present(ravi["id"])]})
    a.patch(f"{EMPLOYEES}/{ravi['id']}", json={"rate": "110"})
    day = a.put(TODAY, json={"present": [present(ravi["id"])]}).json()
    assert row(day, ravi["id"])["record"]["earned"] == "880.00"


def test_later_term_changes_leave_past_days_alone(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, ot_rate="150", employment_ids=[ravi["id"]])
    a.put(TODAY, json={"present": [present(ravi["id"], "8", "2")]})  # 960 + 300

    now.day = date(2026, 6, 16)
    a.patch(f"{GROUPS}/{masons['id']}", json={"rate": "200", "ot_rate": "250"})
    a.delete(f"{GROUPS}/{masons['id']}/members/{ravi['id']}")
    a.patch(f"{EMPLOYEES}/{ravi['id']}", json={"rate": "300"})

    past = row(a.get(ATTENDANCE, params={"date": "2026-06-15"}).json(), ravi["id"])["record"]
    assert (past["rate"], past["ot_rate"], past["earned"]) == ("120.00", "150.00", "1260.00")
    assert a.get(f"{EMPLOYEES}/{ravi['id']}").json()["earned_total"] == "1260.00"


def test_past_days_are_read_only(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    a.put(TODAY, json={"present": [present(ravi["id"])]})
    now.day = date(2026, 6, 16)

    past = a.get(ATTENDANCE, params={"date": "2026-06-15"}).json()
    assert past["editable"] is False
    assert row(past, ravi["id"])["record"]["status"] == "present"

    # A page still showing yesterday cannot save into it, or into today.
    body = {"present": [present(ravi["id"])], "date": "2026-06-15"}
    assert a.put(TODAY, json=body).status_code == 409
    assert a.put(TODAY, json={**body, "date": "2026-06-17"}).status_code == 409
    assert a.put(TODAY, json={**body, "date": "2026-06-16"}).status_code == 200

    # No sheet for a day that hasn't happened.
    assert a.get(ATTENDANCE, params={"date": "2026-06-17"}).status_code == 422


def test_roster_is_active_people_who_had_joined(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    late = employee(a, "Late", "9123456789", joined_at="2026-06-10")
    gone = employee(a, "Gone", "9000012345")
    a.post(f"{EMPLOYEES}/{gone['id']}/deactivate")

    names = [r["name"] for r in a.get(ATTENDANCE, params={"date": "2026-06-05"}).json()["rows"]]
    assert names == ["Ravi"]
    names = [r["name"] for r in a.get(ATTENDANCE).json()["rows"]]
    assert names == ["Late", "Ravi"]

    assert a.put(TODAY, json={"present": [present(gone["id"])]}).status_code == 409
    assert a.put(TODAY, json={"present": [present(late["id"])]}).status_code == 200
    assert ravi  # on the roster both days


def test_search_and_group_filter_rows_not_summary(a: TestClient) -> None:
    ravi = employee(a, "Ravi Kumar", "9876543210")
    employee(a, "Anita", "9123456789")
    masons = group(a, employment_ids=[ravi["id"]])

    by_name = a.get(ATTENDANCE, params={"search": "kumar"}).json()
    assert [r["name"] for r in by_name["rows"]] == ["Ravi Kumar"]
    assert by_name["summary"]["total"] == 2
    by_phone = a.get(ATTENDANCE, params={"search": "234 56"}).json()
    assert [r["name"] for r in by_phone["rows"]] == ["Anita"]
    in_group = a.get(ATTENDANCE, params={"group_id": masons["id"]}).json()
    assert [r["name"] for r in in_group["rows"]] == ["Ravi Kumar"]
    assert row(in_group, ravi["id"])["effective_terms"]["rate"] == "120.00"
    no_group = a.get(ATTENDANCE, params={"group_id": "none"}).json()
    assert [r["name"] for r in no_group["rows"]] == ["Anita"]


@pytest.mark.parametrize(
    ("regular", "overtime"),
    [("0", "0"), ("20", "5"), ("-1", "2"), ("25", "0"), ("8.123", "0")],
)
def test_hours_are_validated(a: TestClient, regular: str, overtime: str) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    body = {"present": [present(ravi["id"], regular, overtime)]}
    assert a.put(TODAY, json=body).status_code == 422


def test_save_body_is_validated(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    assert a.put(TODAY, json={}).status_code == 422
    body = {"present": [present(ravi["id"])], "absent": [ravi["id"]]}
    assert a.put(TODAY, json=body).status_code == 422
    assert a.put(TODAY, json={"absent": [ravi["id"], ravi["id"]]}).status_code == 422


# --- the calendar --------------------------------------------------------------------


def test_calendar_lists_recorded_days_and_sums_them(a: TestClient, now: Clock) -> None:
    ravi = employee(a, "Ravi", "9876543210", ot_rate="150")
    for day, regular, overtime in [(13, "8", "2"), (14, None, None), (15, "6", "0")]:
        now.day = date(2026, 6, day)
        body = (
            {"present": [present(ravi["id"], regular, overtime)]}
            if regular
            else {"absent": [ravi["id"]]}
        )
        assert a.put(TODAY, json=body).status_code == 200
    now.day = date(2026, 7, 2)
    a.put(TODAY, json={"present": [present(ravi["id"])]})

    june = a.get(f"{EMPLOYEES}/{ravi['id']}/calendar", params={"month": "2026-06"}).json()
    assert june["month"] == "2026-06"
    days = {d["date"]: (d["status"], d["earned"]) for d in june["days"]}
    assert len(days) == 30
    assert days["2026-06-13"] == ("present", "1100.00")
    assert days["2026-06-14"] == ("absent", "0.00")
    assert days["2026-06-15"] == ("present", "600.00")
    # Days nobody marked are absent once they are over.
    assert days["2026-06-01"] == days["2026-06-30"] == ("absent", "0.00")
    assert june["summary"] == {
        "present": 2,
        "absent": 28,
        "ot_hours": "2.00",
        "earned": "1700.00",
        "paid": "0.00",
    }
    # Defaults to this month: 1 July is over and unmarked, 2 July (today) is present.
    july = a.get(f"{EMPLOYEES}/{ravi['id']}/calendar").json()
    assert july["month"] == "2026-07"
    assert [(d["date"], d["status"]) for d in july["days"]] == [
        ("2026-07-01", "absent"),
        ("2026-07-02", "present"),
    ]
    bad_month = a.get(f"{EMPLOYEES}/{ravi['id']}/calendar", params={"month": "2026-13"})
    assert bad_month.status_code == 422


def test_calendar_unmarked_days_start_at_joining_and_stop_before_today(
    a: TestClient, now: Clock
) -> None:
    late = employee(a, "Late", "9123456789", joined_at="2026-06-10")
    now.day = date(2026, 6, 12)
    june = a.get(f"{EMPLOYEES}/{late['id']}/calendar", params={"month": "2026-06"}).json()
    # 10 and 11 June are over and unmarked; today (12th) can still be marked.
    assert [(d["date"], d["status"]) for d in june["days"]] == [
        ("2026-06-10", "absent"),
        ("2026-06-11", "absent"),
    ]
    assert june["summary"]["absent"] == 2
    may = a.get(f"{EMPLOYEES}/{late['id']}/calendar", params={"month": "2026-05"}).json()
    assert may["days"] == [] and may["summary"]["absent"] == 0


# --- tenant isolation ----------------------------------------------------------------


def test_other_employers_people_are_404_everywhere(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    a.put(TODAY, json={"present": [present(ravi["id"])]})
    sumit = employee(b, "Sumit", "9000012345")
    masons = group(a)

    assert b.put(TODAY, json={"present": [present(ravi["id"])]}).status_code == 404
    assert b.put(TODAY, json={"absent": [ravi["id"]]}).status_code == 404
    # Mixed with one of mine: still 404, and nothing is written.
    body = {"present": [present(sumit["id"]), present(ravi["id"])]}
    assert b.put(TODAY, json=body).status_code == 404
    assert row(b.get(ATTENDANCE).json(), sumit["id"])["record"] is None

    assert b.get(f"{EMPLOYEES}/{ravi['id']}/calendar").status_code == 404
    assert b.get(ATTENDANCE, params={"group_id": masons["id"]}).status_code == 404
    assert [r["name"] for r in b.get(ATTENDANCE).json()["rows"]] == ["Sumit"]

    # Untouched.
    assert row(a.get(ATTENDANCE).json(), ravi["id"])["record"]["status"] == "present"


def test_attendance_needs_a_signed_in_employer(client: TestClient) -> None:
    assert client.get(ATTENDANCE).status_code == 401
    assert client.put(TODAY, json={}).status_code == 401
