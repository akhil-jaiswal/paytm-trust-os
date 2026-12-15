"""Data minimization and credential redaction prior to AI inference or persistence."""

import re
from dataclasses import dataclass

_SECRET_KEYWORD_PATTERN = re.compile(
    r"(?i)\b(otp|pin|mpin|upi\s*pin|atm\s*pin|cvv|cvc|passcode|password)\b(\s*(?:is|:|=|-|code)?\s*)(\d{3,8})\b"
)
_AADHAAR_PATTERN = re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")
_CARD_PATTERN = re.compile(r"\b(?:\d[ -]?){13,16}\b")
_PAN_PATTERN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
_ACCOUNT_PATTERN = re.compile(
    r"(?i)\b(a/c|acct|account(?:\s*(?:no|number))?)\b(\s*(?:is|:|=|-|#)?\s*)(\d{9,18})\b"
)
_PHONE_PATTERN = re.compile(r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)")


@dataclass(frozen=True)
class MinimizedInput:
    """Result of stripping sensitive credentials and PII from untrusted user evidence."""

    cleaned_text: str
    excerpt: str
    redaction_applied: bool
    redacted_fields: list[str]


def minimize_input_text(raw_text: str, max_excerpt_chars: int = 500) -> MinimizedInput:
    """Normalize control characters and redact secrets/PII before AI processing or storage."""
    sanitized = "".join(ch for ch in raw_text if ch == "\n" or ch == "\t" or (ord(ch) >= 32 and ord(ch) != 127))
    sanitized = re.sub(r"\n{3,}", "\n\n", sanitized).strip()

    redacted_categories: list[str] = []

    def _track(category: str) -> None:
        if category not in redacted_categories:
            redacted_categories.append(category)

    if _SECRET_KEYWORD_PATTERN.search(sanitized):
        sanitized = _SECRET_KEYWORD_PATTERN.sub(r"\1\2[REDACTED_SECRET]", sanitized)
        _track("otp_or_pin")

    if _CARD_PATTERN.search(sanitized):
        sanitized = _CARD_PATTERN.sub("[REDACTED_CARD]", sanitized)
        _track("card_number")

    if _ACCOUNT_PATTERN.search(sanitized):
        sanitized = _ACCOUNT_PATTERN.sub(r"\1\2[REDACTED_ACCOUNT]", sanitized)
        _track("bank_account")

    if _AADHAAR_PATTERN.search(sanitized):
        sanitized = _AADHAAR_PATTERN.sub("[REDACTED_AADHAAR]", sanitized)
        _track("aadhaar")

    if _PAN_PATTERN.search(sanitized):
        sanitized = _PAN_PATTERN.sub("[REDACTED_PAN]", sanitized)
        _track("pan")

    if _PHONE_PATTERN.search(sanitized):
        sanitized = _PHONE_PATTERN.sub("[REDACTED_PHONE]", sanitized)
        _track("phone_number")

    excerpt = sanitized[:max_excerpt_chars]
    if len(sanitized) > max_excerpt_chars:
        excerpt = f"{excerpt.rstrip()}..."

    return MinimizedInput(
        cleaned_text=sanitized,
        excerpt=excerpt,
        redaction_applied=len(redacted_categories) > 0,
        redacted_fields=redacted_categories,
    )
