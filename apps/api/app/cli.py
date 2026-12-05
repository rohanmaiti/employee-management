"""Admin command-line tool.

Run from apps/api:

    uv run python -m app.cli employer add someone@gmail.com --note "Shop on MG Road"
    uv run python -m app.cli employer list
    uv run python -m app.cli employer remove someone@gmail.com
"""

import typer
from sqlalchemy import select

from app.core.db import SessionLocal
from app.core.emails import looks_like_email, normalize_email
from app.models import EmployerAllowlist

app = typer.Typer(help="Employee Management admin commands.", no_args_is_help=True)
employer_app = typer.Typer(help="Manage the employer allowlist.", no_args_is_help=True)
app.add_typer(employer_app, name="employer")


@app.callback()
def main() -> None:
    """Admin commands for the Employee Management API."""


@employer_app.command("add")
def employer_add(
    email: str,
    note: str | None = typer.Option(None, help="Who this is, e.g. the shop name."),
) -> None:
    """Allow EMAIL to sign in as an employer."""
    email = normalize_email(email)
    if not looks_like_email(email):
        typer.echo(f"Not a valid email: {email}", err=True)
        raise typer.Exit(code=1)
    with SessionLocal() as db:
        entry = db.get(EmployerAllowlist, email)
        if entry is not None:
            if note is not None:
                entry.note = note
                db.commit()
                typer.echo(f"Already allowed; note updated: {email}")
            else:
                typer.echo(f"Already allowed: {email}")
            return
        db.add(EmployerAllowlist(email=email, note=note))
        db.commit()
    typer.echo(f"Added: {email}")


@employer_app.command("list")
def employer_list() -> None:
    """List every allowlisted employer email."""
    with SessionLocal() as db:
        entries = db.scalars(select(EmployerAllowlist).order_by(EmployerAllowlist.email)).all()
    if not entries:
        typer.echo("The allowlist is empty.")
        return
    for entry in entries:
        added = entry.added_at.strftime("%Y-%m-%d")
        typer.echo(f"{entry.email}\t{added}\t{entry.note or ''}".rstrip())


@employer_app.command("remove")
def employer_remove(email: str) -> None:
    """Stop EMAIL from signing in. The employer's data is kept."""
    email = normalize_email(email)
    with SessionLocal() as db:
        entry = db.get(EmployerAllowlist, email)
        if entry is None:
            typer.echo(f"Not on the allowlist: {email}", err=True)
            raise typer.Exit(code=1)
        db.delete(entry)
        db.commit()
    typer.echo(f"Removed: {email} (existing sessions stop working; data is kept)")


if __name__ == "__main__":
    app()
