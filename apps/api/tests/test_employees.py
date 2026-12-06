"""Employees: lookup, create, link, list, profile, edit, deactivate — and tenant isolation."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.phones import InvalidPhoneError, mask_phone, normalize_phone
from app.models import Employee, Employment

URL = "/api/v1/employees"
PHONE = "+919876543210"
AADHAAR = "123456781234"
TERMS = {"rate": "100", "work_hours": "8"}

SignIn = Callable[[str], TestClient]


@pytest.fixture
def a(employer_client: SignIn) -> TestClient:
    return employer_client("a@example.com")


@pytest.fixture
def b(employer_client: SignIn) -> TestClient:
    return employer_client("b@example.com")


def create(client: TestClient, **fields: object) -> dict:
    body = {"name": "Ravi Kumar", "phone": "98765 43210", **TERMS, **fields}
    response = client.post(URL, json=body)
    assert response.status_code == 201, response.text
    return response.json()


# --- phone normalisation -------------------------------------------------------------


@pytest.mark.parametrize(
    "raw",
    [
        "9876543210",
        "98765 43210",
        "098765-43210",
        "919876543210",
        "+91 98765 43210",
        "+919876543210",
    ],
)
def test_indian_numbers_normalise_to_e164(raw: str) -> None:
    assert normalize_phone(raw) == PHONE


def test_numbers_with_another_country_code_are_kept() -> None:
    assert normalize_phone("+44 20 7946 0958") == "+442079460958"


@pytest.mark.parametrize("raw", ["", "12345", "5876543210", "98765abc10", "+0123456789", "++91"])
def test_invalid_numbers_are_rejected(raw: str) -> None:
    with pytest.raises(InvalidPhoneError) as error:
        normalize_phone(raw)
    assert raw not in str(error.value) or raw == ""


def test_mask_phone() -> None:
    assert mask_phone(PHONE) == "+91******3210"


# --- create --------------------------------------------------------------------------


def test_create_employee(a: TestClient, db: Session) -> None:
    body = create(a, email="Ravi@Example.com", aadhaar_number="1234 5678 1234")
    assert body["name"] == "Ravi Kumar"
    assert body["phone"] == PHONE
    assert body["email"] == "ravi@example.com"
    assert body["aadhaar_masked"] == "XXXX XXXX 1234"
    assert "aadhaar_number" not in body
    assert body["language"] == "bn"
    assert body["status"] == "active"
    assert body["can_edit_identity"] is True
    assert body["group_id"] is None

    employment = db.get(Employment, body["id"])
    assert employment is not None and employment.employee.phone == PHONE


def test_create_requires_a_valid_phone(a: TestClient) -> None:
    response = a.post(URL, json={"name": "Ravi", "phone": "12345", **TERMS})
    assert response.status_code == 422


@pytest.mark.parametrize("aadhaar", ["1234", "12345678901", "1234567890123", "1234 5678 abcd"])
def test_aadhaar_must_be_twelve_digits(a: TestClient, aadhaar: str) -> None:
    response = a.post(
        URL, json={"name": "Ravi", "phone": PHONE, **TERMS, "aadhaar_number": aadhaar}
    )
    assert response.status_code == 422


def test_aadhaar_is_encrypted_at_rest_and_shown_only_on_the_profile(
    a: TestClient, db: Session
) -> None:
    created = create(a, aadhaar_number=AADHAAR)
    employee = db.get(Employee, created["employee_id"])
    assert employee is not None
    assert employee.aadhaar_last4 == "1234"
    assert AADHAAR.encode() not in (employee.aadhaar_encrypted or b"")

    profile = a.get(f"{URL}/{created['id']}").json()
    assert profile["aadhaar_number"] == AADHAAR
    assert profile["aadhaar_masked"] == "XXXX XXXX 1234"
    item = a.get(URL).json()["items"][0]
    assert item["aadhaar_masked"] == "XXXX XXXX 1234"
    assert "aadhaar_number" not in item


def test_create_with_own_terms(a: TestClient) -> None:
    body = create(a, rate="120", ot_rate="150", work_hours="7.5", joined_at="2026-01-10")
    assert body["joined_at"] == "2026-01-10"
    assert body["effective_terms"] == {
        "rate": "120.00",
        "ot_rate": "150.00",
        "work_hours": "7.50",
        "source": "own",
        "group": None,
    }
    assert body["balance"] == "0.00"
    assert body["today_status"] == "absent"


def test_empty_ot_rate_means_same_as_rate(a: TestClient) -> None:
    body = create(a, rate="95")
    assert body["ot_rate"] is None
    assert body["effective_terms"]["ot_rate"] == "95.00"


@pytest.mark.parametrize(
    "terms",
    [
        {},
        {"rate": "100"},
        {"work_hours": "8"},
        {"rate": "0", "work_hours": "8"},
        {"rate": "100", "work_hours": "25"},
        {"rate": "100", "work_hours": "8", "ot_rate": "-1"},
    ],
)
def test_own_terms_are_validated(a: TestClient, terms: dict) -> None:
    response = a.post(URL, json={"name": "Ravi", "phone": PHONE, **terms})
    assert response.status_code == 422


def test_joining_date_cannot_be_in_the_future(a: TestClient) -> None:
    response = a.post(
        URL, json={"name": "Ravi", "phone": PHONE, **TERMS, "joined_at": "2999-01-01"}
    )
    assert response.status_code == 422


def test_duplicate_phone_is_409_with_the_existing_employee(a: TestClient) -> None:
    first = create(a)
    response = a.post(URL, json={"name": "Someone Else", "phone": "+91 98765 43210", **TERMS})
    assert response.status_code == 409
    body = response.json()
    assert body["field"] == "phone"
    assert body["match"] == {
        "employee_id": first["employee_id"],
        "name": "Ravi Kumar",
        "masked_phone": "+91******3210",
        "masked_email": None,
        "aadhaar_masked": None,
        "employment_id": first["id"],
    }


def test_duplicate_email_is_409(a: TestClient) -> None:
    create(a, email="ravi@example.com")
    response = a.post(
        URL,
        json={"name": "Other", "phone": "9123456789", "email": "RAVI@example.com", **TERMS},
    )
    assert response.status_code == 409
    assert response.json()["field"] == "email"


# --- lookup --------------------------------------------------------------------------


def test_lookup_finds_by_phone_or_email_with_minimal_details(a: TestClient, b: TestClient) -> None:
    created = create(a, email="ravi@example.com", aadhaar_number=AADHAAR)

    for params in ({"phone": "09876543210"}, {"email": "Ravi@example.com"}):
        response = b.get(f"{URL}/lookup", params=params)
        assert response.status_code == 200
        assert response.json() == {
            "match": {
                "employee_id": created["employee_id"],
                "name": "Ravi Kumar",
                "masked_phone": "+91******3210",
                "masked_email": "ra**@example.com",
                "aadhaar_masked": "XXXX XXXX 1234",
                "employment_id": None,
            }
        }


def test_lookup_tells_me_when_they_are_already_mine(a: TestClient) -> None:
    created = create(a)
    match = a.get(f"{URL}/lookup", params={"phone": PHONE}).json()["match"]
    assert match["employment_id"] == created["id"]


def test_lookup_without_a_match(a: TestClient) -> None:
    response = a.get(f"{URL}/lookup", params={"phone": "9000000000"})
    assert response.json() == {"match": None}


def test_lookup_needs_phone_or_email(a: TestClient) -> None:
    assert a.get(f"{URL}/lookup").status_code == 422
    assert a.get(f"{URL}/lookup", params={"phone": "abc"}).status_code == 422


def test_routes_need_a_signed_in_employer(client: TestClient) -> None:
    assert client.get(URL).status_code == 401
    assert client.get(f"{URL}/lookup", params={"phone": PHONE}).status_code == 401
    assert client.post(URL, json={"name": "X", "phone": PHONE, **TERMS}).status_code == 401
    assert client.get("/api/v1/search", params={"q": "x"}).status_code == 401


# --- link ----------------------------------------------------------------------------


def test_link_existing_employee(a: TestClient, b: TestClient) -> None:
    created = create(a, email="ravi@example.com")

    response = b.post(
        URL, json={"employee_id": created["employee_id"], "phone": "9876543210", **TERMS}
    )
    assert response.status_code == 201
    linked = response.json()
    assert linked["employee_id"] == created["employee_id"]
    assert linked["id"] != created["id"]
    assert linked["name"] == "Ravi Kumar"
    assert linked["can_edit_identity"] is False

    by_email = b.post(
        URL, json={"employee_id": created["employee_id"], "email": "ravi@example.com", **TERMS}
    )
    assert by_email.status_code == 200
    assert by_email.json()["id"] == linked["id"]


def test_link_needs_the_matching_phone_or_email(a: TestClient, b: TestClient) -> None:
    created = create(a)
    employee_id = created["employee_id"]
    assert b.post(URL, json={"employee_id": employee_id, **TERMS}).status_code == 422
    assert (
        b.post(URL, json={"employee_id": employee_id, "phone": "9123456789", **TERMS}).status_code
        == 404
    )
    assert (
        b.post(URL, json={"employee_id": 999_999_999, "phone": PHONE, **TERMS}).status_code == 404
    )


def test_linking_again_returns_and_reactivates_the_employment(a: TestClient) -> None:
    created = create(a)
    a.post(f"{URL}/{created['id']}/deactivate")

    response = a.post(URL, json={"employee_id": created["employee_id"], "phone": PHONE, **TERMS})
    assert response.status_code == 200
    assert response.json()["id"] == created["id"]
    assert response.json()["status"] == "active"


# --- tenant isolation ----------------------------------------------------------------


def test_each_employer_sees_only_their_own_employment(
    a: TestClient, b: TestClient, db: Session
) -> None:
    mine = create(a)
    theirs = b.post(URL, json={"employee_id": mine["employee_id"], "phone": PHONE, **TERMS}).json()
    only_b = create(b, name="Only B's", phone="9123456789")

    a_list = a.get(URL).json()
    b_list = b.get(URL).json()
    assert [e["id"] for e in a_list["items"]] == [mine["id"]]
    assert a_list["total"] == 1
    assert {e["id"] for e in b_list["items"]} == {theirs["id"], only_b["id"]}
    assert b_list["total"] == 2

    # One global employee, two employments.
    assert len(db.scalars(select(Employee).filter_by(phone=PHONE)).all()) == 1
    assert len(db.scalars(select(Employment).filter_by(employee_id=mine["employee_id"])).all()) == 2


def test_other_employers_employment_is_404_everywhere(a: TestClient, b: TestClient) -> None:
    created = create(a)
    path = f"{URL}/{created['id']}"

    assert b.get(path).status_code == 404
    assert b.patch(path, json={"joined_at": "2026-01-01"}).status_code == 404
    assert b.post(f"{path}/deactivate").status_code == 404
    assert b.post(f"{path}/reactivate").status_code == 404

    # Untouched.
    assert a.get(path).json()["status"] == "active"


def test_unknown_employment_is_404(a: TestClient) -> None:
    assert a.get(f"{URL}/999999999").status_code == 404


# --- list ----------------------------------------------------------------------------


def test_list_search_status_and_pagination(a: TestClient) -> None:
    ravi = create(a, name="Ravi Kumar", phone="9876543210", email="ravi@example.com")
    create(a, name="Anita Das", phone="9123456789")
    sumit = create(a, name="Sumit Roy", phone="9000012345")
    a.post(f"{URL}/{sumit['id']}/deactivate")

    def names(**params: object) -> list[str]:
        return [e["name"] for e in a.get(URL, params=params).json()["items"]]

    assert names() == ["Anita Das", "Ravi Kumar", "Sumit Roy"]
    assert names(search="ravi") == ["Ravi Kumar"]
    assert names(search="RAVI@EXAMPLE") == ["Ravi Kumar"]
    assert names(search="00012") == ["Sumit Roy"]
    assert names(search="%") == []
    assert names(status="active") == ["Anita Das", "Ravi Kumar"]
    assert names(status="inactive") == ["Sumit Roy"]
    assert a.get(URL, params={"status": "fired"}).status_code == 422

    page = a.get(URL, params={"page": 2, "page_size": 2}).json()
    assert page["total"] == 3
    assert [e["name"] for e in page["items"]] == ["Sumit Roy"]
    assert ravi["id"] in [e["id"] for e in a.get(URL, params={"search": "ravi"}).json()["items"]]


def test_list_filters_by_group(a: TestClient, b: TestClient) -> None:
    ravi = create(a)
    anita = create(a, name="Anita", phone="9123456789")
    group = a.post(
        "/api/v1/groups",
        json={"name": "Masons", "color": "#0ea5e9", **TERMS, "employment_ids": [ravi["id"]]},
    ).json()
    items = a.get(URL, params={"group_id": group["id"]}).json()["items"]
    assert [e["id"] for e in items] == [ravi["id"]]
    items = a.get(URL, params={"group_id": "none"}).json()["items"]
    assert [e["id"] for e in items] == [anita["id"]]
    assert b.get(URL, params={"group_id": group["id"]}).status_code == 404


# --- edit ----------------------------------------------------------------------------


def test_creator_edits_identity_and_employment(a: TestClient) -> None:
    created = create(a, email="ravi@example.com", aadhaar_number=AADHAAR)
    response = a.patch(
        f"{URL}/{created['id']}",
        json={
            "name": "Ravi K.",
            "phone": "9123456789",
            "email": None,
            "aadhaar_number": None,
            "language": "en",
            "joined_at": "2026-01-15",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Ravi K."
    assert body["phone"] == "+919123456789"
    assert body["email"] is None
    assert body["aadhaar_masked"] is None
    assert body["aadhaar_number"] is None
    assert body["language"] == "en"
    assert body["joined_at"] == "2026-01-15"


def test_patch_only_changes_given_fields(a: TestClient) -> None:
    created = create(a, email="ravi@example.com")
    body = a.patch(f"{URL}/{created['id']}", json={"language": "en"}).json()
    assert body["email"] == "ravi@example.com"
    assert body["name"] == "Ravi Kumar"


def test_required_fields_cannot_be_cleared(a: TestClient) -> None:
    created = create(a)
    assert a.patch(f"{URL}/{created['id']}", json={"name": None}).status_code == 422
    assert a.patch(f"{URL}/{created['id']}", json={"name": "  "}).status_code == 422


def test_linking_employer_cannot_edit_shared_identity(a: TestClient, b: TestClient) -> None:
    created = create(a)
    linked = b.post(
        URL, json={"employee_id": created["employee_id"], "phone": PHONE, **TERMS}
    ).json()

    response = b.patch(f"{URL}/{linked['id']}", json={"name": "Renamed"})
    assert response.status_code == 403
    assert a.get(f"{URL}/{created['id']}").json()["name"] == "Ravi Kumar"

    response = b.patch(f"{URL}/{linked['id']}", json={"joined_at": "2026-02-01"})
    assert response.status_code == 200
    assert response.json()["joined_at"] == "2026-02-01"
    assert a.get(f"{URL}/{created['id']}").json()["joined_at"] != "2026-02-01"


def test_changing_to_a_taken_phone_is_409(a: TestClient) -> None:
    create(a)
    other = create(a, name="Anita", phone="9123456789")
    response = a.patch(f"{URL}/{other['id']}", json={"phone": PHONE})
    assert response.status_code == 409
    assert response.json()["field"] == "phone"


def test_keeping_your_own_phone_is_not_a_conflict(a: TestClient) -> None:
    created = create(a)
    assert a.patch(f"{URL}/{created['id']}", json={"phone": PHONE}).status_code == 200


# --- deactivate / reactivate ---------------------------------------------------------


def test_deactivate_keeps_the_row_and_reactivate_restores_it(a: TestClient, db: Session) -> None:
    created = create(a)

    response = a.post(f"{URL}/{created['id']}/deactivate")
    assert response.status_code == 200
    assert response.json()["status"] == "inactive"
    employment = db.get(Employment, created["id"])
    assert employment is not None
    db.refresh(employment)
    assert employment.status == "inactive"
    assert a.get(f"{URL}/{created['id']}").status_code == 200

    response = a.post(f"{URL}/{created['id']}/reactivate")
    assert response.json()["status"] == "active"


# --- terms and groups on the employee --------------------------------------------------


def test_edit_own_terms(a: TestClient) -> None:
    created = create(a)
    body = a.patch(f"{URL}/{created['id']}", json={"rate": "110", "ot_rate": "130"}).json()
    assert body["effective_terms"]["rate"] == "110.00"
    assert body["effective_terms"]["ot_rate"] == "130.00"
    assert body["effective_terms"]["work_hours"] == "8.00"


def test_create_in_a_group_uses_group_terms(a: TestClient) -> None:
    group = a.post(
        "/api/v1/groups",
        json={
            "name": "Masons",
            "color": "#0ea5e9",
            "rate": "120",
            "ot_rate": "150",
            "work_hours": "8",
        },
    ).json()
    response = a.post(URL, json={"name": "Ravi", "phone": PHONE, "group_id": group["id"]})
    assert response.status_code == 201
    terms = response.json()["effective_terms"]
    assert terms["source"] == "group"
    assert terms["rate"] == "120.00"
    assert terms["group"] == {"id": group["id"], "name": "Masons", "color": "#0ea5e9"}

    # Members are locked to the group's terms.
    bad = a.post(
        URL, json={"name": "Anita", "phone": "9123456789", "group_id": group["id"], **TERMS}
    )
    assert bad.status_code == 422


def test_create_in_another_employers_group_is_404(a: TestClient, b: TestClient) -> None:
    group = a.post("/api/v1/groups", json={"name": "Masons", "color": "#0ea5e9", **TERMS}).json()
    response = b.post(URL, json={"name": "Ravi", "phone": PHONE, "group_id": group["id"]})
    assert response.status_code == 404


def test_moving_out_of_a_group_by_edit_copies_or_takes_terms(a: TestClient) -> None:
    group = a.post(
        "/api/v1/groups",
        json={"name": "Masons", "color": "#0ea5e9", "rate": "120", "work_hours": "8"},
    ).json()
    ravi = create(a, group_id=group["id"], rate=None, work_hours=None)
    anita = create(
        a, name="Anita", phone="9123456789", group_id=group["id"], rate=None, work_hours=None
    )

    copied = a.patch(f"{URL}/{ravi['id']}", json={"group_id": None}).json()
    assert copied["effective_terms"]["source"] == "own"
    assert copied["rate"] == "120.00"
    assert copied["work_hours"] == "8.00"

    given = a.patch(f"{URL}/{anita['id']}", json={"group_id": None, "rate": "90"}).json()
    assert given["rate"] == "90.00"
    assert given["work_hours"] == "8.00"

    history = a.get(f"/api/v1/groups/{group['id']}/events").json()
    assert [(e["kind"], e["action"], e["names"]) for e in history[:2]] == [
        ("members", "removed", ["Anita"]),
        ("members", "removed", ["Ravi Kumar"]),
    ]
