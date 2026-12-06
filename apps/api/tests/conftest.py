"""Shared pytest fixtures.

Tests run against the dev database (DATABASE_URL). Every test runs inside a
transaction that is rolled back afterwards, so nothing a test writes is kept.
"""

from collections.abc import Callable, Iterator
from contextlib import nullcontext
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.db import engine, get_db, get_session_scope
from app.main import app

API_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session", autouse=True)
def migrated_db() -> None:
    """Once per test run: bring the schema up to date using the real migrations."""
    command.upgrade(Config(str(API_DIR / "alembic.ini")), "head")


@pytest.fixture
def db() -> Iterator[Session]:
    """A session whose work is rolled back when the test ends.

    1. Open one connection and BEGIN an outer transaction on it.
    2. Bind a Session to that connection. With join_transaction_mode="create_savepoint",
       session.commit() only releases a SAVEPOINT; the outer transaction stays open.
    3. After the test, roll back the outer transaction: every write disappears.
    """
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def client(db: Session) -> Iterator[TestClient]:
    """An HTTP client for the app whose routes use the test's rolled-back session."""
    app.dependency_overrides[get_db] = lambda: db
    # Background work (receipts) runs on the same session, after the response.
    app.dependency_overrides[get_session_scope] = lambda: lambda: nullcontext(db)
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def employer_client(
    db: Session, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> Callable[[str], TestClient]:
    """Factory: an HTTP client signed in as an allowlisted employer with this email.

    Each call returns its own client (its own cookie jar), so a test can act as two
    employers side by side. Sign-in goes through the real Google callback with Google
    itself faked out.
    """
    from app.models import EmployerAllowlist
    from app.routers import auth

    pending: dict[str, str] = {}

    async def fake_userinfo(request: object) -> dict[str, object]:
        return {"email": pending["email"], "email_verified": True, "name": pending["email"]}

    monkeypatch.setattr(auth, "fetch_google_userinfo", fake_userinfo)

    def sign_in(email: str) -> TestClient:
        db.add(EmployerAllowlist(email=email, note="test"))
        db.commit()
        pending["email"] = email
        signed_in = TestClient(app)
        response = signed_in.get("/api/v1/auth/google/callback", follow_redirects=False)
        assert response.headers["location"].endswith("/employer")
        return signed_in

    return sign_in
