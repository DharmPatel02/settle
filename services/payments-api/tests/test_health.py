from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from payments_api.db import get_session
from payments_api.main import app
from payments_api.security import get_api_client

client = TestClient(app)


def test_live_returns_ok():
    response = client.get("/health/live")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


class BrokenSession:
    """Stands in for a session whose database is down."""

    def execute(self, *args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("connection refused"))


def test_ready_returns_503_when_database_is_down():
    app.dependency_overrides[get_session] = lambda: BrokenSession()
    try:
        response = client.get("/health/ready")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


def test_database_outage_is_a_retryable_503():
    def database_down():
        raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    app.dependency_overrides[get_api_client] = database_down
    try:
        response = client.post("/v1/accounts", json={"owner_name": "Alice", "currency": "USD"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.headers["content-type"] == "application/problem+json"
    assert response.headers["retry-after"] == "2"
    assert response.json()["title"] == "Service unavailable"
