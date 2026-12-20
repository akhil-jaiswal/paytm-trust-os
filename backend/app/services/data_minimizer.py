"""Data minimization, credential redaction, and safe screenshot decoding/metadata stripping."""

import hashlib
import io
import re
from dataclasses import dataclass

from PIL import Image, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 16_000_000

_NUMERIC_SECRET_LABELS = (
    r"upi\s*pin|atm\s*pin|mpin|otp|pin|cvv|cvc|"
    r"(?:verification|security|auth|secret|access|login|one[-\s]*time)\s*(?:code|pin)|"
    r"यूपीआई\s*पिन|एटीएम\s*पिन|एमपिन|ओटीपी|पिन|सीवीवी|"
    r"ಯುಪಿಐ\s*ಪಿನ್|ಎಟಿಎಂ\s*ಪಿನ್|ಎಂಪಿನ್|ಒಟಿಪಿ|ಪಿನ್|ಸಿವಿವಿ"
)
_ALNUM_SECRET_LABELS = (
    r"passcode|password|"
    r"पासवर्ड|"
    r"ಪಾಸ್\u200cವರ್ಡ್|ಪಾಸ್ವರ್ಡ್"
)
_CONNECTOR_WORDS = (
    r"(?:is|was|my|the|your|our|code|no\.?|number|value|mera|meri|mere|ka|ki|hai|"
    r"मेरा|मेरी|मेरे|का|की|है|ನನ್ನ|ಕೋಡ್)"
)
_SEP = rf"(?:\s*(?::|=|-)\s*|\s+(?:{_CONNECTOR_WORDS}\s+){{0,3}})"
_REV_SEP = rf"(?:\s+(?:{_CONNECTOR_WORDS}\s+){{1,3}}|\s*(?::|=|-)\s*)"

# Unicode-safe boundaries (avoid \b bugs with Devanagari/Kannada combining marks & ZWNJ).
_NOT_WORD_BEFORE = r"(?<![0-9A-Za-z\u0900-\u097F\u0C80-\u0CFF])"
_NOT_WORD_AFTER = r"(?![0-9A-Za-z\u0900-\u097F\u0C80-\u0CFF])"

_SECRET_KEYWORD_BEFORE_VALUE = re.compile(
    rf"(?i){_NOT_WORD_BEFORE}({_NUMERIC_SECRET_LABELS})({_SEP})(\d{{3,8}}){_NOT_WORD_AFTER}"
)
_SECRET_VALUE_BEFORE_KEYWORD = re.compile(
    rf"(?i){_NOT_WORD_BEFORE}(\d{{3,8}})({_REV_SEP})({_NUMERIC_SECRET_LABELS}){_NOT_WORD_AFTER}"
)
_ALNUM_SECRET_TOKEN = r"(?=\S*[\d!@#$%^&*_+\-])[^\s,;.]{4,32}"
_ALNUM_KEYWORD_BEFORE_VALUE = re.compile(
    rf"(?i){_NOT_WORD_BEFORE}({_ALNUM_SECRET_LABELS})({_SEP})({_ALNUM_SECRET_TOKEN})"
)
_ALNUM_KEYWORD_AFTER_COLON = re.compile(
    rf"(?i){_NOT_WORD_BEFORE}({_ALNUM_SECRET_LABELS})(\s*[:=]\s*)([^\s,;.!?]{{4,32}})"
)
_ALNUM_VALUE_BEFORE_KEYWORD = re.compile(
    rf"(?i){_NOT_WORD_BEFORE}({_ALNUM_SECRET_TOKEN})({_REV_SEP})({_ALNUM_SECRET_LABELS}){_NOT_WORD_AFTER}"
)
_CODE_BEFORE_KEYWORD_PATTERN = re.compile(
    r"(?i)\b(\d{4,8})\b(\s+(?:is\s+(?:your|the)\s+)?(?:verification\s*code|security\s*code|auth\s*code|otp|upi\s*pin|mpin|atm\s*pin|passcode))\b"
)
_QUERY_SECRET_PATTERN = re.compile(
    r"(?i)([?&](?:otp|pin|mpin|token|secret|password|passcode|auth|verification_code|code)=)([^&\s]+)"
)
_AADHAAR_PATTERN = re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")
_CARD_PATTERN = re.compile(r"\b(?:\d[ -]?){13,16}\b")
_PAN_PATTERN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
_ACCOUNT_PATTERN = re.compile(
    r"(?i)\b(a/c|acct|account(?:\s*(?:no|number))?)\b(\s*(?:is|:|=|-|#)?\s*)(\d{9,18})\b"
)
_PHONE_PATTERN = re.compile(r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)")

_ALLOWED_PIL_FORMATS: dict[str, str] = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}


class ImageValidationError(Exception):
    """Typed failure during screenshot validation or safe decoding."""

    def __init__(self, *, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


@dataclass(frozen=True)
class MinimizedInput:
    """Result of stripping sensitive credentials and PII from untrusted user evidence."""

    cleaned_text: str
    excerpt: str
    redaction_applied: bool
    redacted_fields: list[str]


@dataclass(frozen=True)
class SanitizedImage:
    """Validated, metadata-stripped screenshot bytes ready for multimodal inference."""

    clean_bytes: bytes
    mime_type: str
    width: int
    height: int
    sha256_prefix: str


def minimize_input_text(raw_text: str, max_excerpt_chars: int = 500) -> MinimizedInput:
    """Normalize control characters and redact secrets/PII before AI processing or storage."""
    sanitized = "".join(ch for ch in raw_text if ch == "\n" or ch == "\t" or (ord(ch) >= 32 and ord(ch) != 127))
    sanitized = re.sub(r"\n{3,}", "\n\n", sanitized).strip()

    redacted_categories: list[str] = []

    def _track(category: str) -> None:
        if category not in redacted_categories:
            redacted_categories.append(category)

    if _SECRET_KEYWORD_BEFORE_VALUE.search(sanitized):
        sanitized = _SECRET_KEYWORD_BEFORE_VALUE.sub(r"\1\2[REDACTED_SECRET]", sanitized)
        _track("otp_or_pin")

    if _SECRET_VALUE_BEFORE_KEYWORD.search(sanitized):
        sanitized = _SECRET_VALUE_BEFORE_KEYWORD.sub(r"[REDACTED_SECRET]\2\3", sanitized)
        _track("otp_or_pin")

    if _ALNUM_KEYWORD_BEFORE_VALUE.search(sanitized):
        sanitized = _ALNUM_KEYWORD_BEFORE_VALUE.sub(r"\1\2[REDACTED_SECRET]", sanitized)
        _track("otp_or_pin")

    if _ALNUM_KEYWORD_AFTER_COLON.search(sanitized):
        sanitized = _ALNUM_KEYWORD_AFTER_COLON.sub(r"\1\2[REDACTED_SECRET]", sanitized)
        _track("otp_or_pin")

    if _ALNUM_VALUE_BEFORE_KEYWORD.search(sanitized):
        sanitized = _ALNUM_VALUE_BEFORE_KEYWORD.sub(r"[REDACTED_SECRET]\2\3", sanitized)
        _track("otp_or_pin")

    if _CODE_BEFORE_KEYWORD_PATTERN.search(sanitized):
        sanitized = _CODE_BEFORE_KEYWORD_PATTERN.sub(r"[REDACTED_SECRET]\2", sanitized)
        _track("otp_or_pin")

    if _QUERY_SECRET_PATTERN.search(sanitized):
        sanitized = _QUERY_SECRET_PATTERN.sub(r"\1[REDACTED_SECRET]", sanitized)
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


def sanitize_uploaded_image(
    raw_bytes: bytes,
    declared_mime: str | None = None,
    max_bytes: int = 4_194_304,
) -> SanitizedImage:
    """Decode, validate magic bytes/format, bound dimensions, and strip EXIF metadata."""
    if not raw_bytes:
        raise ImageValidationError(
            status_code=400,
            code="EMPTY_IMAGE",
            message="Uploaded screenshot file is empty.",
        )

    if len(raw_bytes) > max_bytes:
        raise ImageValidationError(
            status_code=413,
            code="IMAGE_TOO_LARGE",
            message=f"Screenshot exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).",
        )

    if declared_mime and declared_mime.lower() not in {"image/png", "image/jpeg", "image/jpg", "image/webp"}:
        raise ImageValidationError(
            status_code=415,
            code="UNSUPPORTED_IMAGE_MIME",
            message="Only PNG, JPEG, and WebP screenshots are supported.",
        )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            fmt = (probe.format or "").upper()
            probe.verify()
    except Image.DecompressionBombError as exc:
        raise ImageValidationError(
            status_code=413,
            code="IMAGE_DIMENSIONS_TOO_LARGE",
            message="Screenshot pixel dimensions exceed safe decoding limits.",
        ) from exc
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ImageValidationError(
            status_code=400,
            code="INVALID_IMAGE",
            message="Uploaded file could not be decoded as a valid PNG, JPEG, or WebP image.",
        ) from exc

    if fmt not in _ALLOWED_PIL_FORMATS:
        raise ImageValidationError(
            status_code=415,
            code="UNSUPPORTED_IMAGE_FORMAT",
            message=f"Decoded image format '{fmt or 'unknown'}' is not permitted. Use PNG, JPEG, or WebP.",
        )

    canonical_mime = _ALLOWED_PIL_FORMATS[fmt]

    with Image.open(io.BytesIO(raw_bytes)) as decoded:
        decoded.load()
        if max(decoded.size) > 2048:
            decoded.thumbnail((2048, 2048), Image.Resampling.LANCZOS)

        target_mode = "RGBA" if fmt in {"PNG", "WEBP"} and decoded.mode in {"RGBA", "LA", "P"} else "RGB"
        converted = decoded.convert(target_mode)
        # Copy pixel buffer into a fresh image to drop EXIF/XMP/ICC metadata completely
        clean_canvas = Image.frombytes(converted.mode, converted.size, converted.tobytes())

        out_buf = io.BytesIO()
        if fmt == "PNG":
            clean_canvas.save(out_buf, format="PNG", optimize=True)
        elif fmt == "WEBP":
            clean_canvas.save(out_buf, format="WEBP", quality=88)
        else:
            clean_canvas.save(out_buf, format="JPEG", quality=88)

        clean_bytes = out_buf.getvalue()
        width, height = clean_canvas.size

    digest = hashlib.sha256(clean_bytes).hexdigest()[:16]
    return SanitizedImage(
        clean_bytes=clean_bytes,
        mime_type=canonical_mime,
        width=width,
        height=height,
        sha256_prefix=digest,
    )
