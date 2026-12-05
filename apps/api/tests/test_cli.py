"""The employer allowlist CLI: add / list / remove."""

import pytest
from sqlalchemy.orm import Session
from typer.testing import CliRunner

from app import cli
from app.models import Employer, EmployerAllowlist

runner = CliRunner()


@pytest.fixture(autouse=True)
def cli_uses_test_db(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cli, "SessionLocal", lambda: db)


def run(*args: str):
    return runner.invoke(cli.app, list(args))


def test_add_stores_lowercase_email_with_note(db: Session) -> None:
    result = run("employer", "add", "  Shop@Example.com ", "--note", "Shop on MG Road")
    assert result.exit_code == 0, result.output
    entry = db.get(EmployerAllowlist, "shop@example.com")
    assert entry is not None
    assert entry.note == "Shop on MG Road"


def test_add_twice_is_harmless(db: Session) -> None:
    run("employer", "add", "shop@example.com")
    result = run("employer", "add", "shop@example.com")
    assert result.exit_code == 0
    assert "Already allowed" in result.output


def test_add_rejects_invalid_email(db: Session) -> None:
    result = run("employer", "add", "not-an-email")
    assert result.exit_code == 1
    assert db.get(EmployerAllowlist, "not-an-email") is None


def test_list_shows_entries(db: Session) -> None:
    run("employer", "add", "b@example.com", "--note", "second")
    run("employer", "add", "a@example.com")
    result = run("employer", "list")
    assert result.exit_code == 0
    lines = [line for line in result.output.splitlines() if "@example.com" in line]
    assert lines[0].startswith("a@example.com")
    assert lines[1].startswith("b@example.com") and lines[1].endswith("second")


def test_remove_deletes_entry_but_keeps_employer(db: Session) -> None:
    run("employer", "add", "shop@example.com")
    db.add(Employer(email="shop@example.com", name="Shop"))
    db.commit()

    result = run("employer", "remove", "SHOP@example.com")
    assert result.exit_code == 0, result.output
    assert db.get(EmployerAllowlist, "shop@example.com") is None
    assert db.query(Employer).filter_by(email="shop@example.com").one_or_none() is not None


def test_remove_unknown_email_fails() -> None:
    result = run("employer", "remove", "nobody@example.com")
    assert result.exit_code == 1
