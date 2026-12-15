"""Pytest fixtures wired to real PostgreSQL test database."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

import app.models  # noqa: F401
from app.core.security import rate_limiter
from app.db.base import Base
from app.db.session import get_db
from app.main import app

TEST_DATABASE_URL = "postgresql+psycopg://akhiljaiswal@localhost:5432/paytm_trust_os_test"

test_engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True, future=True)
TestingSessionLocal = sessionmaker(
    bind=test_engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
    class_=Session,
)


@pytest.fixture(scope="session", autouse=True)
def setup_test_schema() -> Generator[None]:
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture(autouse=True)
def reset_db_and_rate_limiter() -> Generator[None]:
    rate_limiter.reset()
    with test_engine.begin() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            conn.execute(table.delete())
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def db_session() -> Generator[Session]:
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def client_factory():
    """Return a factory creating isolated TestClients (independent cookie jars)."""
    created_clients: list[TestClient] = []

    def _make_client() -> TestClient:
        def _override_get_db() -> Generator[Session]:
            db = TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = _override_get_db
        client = TestClient(app)
        created_clients.append(client)
        return client

    yield _make_client
    for c in created_clients:
        c.close()
