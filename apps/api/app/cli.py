"""Admin command-line tool.

Run from apps/api:

    uv run python -m app.cli employer add someone@gmail.com --note "Shop on MG Road"
    uv run python -m app.cli employer list
    uv run python -m app.cli employer remove someone@gmail.com
    uv run python -m app.cli employer groups someone@gmail.com off
"""

from enum import StrEnum

import typer
from sqlalchemy import select

from app.core.db import SessionLocal
from app.core.emails import looks_like_email, normalize_email
from app.models import Employer, EmployerAllowlist
from app.services.groups import grouped_employments, ungroup_all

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
        rows = db.execute(
            select(EmployerAllowlist, Employer.enable_group_features)
            .outerjoin(Employer, Employer.email == EmployerAllowlist.email)
            .order_by(EmployerAllowlist.email)
        ).all()
    if not rows:
        typer.echo("The allowlist is empty.")
        return
    for entry, groups_on in rows:
        added = entry.added_at.strftime("%Y-%m-%d")
        groups = "groups:off" if groups_on is False else "groups:on"
        typer.echo(f"{entry.email}\t{added}\t{groups}\t{entry.note or ''}".rstrip())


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


class Switch(StrEnum):
    on = "on"
    off = "off"


@employer_app.command("groups")
def employer_groups(
    email: str,
    switch: Switch,
    ungroup_members: bool = typer.Option(
        False,
        "--ungroup-members",
        help="When turning off: take everyone out of their group first. They keep the "
        "group's current terms as their own.",
    ),
) -> None:
    """Turn group features ON or OFF for EMAIL. Off hides groups and group payouts.

    Groups and their history are kept, so turning groups back on restores them. Past
    group payouts stay in the payment history either way.
    """
    email = normalize_email(email)
    enable = switch is Switch.on
    with SessionLocal() as db:
        employer = db.scalars(select(Employer).filter_by(email=email)).one_or_none()
        if employer is None:
            if db.get(EmployerAllowlist, email) is None:
                typer.echo(f"Not on the allowlist: {email}", err=True)
                raise typer.Exit(code=1)
            # Not signed in yet: create the account now; the first login fills in the name.
            employer = Employer(email=email, name="")
            db.add(employer)
        if not enable:
            grouped = grouped_employments(db, employer) if employer.id is not None else []
            if grouped and not ungroup_members:
                typer.echo(
                    f"{len(grouped)} employee(s) are still in a group and would stay locked to "
                    "terms the employer can no longer see. Re-run with --ungroup-members to "
                    "take them out (they keep the group's current terms as their own).",
                    err=True,
                )
                raise typer.Exit(code=1)
            moved = ungroup_all(db, employer) if grouped else 0
            if moved:
                typer.echo(f"Took {moved} employee(s) out of their groups.")
        employer.enable_group_features = enable
        db.commit()
    typer.echo(f"Group features {switch.value}: {email}")


if __name__ == "__main__":
    app()
