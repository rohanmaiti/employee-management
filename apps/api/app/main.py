"""FastAPI application: middleware and routes."""

from fastapi import APIRouter, Depends, FastAPI, Response, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.middleware.sessions import SessionMiddleware

from app.core.config import get_settings
from app.core.db import get_db
from app.routers import attendance, auth, dashboard, employees, groups, payments, search

settings = get_settings()

app = FastAPI(title="Employee Management API", version="0.1.0")

# Let the web app's origin call the API from the browser (cookies included).
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.web_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Signed, httpOnly session cookie (see app/core/security.py for what it holds).
app.add_middleware(
    SessionMiddleware,
    secret_key=settings.session_secret,
    session_cookie="session",
    same_site="lax",
    https_only=settings.is_production,
)

# Every route lives under /api/v1.
api = APIRouter(prefix="/api/v1")


@api.get("/health")
def health(response: Response, db: Session = Depends(get_db)) -> dict[str, str]:
    """Report whether the API is up and can reach the database."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "degraded", "db": "down"}
    return {"status": "ok", "db": "ok"}


api.include_router(auth.router)
api.include_router(employees.router)
api.include_router(groups.router)
api.include_router(search.router)
api.include_router(attendance.router)
api.include_router(payments.router)
api.include_router(dashboard.router)

app.include_router(api)
