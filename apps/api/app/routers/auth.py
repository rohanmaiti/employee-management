"""Employer sign-in with Google, plus /auth/me and /auth/logout."""

from typing import Annotated, Any, Literal
from urllib.parse import urlencode

from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.emails import normalize_email
from app.core.security import get_current_employer, sign_in, sign_out
from app.models import Employer, EmployerAllowlist
from app.schemas.employees import Phone

router = APIRouter(prefix="/auth", tags=["auth"])

settings = get_settings()

oauth = OAuth()
oauth.register(
    name="google",
    client_id=settings.google_client_id,
    client_secret=settings.google_client_secret,
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={"scope": "openid email profile"},
)


class Me(BaseModel):
    role: Literal["employer"]
    id: int
    email: str
    name: str
    language: Literal["en", "bn"]
    enable_group_features: bool
    company_name: str
    first_name: str
    last_name: str
    phone: str | None


LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


class ProfileUpdate(BaseModel):
    """PATCH /auth/me: only the fields sent are changed."""

    model_config = ConfigDict(extra="forbid")

    company_name: LongText | None = None
    first_name: ShortText | None = None
    last_name: ShortText | None = None
    # Empty string clears the number.
    phone: Phone | Literal[""] | None = Field(default=None)
    language: Literal["en", "bn"] | None = None


def _web_redirect(path: str, **query: str) -> RedirectResponse:
    url = f"{settings.web_origin}{path}"
    if query:
        url += "?" + urlencode(query)
    return RedirectResponse(url, status_code=status.HTTP_302_FOUND)


async def fetch_google_userinfo(request: Request) -> dict[str, Any]:
    """Exchange the callback's code for tokens and return the verified ID-token claims.

    Authlib checks the state, the ID token's signature, issuer, audience, expiry and nonce.
    Tests replace this function so they never talk to Google.
    """
    token = await oauth.google.authorize_access_token(request)
    return dict(token["userinfo"])


def _employer_for_login(db: Session, email: str, name: str) -> Employer | None:
    """The employer for an allowlisted email (created on first login), or None if refused."""
    if db.get(EmployerAllowlist, email) is None:
        return None
    employer = db.scalars(select(Employer).filter_by(email=email)).one_or_none()
    if employer is None:
        employer = Employer(email=email, name=name)
        db.add(employer)
        db.commit()
    elif not employer.name and name:
        # Created by the CLI before their first login.
        employer.name = name
        db.commit()
    return employer


@router.get("/google/login")
async def google_login(request: Request) -> RedirectResponse:
    """Send the browser to Google's consent screen."""
    if not settings.google_client_id or not settings.google_client_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).",
        )
    return await oauth.google.authorize_redirect(request, settings.google_redirect_uri)


@router.get("/google/callback")
async def google_callback(request: Request, db: Session = Depends(get_db)) -> RedirectResponse:
    """Google sends the browser back here. Sign in allowlisted employers; refuse everyone else."""
    try:
        claims = await fetch_google_userinfo(request)
    except OAuthError:
        # User cancelled, state mismatch, bad token, etc.
        return _web_redirect("/login", error="oauth_failed")

    email = normalize_email(str(claims.get("email") or ""))
    if not email or claims.get("email_verified") is not True:
        return _web_redirect("/login", error="not_allowed")

    name = str(claims.get("name") or "")
    employer = await run_in_threadpool(_employer_for_login, db, email, name)
    if employer is None:
        return _web_redirect("/login", error="not_allowed")

    sign_in(request, "employer", employer.id)
    return _web_redirect("/employer")


def _me(employer: Employer) -> Me:
    return Me(
        role="employer",
        id=employer.id,
        email=employer.email,
        name=employer.name,
        language=employer.language,  # type: ignore[arg-type]
        enable_group_features=employer.enable_group_features,
        company_name=employer.company_name,
        first_name=employer.first_name,
        last_name=employer.last_name,
        phone=employer.phone,
    )


@router.get("/me", responses={401: {"description": "Not signed in"}})
def me(employer: Employer = Depends(get_current_employer)) -> Me:
    """The signed-in user and their role."""
    return _me(employer)


@router.patch(
    "/me",
    responses={401: {"description": "Not signed in"}, 422: {"description": "Invalid field"}},
)
def update_me(
    body: ProfileUpdate,
    employer: Employer = Depends(get_current_employer),
    db: Session = Depends(get_db),
) -> Me:
    """Update the signed-in employer's own profile: company, name, phone and language."""
    fields = body.model_dump(exclude_unset=True)
    for key in ("company_name", "first_name", "last_name", "language"):
        if fields.get(key) is not None:
            setattr(employer, key, fields[key])
    if "phone" in fields:
        employer.phone = fields["phone"] or None
    if "first_name" in fields or "last_name" in fields:
        full = f"{employer.first_name} {employer.last_name}".strip()
        if full:
            employer.name = full
    db.commit()
    return _me(employer)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request) -> Response:
    """Clear the session cookie."""
    sign_out(request)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
