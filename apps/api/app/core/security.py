"""Who is signed in: the session cookie contents and the dependencies that read them.

The session is Starlette's SessionMiddleware: a signed (itsdangerous), httpOnly cookie.
After login it holds {"user": {"role": "employer", "id": <employer id>}}. During the
Google redirect Authlib also keeps its OAuth state in the same cookie.
"""

from typing import Literal

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.models import Employer, EmployerAllowlist

SESSION_USER_KEY = "user"

Role = Literal["employer"]


def sign_in(request: Request, role: Role, user_id: int) -> None:
    """Start a fresh session for this user (drops anything left from before, e.g. OAuth state)."""
    request.session.clear()
    request.session[SESSION_USER_KEY] = {"role": role, "id": user_id}


def sign_out(request: Request) -> None:
    request.session.clear()


def _unauthorized() -> HTTPException:
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not signed in")


def get_current_employer(request: Request, db: Session = Depends(get_db)) -> Employer:
    """The signed-in employer, or 401.

    Re-checks the allowlist on every request, so `employer remove` locks an employer out
    immediately rather than when their cookie expires.
    """
    user = request.session.get(SESSION_USER_KEY)
    if not isinstance(user, dict) or user.get("role") != "employer":
        raise _unauthorized()

    employer = db.get(Employer, user.get("id"))
    if employer is None or db.get(EmployerAllowlist, employer.email) is None:
        sign_out(request)  # the response clears the stale cookie
        raise _unauthorized()
    return employer
