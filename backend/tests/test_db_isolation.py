"""Unit tests verifying strict test database isolation safeguards without real DB/network access."""

from pathlib import Path
from typing import Any

import pytest

from tests.db_isolation import (
    TestDatabaseSafetyError,
    resolve_raw_test_database_url,
    validate_test_database_url,
    verify_connected_database_identity,
)


class _FakeResult:
    def __init__(self, row: tuple[Any, ...]) -> None:
        self._row = row

    def one(self) -> tuple[Any, ...]:
        return self._row


class _FakeConnection:
    def __init__(self, row: tuple[Any, ...]) -> None:
        self._row = row

    def execute(self, _stmt: Any) -> _FakeResult:
        return _FakeResult(self._row)


def test_missing_test_url_fails_and_never_falls_back_to_database_url(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text("DATABASE_URL=postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os\n")

    with pytest.raises(TestDatabaseSafetyError, match="Refusing to fall back"):
        resolve_raw_test_database_url(env={}, dotenv_path=env_file)


def test_explicit_empty_env_var_does_not_fall_back_to_dotenv(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text("TEST_DATABASE_URL=postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test\n")

    with pytest.raises(TestDatabaseSafetyError, match="TEST_DATABASE_URL"):
        resolve_raw_test_database_url(env={"TEST_DATABASE_URL": "   "}, dotenv_path=env_file)


def test_reads_test_url_from_dotenv_when_absent_from_env(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    expected = "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test"
    env_file.write_text(f"TEST_DATABASE_URL={expected}\n")

    assert resolve_raw_test_database_url(env={}, dotenv_path=env_file) == expected


def test_accepts_valid_local_test_database_url() -> None:
    validated = validate_test_database_url(
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test",
        dev_url="postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
    )
    assert validated.database_name == "paytm_trust_os_test"
    assert validated.host == "localhost"
    assert validated.port == 5432


@pytest.mark.parametrize(
    "unsafe_url",
    [
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
        "postgresql+psycopg://mohdumair@localhost:5432/postgres",
        "postgresql+psycopg://mohdumair@localhost:5432/template1",
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_prod",
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_staging",
        "postgresql+psycopg://mohdumair@localhost:5432/other_unapproved_db",
        "postgresql+psycopg://mohdumair@db.example.com:5432/paytm_trust_os_test",
        "postgresql+psycopg://mohdumair@10.0.0.12:5432/paytm_trust_os_test",
        "postgresql+psycopg:///paytm_trust_os_test",
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test?host=db.example.com",
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test?hostaddr=192.168.1.5",
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test?service=prod",
        "sqlite:///paytm_trust_os_test.db",
        "not a valid url",
    ],
)
def test_rejects_unsafe_or_ambiguous_test_database_urls(unsafe_url: str) -> None:
    with pytest.raises(TestDatabaseSafetyError):
        validate_test_database_url(
            unsafe_url,
            dev_url="postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
        )


@pytest.mark.parametrize(
    ("test_url", "dev_url"),
    [
        (
            "postgresql+psycopg://testuser@127.0.0.1:5432/paytm_trust_os_test",
            "postgresql+psycopg://devuser@localhost:5432/paytm_trust_os_test",
        ),
        (
            "postgresql+psycopg://mohdumair@[::1]:5432/paytm_trust_os_test",
            "postgresql+psycopg://other@localhost:5432/paytm_trust_os_test",
        ),
        (
            "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test",
            "postgresql+psycopg:///paytm_trust_os_test",
        ),
    ],
)
def test_rejects_collision_across_usernames_and_loopback_aliases(test_url: str, dev_url: str) -> None:
    with pytest.raises(TestDatabaseSafetyError, match="same local database"):
        validate_test_database_url(test_url, dev_url=dev_url)


def test_rejects_unparseable_dev_url_as_ambiguous() -> None:
    with pytest.raises(TestDatabaseSafetyError, match="DATABASE_URL"):
        validate_test_database_url(
            "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test",
            dev_url="bad url with spaces",
        )


def test_runtime_identity_verification_accepts_matching_loopback_connection() -> None:
    validated = validate_test_database_url(
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test",
        dev_url="postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
    )
    conn = _FakeConnection(("paytm_trust_os_test", "127.0.0.1/32", 5432, "mohdumair"))
    identity = verify_connected_database_identity(
        conn,  # type: ignore[arg-type]
        validated,
        dev_url="postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
    )
    assert identity.database_name == "paytm_trust_os_test"
    assert identity.server_addr == "127.0.0.1/32"
    assert identity.server_port == 5432


@pytest.mark.parametrize(
    "bad_row",
    [
        ("paytm_trust_os", "127.0.0.1", 5432, "mohdumair"),
        ("paytm_trust_os_test", "10.20.30.40", 5432, "mohdumair"),
        ("paytm_trust_os_test", "127.0.0.1", 5433, "mohdumair"),
    ],
)
def test_runtime_identity_verification_rejects_mismatch_or_remote(bad_row: tuple[Any, ...]) -> None:
    validated = validate_test_database_url(
        "postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os_test",
        dev_url="postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
    )
    conn = _FakeConnection(bad_row)
    with pytest.raises(TestDatabaseSafetyError):
        verify_connected_database_identity(
            conn,  # type: ignore[arg-type]
            validated,
            dev_url="postgresql+psycopg://mohdumair@localhost:5432/paytm_trust_os",
        )
