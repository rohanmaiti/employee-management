"""Database engine, session factory, declarative Base and the get_db dependency."""

from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

# One engine per process. It owns a pool of connections that sessions borrow from.
# pool_pre_ping checks a connection is alive before handing it out (survives DB restarts).
engine = create_engine(get_settings().database_url, pool_pre_ping=True)

# A factory: SessionLocal() returns a new Session bound to the engine.
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    """Parent class for every ORM model. Base.metadata lists all tables for Alembic."""


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request, always closed afterwards."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
