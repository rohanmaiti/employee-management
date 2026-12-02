from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.main import app


def test_health_ok(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok"}


def test_health_reports_db_down() -> None:
    class BrokenSession:
        def execute(self, *args, **kwargs):
            raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    app.dependency_overrides[get_db] = lambda: BrokenSession()
    try:
        response = TestClient(app).get("/api/v1/health")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "db": "down"}


def test_writes_are_rolled_back_between_tests_part1(db: Session) -> None:
    db.execute(text("CREATE TABLE _rollback_probe (id int)"))
    db.execute(text("INSERT INTO _rollback_probe VALUES (1)"))
    db.commit()  # only releases a savepoint; the outer transaction is still open
    assert db.execute(text("SELECT count(*) FROM _rollback_probe")).scalar() == 1


def test_writes_are_rolled_back_between_tests_part2(db: Session) -> None:
    exists = db.execute(text("SELECT to_regclass('_rollback_probe')")).scalar()
    assert exists is None
