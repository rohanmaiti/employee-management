"""Employer sign-in: Google callback, allowlist checks, /auth/me and logout."""

from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import get_current_employer
from app.models import Employer, EmployerAllowlist
from app.routers import auth

WEB = get_settings().web_origin
ALLOWED = "boss@example.com"


@pytest.fixture
def google(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """Claims the fake Google returns from the callback. Tests edit this dict."""
    claims: dict[str, Any] = {"email": ALLOWED, "email_verified": True, "name": "The Boss"}

    async def fake_userinfo(request: Any) -> dict[str, Any]:
        return dict(claims)

    monkeypatch.setattr(auth, "fetch_google_userinfo", fake_userinfo)
    return claims


@pytest.fixture
def allowlisted(db: Session) -> None:
    db.add(EmployerAllowlist(email=ALLOWED, note="test"))
    db.commit()


def callback(client: TestClient) -> str:
    """Hit the Google callback and return where it redirects the browser."""
    response = client.get("/api/v1/auth/google/callback", follow_redirects=False)
    assert response.status_code == 302
    return response.headers["location"]


def test_allowlisted_email_signs_in(
    client: TestClient, db: Session, google: dict, allowlisted: None
) -> None:
    assert callback(client) == f"{WEB}/employer"

    employer = db.scalars(select(Employer).filter_by(email=ALLOWED)).one()
    assert employer.name == "The Boss"
    assert employer.language == "en"

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json() == {
        "role": "employer",
        "id": employer.id,
        "email": ALLOWED,
        "name": "The Boss",
        "language": "en",
        "enable_group_features": True,
        "company_name": "",
        "first_name": "",
        "last_name": "",
        "phone": None,
    }


def test_second_login_reuses_the_employer(
    client: TestClient, db: Session, google: dict, allowlisted: None
) -> None:
    callback(client)
    callback(client)
    assert len(db.scalars(select(Employer).filter_by(email=ALLOWED)).all()) == 1


def test_email_is_matched_case_insensitively(
    client: TestClient, db: Session, google: dict, allowlisted: None
) -> None:
    google["email"] = "Boss@Example.COM"
    assert callback(client) == f"{WEB}/employer"
    emails = db.scalars(
        select(Employer.email).where(Employer.email.ilike("boss@example.com"))
    ).all()
    assert emails == [ALLOWED]


def test_other_email_is_refused(client: TestClient, db: Session, google: dict) -> None:
    google["email"] = "stranger@example.com"
    assert callback(client) == f"{WEB}/login?error=not_allowed"
    assert client.get("/api/v1/auth/me").status_code == 401
    assert db.scalars(select(Employer).filter_by(email="stranger@example.com")).all() == []


def test_unverified_email_is_refused(
    client: TestClient, db: Session, google: dict, allowlisted: None
) -> None:
    google["email_verified"] = False
    assert callback(client) == f"{WEB}/login?error=not_allowed"
    assert client.get("/api/v1/auth/me").status_code == 401
    assert db.scalars(select(Employer).filter_by(email=ALLOWED)).all() == []


def test_google_error_redirects_to_login(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def failing_userinfo(request: Any) -> dict[str, Any]:
        raise auth.OAuthError(error="access_denied")

    monkeypatch.setattr(auth, "fetch_google_userinfo", failing_userinfo)
    assert callback(client) == f"{WEB}/login?error=oauth_failed"


def test_removed_employer_session_stops_working(
    client: TestClient, db: Session, google: dict, allowlisted: None
) -> None:
    callback(client)
    assert client.get("/api/v1/auth/me").status_code == 200

    db.delete(db.get(EmployerAllowlist, ALLOWED))
    db.commit()

    assert client.get("/api/v1/auth/me").status_code == 401
    # The employer's data is kept.
    assert db.scalars(select(Employer).filter_by(email=ALLOWED)).one_or_none() is not None


def test_logout_clears_the_session(client: TestClient, google: dict, allowlisted: None) -> None:
    callback(client)
    assert client.post("/api/v1/auth/logout").status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401


def test_me_without_session_is_401(client: TestClient) -> None:
    assert client.get("/api/v1/auth/me").status_code == 401


def test_tampered_cookie_is_401(client: TestClient) -> None:
    client.cookies.set("session", "not-a-signed-value")
    assert client.get("/api/v1/auth/me").status_code == 401


def test_employer_dependency_rejects_requests_without_session(db: Session) -> None:
    """Every employer route depends on get_current_employer; without a session it is 401."""
    from starlette.middleware.sessions import SessionMiddleware

    from app.core.db import get_db

    probe = FastAPI()
    probe.add_middleware(SessionMiddleware, secret_key="test")
    probe.dependency_overrides[get_db] = lambda: db

    @probe.get("/employer-only")
    def employer_only(employer: Employer = Depends(get_current_employer)) -> dict:
        return {"id": employer.id}

    assert TestClient(probe).get("/employer-only").status_code == 401


def test_login_redirects_to_google(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth.settings, "google_client_id", "client-id")
    monkeypatch.setattr(auth.settings, "google_client_secret", "client-secret")

    async def fake_metadata() -> dict[str, str]:
        return {"authorization_endpoint": "https://accounts.google.com/o/oauth2/v2/auth"}

    monkeypatch.setattr(auth.oauth.google, "load_server_metadata", fake_metadata)
    monkeypatch.setattr(auth.oauth.google, "client_id", "client-id")

    response = client.get("/api/v1/auth/google/login", follow_redirects=False)
    assert response.status_code == 302
    location = urlparse(response.headers["location"])
    assert location.netloc == "accounts.google.com"
    query = parse_qs(location.query)
    assert query["scope"] == ["openid email profile"]
    assert query["redirect_uri"] == [f"{WEB}/api/v1/auth/google/callback"]
    assert "state" in query


def test_login_without_google_config_is_503(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(auth.settings, "google_client_id", "")
    assert client.get("/api/v1/auth/google/login").status_code == 503


def test_update_profile(client: TestClient, db: Session, google: dict, allowlisted: None) -> None:
    callback(client)
    response = client.patch(
        "/api/v1/auth/me",
        json={
            "company_name": " Maiti Traders ",
            "first_name": "Rohan",
            "last_name": "Maiti",
            "phone": "98300 12345",
            "language": "bn",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["company_name"] == "Maiti Traders"
    assert body["name"] == "Rohan Maiti"
    assert body["phone"] == "+919830012345"
    assert body["language"] == "bn"

    # Only the fields sent change; an empty phone clears it.
    response = client.patch("/api/v1/auth/me", json={"phone": ""})
    assert response.json()["phone"] is None
    assert response.json()["company_name"] == "Maiti Traders"
    employer = db.scalars(select(Employer).filter_by(email=ALLOWED)).one()
    assert employer.first_name == "Rohan"


@pytest.mark.parametrize(
    "body",
    [{"phone": "12345"}, {"language": "fr"}, {"first_name": "x" * 101}, {"email": "a@b.co"}],
)
def test_update_profile_rejects_bad_fields(
    client: TestClient, google: dict, allowlisted: None, body: dict
) -> None:
    callback(client)
    assert client.patch("/api/v1/auth/me", json=body).status_code == 422


def test_update_profile_without_session_is_401(client: TestClient) -> None:
    assert client.patch("/api/v1/auth/me", json={"first_name": "X"}).status_code == 401
