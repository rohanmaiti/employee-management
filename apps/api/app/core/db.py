"""Database engine, session factory, declarative Base and the get_db dependency."""

from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager

from sqlalchemy import MetaData, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

# One engine per process. It owns a pool of connections that sessions borrow from.
# pool_pre_ping checks a connection is alive before handing it out (survives DB restarts).
engine = create_engine(get_settings().database_url, pool_pre_ping=True)

# A factory: SessionLocal() returns a new Session bound to the engine.
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    """Parent class for every ORM model. Base.metadata lists all tables for Alembic."""

    # Predictable constraint names, so migrations can refer to them by name later.
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


@contextmanager
def background_session() -> Iterator[Session]:
    """A session for work that runs after the response, when get_db's is closed."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_session_scope() -> Callable[[], AbstractContextManager[Session]]:
    """FastAPI dependency: how background tasks open a session (tests swap it)."""
    return background_session


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request, always closed afterwards."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
