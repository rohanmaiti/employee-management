"""Groups: create, list, detail, edit terms, members, settings history, search — and isolation."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

EMPLOYEES = "/api/v1/employees"
GROUPS = "/api/v1/groups"
TERMS = {"rate": "100", "work_hours": "8"}

SignIn = Callable[[str], TestClient]


@pytest.fixture
def a(employer_client: SignIn) -> TestClient:
    return employer_client("a@example.com")


@pytest.fixture
def b(employer_client: SignIn) -> TestClient:
    return employer_client("b@example.com")


def employee(client: TestClient, name: str, phone: str, **fields: object) -> dict:
    response = client.post(EMPLOYEES, json={"name": name, "phone": phone, **TERMS, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def group(client: TestClient, name: str = "Masons", **fields: object) -> dict:
    body = {"name": name, "color": "#0ea5e9", "rate": "120", "work_hours": "8", **fields}
    response = client.post(GROUPS, json=body)
    assert response.status_code == 201, response.text
    return response.json()


# --- create / list / detail ----------------------------------------------------------


def test_create_group_with_members(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    anita = employee(a, "Anita", "9123456789")
    created = group(a, ot_rate="150", employment_ids=[ravi["id"], anita["id"]])
    assert created["member_count"] == 2
    assert created["ot_rate"] == "150.00"

    # Members lose their own terms and are paid the group's.
    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert profile["rate"] is None
    assert profile["effective_terms"]["rate"] == "120.00"
    assert profile["effective_terms"]["ot_rate"] == "150.00"
    assert profile["effective_terms"]["source"] == "group"

    history = a.get(f"{GROUPS}/{created['id']}/events").json()
    assert {e["kind"] for e in history} == {"created", "members"}
    created_event = next(e for e in history if e["kind"] == "created")
    assert created_event["changes"] == [
        {"field": "rate", "from": None, "to": "120"},
        {"field": "ot_rate", "from": None, "to": "150"},
        {"field": "work_hours", "from": None, "to": "8"},
    ]
    members_event = next(e for e in history if e["kind"] == "members")
    assert members_event["action"] == "added"
    assert sorted(members_event["names"]) == ["Anita", "Ravi"]


def test_list_groups(a: TestClient) -> None:
    people = [employee(a, f"P{i}", f"98765432{i}0") for i in range(5)]
    group(a, employment_ids=[p["id"] for p in people])
    group(a, "Helpers", color="#8b5cf6")

    items = a.get(GROUPS).json()
    assert [g["name"] for g in items] == ["Masons", "Helpers"]
    assert items[0]["member_count"] == 5
    assert [m["name"] for m in items[0]["member_preview"]] == ["P0", "P1", "P2", "P3"]
    assert items[0]["due_total"] == "0.00"
    assert items[1]["member_count"] == 0


def test_inactive_members_are_not_counted(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    g = group(a, employment_ids=[ravi["id"]])
    a.post(f"{EMPLOYEES}/{ravi['id']}/deactivate")
    detail = a.get(f"{GROUPS}/{g['id']}").json()
    assert detail["member_count"] == 0
    assert detail["members"] == []


def test_group_detail(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    g = group(a, employment_ids=[ravi["id"]])
    detail = a.get(f"{GROUPS}/{g['id']}").json()
    assert detail["kpis"] == {
        "member_count": 1,
        "paid_all_time": "0.00",
        "paid_this_month": "0.00",
        "pending_total": "0.00",
        "overpaid_total": "0.00",
    }
    assert detail["members"] == [{"employment_id": ravi["id"], "name": "Ravi", "balance": "0.00"}]


@pytest.mark.parametrize(
    "fields",
    [
        {"name": ""},
        {"color": "#123456"},
        {"rate": "0"},
        {"work_hours": "0"},
        {"work_hours": "24.5"},
        {"ot_rate": "0"},
    ],
)
def test_create_is_validated(a: TestClient, fields: dict) -> None:
    body = {"name": "Masons", "color": "#0ea5e9", "rate": "120", "work_hours": "8", **fields}
    assert a.post(GROUPS, json=body).status_code == 422


def test_group_names_are_unique_per_employer(a: TestClient, b: TestClient) -> None:
    group(a)
    assert a.post(GROUPS, json={"name": "masons", "color": "#0ea5e9", **TERMS}).status_code == 409
    group(b)  # another employer may use the same name


# --- members -------------------------------------------------------------------------


def test_someone_already_in_a_group_cannot_be_added_again(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    masons = group(a, employment_ids=[ravi["id"]])
    helpers = group(a, "Helpers")

    response = a.post(f"{GROUPS}/{helpers['id']}/members", json={"employment_ids": [ravi["id"]]})
    assert response.status_code == 409
    response = a.post(f"{GROUPS}/{masons['id']}/members", json={"employment_ids": [ravi["id"]]})
    assert response.status_code == 409
    body = {"name": "Night", "color": "#0ea5e9", **TERMS, "employment_ids": [ravi["id"]]}
    assert a.post(GROUPS, json=body).status_code == 409


def test_add_members(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210", rate="90", ot_rate="95")
    g = group(a)
    response = a.post(f"{GROUPS}/{g['id']}/members", json={"employment_ids": [ravi["id"]]})
    assert response.status_code == 200
    assert response.json()["member_count"] == 1
    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert (profile["rate"], profile["ot_rate"], profile["work_hours"]) == (None, None, None)
    assert profile["effective_terms"]["rate"] == "120.00"


def test_inactive_employees_cannot_join(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    a.post(f"{EMPLOYEES}/{ravi['id']}/deactivate")
    g = group(a)
    response = a.post(f"{GROUPS}/{g['id']}/members", json={"employment_ids": [ravi["id"]]})
    assert response.status_code == 409


def test_remove_member_keeps_group_terms_as_their_own(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    g = group(a, ot_rate="150", work_hours="7", employment_ids=[ravi["id"]])

    response = a.delete(f"{GROUPS}/{g['id']}/members/{ravi['id']}")
    assert response.status_code == 204
    profile = a.get(f"{EMPLOYEES}/{ravi['id']}").json()
    assert profile["group_id"] is None
    assert (profile["rate"], profile["ot_rate"], profile["work_hours"]) == (
        "120.00",
        "150.00",
        "7.00",
    )
    assert profile["effective_terms"]["source"] == "own"

    # Not a member any more.
    assert a.delete(f"{GROUPS}/{g['id']}/members/{ravi['id']}").status_code == 404
    latest = a.get(f"{GROUPS}/{g['id']}/events").json()[0]
    assert (latest["kind"], latest["action"], latest["names"]) == ("members", "removed", ["Ravi"])


# --- edit ----------------------------------------------------------------------------


def test_changing_group_terms_changes_members_terms_and_is_recorded(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    g = group(a, employment_ids=[ravi["id"]])

    response = a.patch(f"{GROUPS}/{g['id']}", json={"rate": "130", "ot_rate": "160"})
    assert response.status_code == 200
    assert a.get(f"{EMPLOYEES}/{ravi['id']}").json()["effective_terms"]["rate"] == "130.00"

    latest = a.get(f"{GROUPS}/{g['id']}/events").json()[0]
    assert latest["kind"] == "update"
    assert latest["changes"] == [
        {"field": "rate", "from": "120", "to": "130"},
        {"field": "ot_rate", "from": None, "to": "160"},
    ]

    # Back to "same as rate".
    a.patch(f"{GROUPS}/{g['id']}", json={"ot_rate": None})
    assert a.get(f"{EMPLOYEES}/{ravi['id']}").json()["effective_terms"]["ot_rate"] == "130.00"


def test_saving_unchanged_terms_records_nothing(a: TestClient) -> None:
    g = group(a)
    a.patch(f"{GROUPS}/{g['id']}", json={"rate": "120.00", "work_hours": "8"})
    assert [e["kind"] for e in a.get(f"{GROUPS}/{g['id']}/events").json()] == ["created"]


def test_group_edit_is_validated(a: TestClient) -> None:
    g = group(a)
    group(a, "Helpers")
    assert a.patch(f"{GROUPS}/{g['id']}", json={"rate": None}).status_code == 422
    assert a.patch(f"{GROUPS}/{g['id']}", json={"rate": "-5"}).status_code == 422
    assert a.patch(f"{GROUPS}/{g['id']}", json={"name": "Helpers"}).status_code == 409


# --- tenant isolation ----------------------------------------------------------------


def test_other_employers_group_is_404_everywhere(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    g = group(a, employment_ids=[ravi["id"]])
    sumit = employee(b, "Sumit", "9000012345")
    path = f"{GROUPS}/{g['id']}"

    assert b.get(path).status_code == 404
    assert b.patch(path, json={"rate": "1"}).status_code == 404
    assert b.get(f"{path}/events").status_code == 404
    assert b.post(f"{path}/members", json={"employment_ids": [sumit["id"]]}).status_code == 404
    assert b.delete(f"{path}/members/{ravi['id']}").status_code == 404
    assert b.get(GROUPS).json() == []

    # Nor can I put someone else's employee in my group.
    response = a.post(f"{path}/members", json={"employment_ids": [sumit["id"]]})
    assert response.status_code == 404
    body = {"name": "Night", "color": "#0ea5e9", **TERMS, "employment_ids": [sumit["id"]]}
    assert a.post(GROUPS, json=body).status_code == 404
    assert a.delete(f"{path}/members/{sumit['id']}").status_code == 404

    # Untouched.
    assert a.get(path).json()["member_count"] == 1


def test_groups_need_a_signed_in_employer(client: TestClient) -> None:
    assert client.get(GROUPS).status_code == 401
    assert client.post(GROUPS, json={}).status_code == 401


# --- search --------------------------------------------------------------------------


def test_search_employees_and_groups(a: TestClient, b: TestClient) -> None:
    ravi = employee(a, "Ravi Mason", "9876543210")
    employee(a, "Anita", "9123456789")
    g = group(a, employment_ids=[ravi["id"]])
    employee(b, "Masonry B", "9000012345")

    result = a.get("/api/v1/search", params={"q": "mason"}).json()
    assert [e["name"] for e in result["employees"]] == ["Ravi Mason"]
    assert result["employees"][0]["group_name"] == "Masons"
    assert result["employees"][0]["balance"] == "0.00"
    assert result["groups"] == [
        {"id": g["id"], "name": "Masons", "color": "#0ea5e9", "member_count": 1, "rate": "120.00"}
    ]

    by_phone = a.get("/api/v1/search", params={"q": "234 56"}).json()
    assert [e["name"] for e in by_phone["employees"]] == ["Anita"]
    assert a.get("/api/v1/search", params={"q": "12"}).json()["employees"] == []
    assert a.get("/api/v1/search", params={"q": "%"}).json() == {"employees": [], "groups": []}
