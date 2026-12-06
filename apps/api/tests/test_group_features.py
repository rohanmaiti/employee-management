"""enable_group_features: an admin can turn groups off per employer; then every group route
and group action is 404, and the rest of the app works without groups."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from typer.testing import CliRunner

from app import cli
from app.models import Employer, EmployerAllowlist, GroupEvent

EMPLOYEES = "/api/v1/employees"
GROUPS = "/api/v1/groups"
BATCHES = "/api/v1/payment-batches"
TERMS = {"rate": "100", "work_hours": "8"}

SignIn = Callable[[str], TestClient]
runner = CliRunner()


@pytest.fixture(autouse=True)
def cli_uses_test_db(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cli, "SessionLocal", lambda: db)


@pytest.fixture
def a(employer_client: SignIn) -> TestClient:
    return employer_client("a@example.com")


@pytest.fixture
def b(employer_client: SignIn) -> TestClient:
    return employer_client("b@example.com")


def run(*args: str):
    return runner.invoke(cli.app, list(args))


def employee(client: TestClient, name: str, phone: str, **fields: object) -> dict:
    response = client.post(EMPLOYEES, json={"name": name, "phone": phone, **TERMS, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def group(client: TestClient, name: str = "Masons", **fields: object) -> dict:
    body = {"name": name, "color": "#0ea5e9", "rate": "120", "work_hours": "8", **fields}
    response = client.post(GROUPS, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def groups_off(db: Session, email: str = "a@example.com") -> None:
    employer = db.scalars(select(Employer).filter_by(email=email)).one()
    employer.enable_group_features = False
    db.commit()


# --- /auth/me -------------------------------------------------------------------------


def test_me_reports_the_flag(a: TestClient, db: Session) -> None:
    assert a.get("/api/v1/auth/me").json()["enable_group_features"] is True
    groups_off(db)
    assert a.get("/api/v1/auth/me").json()["enable_group_features"] is False


# --- routes ---------------------------------------------------------------------------


def test_every_group_route_is_404_when_off(a: TestClient, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a)
    groups_off(db)

    gid = masons["id"]
    calls = [
        a.get(GROUPS),
        a.post(GROUPS, json={"name": "New", "color": "#0ea5e9", "rate": "1", "work_hours": "8"}),
        a.get(f"{GROUPS}/{gid}"),
        a.patch(f"{GROUPS}/{gid}", json={"name": "Renamed"}),
        a.get(f"{GROUPS}/{gid}/events"),
        a.post(f"{GROUPS}/{gid}/members", json={"employment_ids": [ravi["id"]]}),
        a.delete(f"{GROUPS}/{gid}/members/{ravi['id']}"),
        a.get(f"{GROUPS}/{gid}/payouts"),
    ]
    assert [r.status_code for r in calls] == [404] * len(calls)


def test_group_actions_elsewhere_are_404_when_off(a: TestClient, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a)
    groups_off(db)

    new = {"name": "Anita", "phone": "9123456789", "group_id": masons["id"]}
    assert a.post(EMPLOYEES, json=new).status_code == 404
    assert a.patch(f"{EMPLOYEES}/{ravi['id']}", json={"group_id": masons["id"]}).status_code == 404
    assert a.get(EMPLOYEES, params={"group_id": masons["id"]}).status_code == 404
    assert a.get("/api/v1/attendance", params={"group_id": masons["id"]}).status_code == 404
    body = {
        "group_id": masons["id"],
        "items": [{"employment_id": ravi["id"], "amount": "100"}],
    }
    assert a.post(BATCHES, json=body).status_code == 404


def test_the_rest_works_without_groups(a: TestClient, db: Session) -> None:
    group(a)
    groups_off(db)

    ravi = employee(a, "Ravi", "9876543210")
    assert a.get(EMPLOYEES, params={"group_id": "none"}).status_code == 200
    assert a.post("/api/v1/payments", json={"employment_id": ravi["id"], "amount": "50"}).is_success
    assert a.get("/api/v1/search", params={"q": "mason"}).json()["groups"] == []
    assert a.get("/api/v1/dashboard").json()["group_count"] == 0


def test_past_group_payouts_stay_readable(a: TestClient, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, employment_ids=[ravi["id"]])
    body = {"group_id": masons["id"], "items": [{"employment_id": ravi["id"], "amount": "100"}]}
    batch = a.post(BATCHES, json=body).json()["batch"]
    a.delete(f"{GROUPS}/{masons['id']}/members/{ravi['id']}")
    groups_off(db)

    assert a.get(f"{BATCHES}/{batch['id']}").status_code == 200
    feed = a.get("/api/v1/payments/feed").json()
    assert any(row["kind"] == "group" for row in feed["items"])


def test_flag_is_per_employer(a: TestClient, b: TestClient, db: Session) -> None:
    group(b, "B's group")
    groups_off(db, "a@example.com")
    assert a.get(GROUPS).status_code == 404
    assert b.get(GROUPS).status_code == 200


def test_other_employers_group_is_still_404_when_on(a: TestClient, b: TestClient) -> None:
    theirs = group(b)
    assert a.get(f"{GROUPS}/{theirs['id']}").status_code == 404


# --- CLI ------------------------------------------------------------------------------


def test_cli_turns_groups_off_and_on(a: TestClient, db: Session) -> None:
    result = run("employer", "groups", "A@example.com", "off")
    assert result.exit_code == 0, result.output
    assert a.get(GROUPS).status_code == 404

    listing = run("employer", "list").output
    assert "a@example.com" in listing and "groups:off" in listing

    result = run("employer", "groups", "a@example.com", "on")
    assert result.exit_code == 0, result.output
    assert a.get(GROUPS).status_code == 200


def test_cli_refuses_while_people_are_in_a_group(a: TestClient, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    group(a, employment_ids=[ravi["id"]])

    result = run("employer", "groups", "a@example.com", "off")
    assert result.exit_code == 1
    assert "--ungroup-members" in result.output
    assert a.get(GROUPS).status_code == 200


def test_cli_ungroup_members_keeps_their_terms(a: TestClient, db: Session) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, ot_rate="150", employment_ids=[ravi["id"]])

    result = run("employer", "groups", "a@example.com", "off", "--ungroup-members")
    assert result.exit_code == 0, result.output

    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert profile["group_id"] is None
    assert profile["effective_terms"]["source"] == "own"
    assert profile["effective_terms"]["rate"] == "120.00"
    assert profile["effective_terms"]["ot_rate"] == "150.00"
    removed = db.scalars(
        select(GroupEvent).filter_by(group_id=masons["id"], kind="members", action="removed")
    ).one()
    assert removed.names == ["Ravi"]


def test_cli_before_first_login_creates_the_account(db: Session) -> None:
    run("employer", "add", "new@example.com")
    result = run("employer", "groups", "new@example.com", "off")
    assert result.exit_code == 0, result.output
    employer = db.scalars(select(Employer).filter_by(email="new@example.com")).one()
    assert employer.enable_group_features is False
    assert employer.name == ""


def test_first_login_fills_the_name_of_a_cli_created_account(
    employer_client: SignIn, db: Session
) -> None:
    db.add(Employer(email="c@example.com", name="", enable_group_features=False))
    db.commit()
    c = employer_client("c@example.com")
    me = c.get("/api/v1/auth/me").json()
    assert me["name"] == "c@example.com"  # the fake Google login uses the email as the name
    assert me["enable_group_features"] is False


def test_cli_refuses_an_unknown_email(db: Session) -> None:
    result = run("employer", "groups", "nobody@example.com", "off")
    assert result.exit_code == 1
    assert db.get(EmployerAllowlist, "nobody@example.com") is None
