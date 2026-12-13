from collections.abc import Generator
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import app
from app.models import Base, get_db, get_settings


@pytest.fixture(autouse=True)
def _isolate_unit_tests_from_live_cloudinary():
    """Keep offline unit tests from uploading dummy files to a real Cloudinary account."""
    safe_settings = get_settings().model_copy(
        update={
            "cloudinary_cloud_name": "",
            "cloudinary_api_key": "",
            "cloudinary_api_secret": "",
        }
    )
    with patch("app.repo.auth_repo.get_settings", return_value=safe_settings):
        yield


@pytest.fixture
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def register_and_get_headers(
    client: TestClient,
    *,
    full_name: str,
    username: str,
    email: str,
    password: str = "Password123!",
) -> tuple[dict, dict]:
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": full_name,
            "username": username,
            "email": email,
            "password": password,
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    return data["user"], {"Authorization": f"Bearer {data['access_token']}"}
