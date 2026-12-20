"""Strict safeguards ensuring backend tests only ever touch an isolated local test database."""

import ipaddress
import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import text
from sqlalchemy.engine import URL, Connection, make_url

DEFAULT_ENV_PATH = Path(__file__).resolve().parents[1] / ".env"

ALLOWED_DRIVERS = frozenset({"postgresql", "postgresql+psycopg", "postgresql+psycopg2"})
LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
ALLOWED_TEST_DB_NAMES = frozenset({"paytm_trust_os_test"})
FORBIDDEN_DB_NAMES = frozenset({"postgres", "template0", "template1", "paytm_trust_os"})
FORBIDDEN_SUBSTRINGS = ("prod", "production", "staging", "live", "main")
UNSAFE_QUERY_KEYS = frozenset({"host", "hostaddr", "service", "options", "passfile"})
DEFAULT_PG_PORT = 5432


class TestDatabaseSafetyError(RuntimeError):
    """Raised when test database configuration or connected identity is unsafe or ambiguous."""

    __test__ = False


@dataclass(frozen=True)
class ValidatedTestDatabase:
    """Validated disposable local PostgreSQL test database target."""

    url: URL
    sanitized_display: str
    database_name: str
    host: str
    port: int


@dataclass(frozen=True)
class ConnectedDatabaseIdentity:
    """Runtime identity returned by the actual PostgreSQL connection."""

    database_name: str
    server_addr: str | None
    server_port: int | None
    current_user: str


def _read_dotenv_value(dotenv_path: Path | None, key: str) -> str | None:
    if dotenv_path is None or not dotenv_path.is_file():
        return None
    values = dotenv_values(dotenv_path)
    raw = values.get(key)
    return raw if isinstance(raw, str) else None


def resolve_raw_test_database_url(
    env: Mapping[str, str] | None = None,
    dotenv_path: Path | None = DEFAULT_ENV_PATH,
) -> str:
    """Resolve TEST_DATABASE_URL explicitly without ever falling back to DATABASE_URL."""
    active_env = os.environ if env is None else env
    if "TEST_DATABASE_URL" in active_env:
        raw = active_env["TEST_DATABASE_URL"]
    else:
        raw = _read_dotenv_value(dotenv_path, "TEST_DATABASE_URL")

    if raw is None or not raw.strip():
        raise TestDatabaseSafetyError(
            "TEST_DATABASE_URL must be explicitly set to a dedicated local test database "
            "before database integration tests can run. Refusing to fall back to DATABASE_URL."
        )
    return raw.strip()


def resolve_raw_dev_database_url(
    env: Mapping[str, str] | None = None,
    dotenv_path: Path | None = DEFAULT_ENV_PATH,
) -> str | None:
    """Resolve DATABASE_URL solely to verify the test database does not collide with it."""
    active_env = os.environ if env is None else env
    if "DATABASE_URL" in active_env:
        raw = active_env["DATABASE_URL"]
    else:
        raw = _read_dotenv_value(dotenv_path, "DATABASE_URL")

    if raw is None or not raw.strip():
        return None
    return raw.strip()


def _parse_url_safely(raw_url: str, *, label: str) -> URL:
    if any(ch.isspace() for ch in raw_url):
        raise TestDatabaseSafetyError(f"{label} contains whitespace and is rejected as ambiguous.")
    try:
        return make_url(raw_url)
    except Exception as exc:
        raise TestDatabaseSafetyError(f"{label} could not be parsed as a valid database URL.") from exc


def _normalize_host_group(host: str | None) -> str:
    if host is None or not host.strip():
        return "__local_socket__"
    lowered = host.strip().lower()
    if lowered in LOOPBACK_HOSTS:
        return "__loopback__"
    return lowered


def _is_loopback_or_local_socket(host: str | None) -> bool:
    return _normalize_host_group(host) in {"__loopback__", "__local_socket__"}


def _effective_port(parsed: URL) -> int:
    return int(parsed.port) if parsed.port is not None else DEFAULT_PG_PORT


def validate_test_database_url(
    test_url: str,
    *,
    dev_url: str | None = None,
    allowed_db_names: frozenset[str] = ALLOWED_TEST_DB_NAMES,
) -> ValidatedTestDatabase:
    """Validate that test_url points strictly to an isolated, allowed local test database."""
    if not isinstance(test_url, str) or not test_url.strip():
        raise TestDatabaseSafetyError("TEST_DATABASE_URL is missing or empty.")

    cleaned_test = test_url.strip()
    parsed = _parse_url_safely(cleaned_test, label="TEST_DATABASE_URL")

    if parsed.drivername not in ALLOWED_DRIVERS:
        raise TestDatabaseSafetyError(
            f"Unsupported TEST_DATABASE_URL driver '{parsed.drivername}'. "
            "Only local PostgreSQL psycopg URLs are allowed."
        )

    for key in parsed.query:
        if key.lower() in UNSAFE_QUERY_KEYS:
            raise TestDatabaseSafetyError(
                f"TEST_DATABASE_URL query parameter '{key}' is disallowed because it can redirect connections."
            )

    host = (parsed.host or "").strip().lower()
    if host not in LOOPBACK_HOSTS:
        raise TestDatabaseSafetyError(
            "TEST_DATABASE_URL must target an explicit loopback host (localhost, 127.0.0.1, or ::1)."
        )

    try:
        port = _effective_port(parsed)
    except ValueError as exc:
        raise TestDatabaseSafetyError("TEST_DATABASE_URL contains an invalid port.") from exc
    if port < 1 or port > 65535:
        raise TestDatabaseSafetyError("TEST_DATABASE_URL port must be between 1 and 65535.")

    db_name = (parsed.database or "").strip()
    if not db_name or "/" in db_name or any(ch.isspace() for ch in db_name):
        raise TestDatabaseSafetyError("TEST_DATABASE_URL must specify a valid, unambiguous database name.")

    db_lower = db_name.lower()
    if db_lower in FORBIDDEN_DB_NAMES:
        raise TestDatabaseSafetyError(f"Refusing to run destructive tests against forbidden database '{db_name}'.")
    if any(token in db_lower for token in FORBIDDEN_SUBSTRINGS):
        raise TestDatabaseSafetyError(
            f"Refusing to run destructive tests against non-disposable database name '{db_name}'."
        )
    if db_name not in allowed_db_names:
        raise TestDatabaseSafetyError(
            f"Database '{db_name}' is not in the explicit disposable test database allowlist."
        )

    if dev_url is not None and dev_url.strip():
        cleaned_dev = dev_url.strip()
        if cleaned_test == cleaned_dev:
            raise TestDatabaseSafetyError("TEST_DATABASE_URL must not match DATABASE_URL.")
        dev_parsed = _parse_url_safely(cleaned_dev, label="DATABASE_URL")
        dev_db = (dev_parsed.database or "").strip().lower()
        if (
            dev_db
            and dev_db == db_lower
            and _is_loopback_or_local_socket(dev_parsed.host)
            and _effective_port(dev_parsed) == port
        ):
            raise TestDatabaseSafetyError(
                "TEST_DATABASE_URL resolves to the same local database as DATABASE_URL "
                "(even across differing usernames or loopback aliases)."
            )

    return ValidatedTestDatabase(
        url=parsed,
        sanitized_display=parsed.render_as_string(hide_password=True),
        database_name=db_name,
        host=host,
        port=port,
    )


def verify_connected_database_identity(
    connection: Connection,
    validated: ValidatedTestDatabase,
    *,
    dev_url: str | None = None,
) -> ConnectedDatabaseIdentity:
    """Verify the actual connected PostgreSQL database and loopback server before destructive ops."""
    row = connection.execute(
        text("SELECT current_database(), inet_server_addr()::text, inet_server_port(), current_user")
    ).one()
    actual_db, actual_addr, actual_port, actual_user = row

    if actual_db != validated.database_name:
        raise TestDatabaseSafetyError(
            f"Connected database '{actual_db}' does not match expected test database '{validated.database_name}'."
        )

    if actual_addr is not None:
        addr_only = str(actual_addr).split("/", 1)[0]
        try:
            parsed_ip = ipaddress.ip_address(addr_only)
        except ValueError as exc:
            raise TestDatabaseSafetyError("Connected server address could not be verified.") from exc
        if not parsed_ip.is_loopback:
            raise TestDatabaseSafetyError(f"Connected PostgreSQL server address '{addr_only}' is not loopback.")

    if actual_port is not None and int(actual_port) != validated.port:
        raise TestDatabaseSafetyError(
            f"Connected PostgreSQL server port '{actual_port}' does not match expected port '{validated.port}'."
        )

    if dev_url is not None and dev_url.strip():
        dev_parsed = _parse_url_safely(dev_url.strip(), label="DATABASE_URL")
        dev_db = (dev_parsed.database or "").strip().lower()
        if (
            dev_db
            and str(actual_db).lower() == dev_db
            and _is_loopback_or_local_socket(dev_parsed.host)
            and _effective_port(dev_parsed) == validated.port
        ):
            raise TestDatabaseSafetyError(
                f"Connected database '{actual_db}' collides with configured DATABASE_URL."
            )

    return ConnectedDatabaseIdentity(
        database_name=str(actual_db),
        server_addr=str(actual_addr) if actual_addr is not None else None,
        server_port=int(actual_port) if actual_port is not None else None,
        current_user=str(actual_user),
    )
