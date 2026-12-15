"""Structured logging with automatic redaction of credentials and PII tokens."""

import logging
import re

_REDACTION_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"AIza[0-9A-Za-z_-]{20,}"), "[REDACTED_API_KEY]"),
    (re.compile(r"(?i)bearer\s+[A-Za-z0-9._-]{10,}"), "Bearer [REDACTED_TOKEN]"),
    (
        re.compile(r"(?i)\b(otp|pin|mpin|upi\s*pin|cvv|password)\b\s*[:=\-]?\s*\d{3,8}\b"),
        r"\1=[REDACTED_SECRET]",
    ),
    (re.compile(r"\b(?:\d[ -]?){13,16}\b"), "[REDACTED_CARD_OR_ACCOUNT]"),
    (re.compile(r"trust_os_session=[^;\s]+"), "trust_os_session=[REDACTED_SESSION]"),
]


def redact_log_text(message: str) -> str:
    """Mask sensitive secrets or credential-like digits before logging."""
    masked = message
    for pattern, replacement in _REDACTION_PATTERNS:
        masked = pattern.sub(replacement, masked)
    return masked


class SensitiveDataFilter(logging.Filter):
    """Logging filter that scrubs secrets and sensitive tokens from log records."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_log_text(record.msg)
        if record.args:
            if isinstance(record.args, tuple):
                record.args = tuple(redact_log_text(arg) if isinstance(arg, str) else arg for arg in record.args)
            elif isinstance(record.args, dict):
                record.args = {k: redact_log_text(v) if isinstance(v, str) else v for k, v in record.args.items()}
        return True


def configure_logging() -> None:
    """Configure root logger with redaction filter."""
    root = logging.getLogger()
    if not root.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
        )
    redactor = SensitiveDataFilter()
    for handler in root.handlers:
        if not any(isinstance(f, SensitiveDataFilter) for f in handler.filters):
            handler.addFilter(redactor)
