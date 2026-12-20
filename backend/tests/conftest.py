"""Pytest fixtures with strict isolation guards for the dedicated local PostgreSQL test database."""

from collections.abc import Generator
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

import app.models  # noqa: F401
from app.core.security import rate_limiter
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from tests.db_isolation import (
    ValidatedTestDatabase,
    resolve_raw_dev_database_url,
    resolve_raw_test_database_url,
    validate_test_database_url,
    verify_connected_database_identity,
)


@dataclass(frozen=True)
class _TestDbRuntime:
    engine: Engine
    session_factory: sessionmaker[Session]
    validated: ValidatedTestDatabase
    dev_url: str | None


@pytest.fixture(autouse=True)
def reset_rate_limiter_and_overrides() -> Generator[None]:
    """Keep rate limiter state and dependency overrides isolated for every test."""
    rate_limiter.reset()
    yield
    app.dependency_overrides.clear()


@pytest.fixture(scope="session")
def _test_db_runtime() -> Generator[_TestDbRuntime]:
    """Lazily validate TEST_DATABASE_URL, verify live connection identity, and manage test schema."""
    raw_test_url = resolve_raw_test_database_url()
    raw_dev_url = resolve_raw_dev_database_url()
    validated = validate_test_database_url(raw_test_url, dev_url=raw_dev_url)

    engine = create_engine(validated.url, pool_pre_ping=True, future=True)
    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
        class_=Session,
    )

    try:
        with engine.begin() as conn:
            verify_connected_database_identity(conn, validated, dev_url=raw_dev_url)
            Base.metadata.drop_all(bind=conn)
            Base.metadata.create_all(bind=conn)
        yield _TestDbRuntime(
            engine=engine,
            session_factory=session_factory,
            validated=validated,
            dev_url=raw_dev_url,
        )
    finally:
        with engine.begin() as conn:
            verify_connected_database_identity(conn, validated, dev_url=raw_dev_url)
            Base.metadata.drop_all(bind=conn)
        engine.dispose()


@pytest.fixture
def _reset_test_tables(_test_db_runtime: _TestDbRuntime) -> None:
    """Clear all tables on the verified connection before each DB-backed test."""
    with _test_db_runtime.engine.begin() as conn:
        verify_connected_database_identity(
            conn,
            _test_db_runtime.validated,
            dev_url=_test_db_runtime.dev_url,
        )
        for table in reversed(Base.metadata.sorted_tables):
            conn.execute(table.delete())


@pytest.fixture
def db_session(_test_db_runtime: _TestDbRuntime, _reset_test_tables: None) -> Generator[Session]:
    db = _test_db_runtime.session_factory()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def client_factory(_test_db_runtime: _TestDbRuntime, _reset_test_tables: None):
    """Return a factory creating isolated TestClients (independent cookie jars)."""
    created_clients: list[TestClient] = []

    def _make_client() -> TestClient:
        def _override_get_db() -> Generator[Session]:
            db = _test_db_runtime.session_factory()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = _override_get_db
        client = TestClient(app)
        created_clients.append(client)
        return client

    yield _make_client
    for client in created_clients:
        client.close()
