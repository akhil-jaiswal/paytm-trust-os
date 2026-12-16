"""SSRF-safe URL extraction, lexical phishing indicator engine, and optional Web Risk lookup."""

import ipaddress
import re
from dataclasses import dataclass
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

from app.core.config import Settings
from app.schemas.trust import AlertSeverity, UrlIndicator

URL_SAFETY_CAVEAT = (
    "Simulation & static indicator check only — never auto-opens submitted URLs. "
    "No known risk detected does not guarantee a link, merchant, or payment is safe."
)

_URL_EXTRACT_RE = re.compile(
    r"(?:https?://|www\.)[^\s<>\"'()\[\]{}]+",
    re.IGNORECASE,
)

_SENSITIVE_QUERY_KEYS = {
    "token",
    "otp",
    "pin",
    "mpin",
    "upi_pin",
    "key",
    "api_key",
    "secret",
    "password",
    "passcode",
    "auth",
    "session",
    "code",
}

_URL_SHORTENERS = {
    "bit.ly",
    "tinyurl.com",
    "t.co",
    "is.gd",
    "goo.gl",
    "ow.ly",
    "rb.gy",
    "cutt.ly",
    "shorturl.at",
    "tiny.cc",
    "rebrand.ly",
}

_OFFICIAL_PAYMENT_SUFFIXES = (
    "paytm.com",
    "paytm.in",
    "npci.org.in",
    "bhimupi.org.in",
    "rbi.org.in",
    "onlinesbi.sbi",
    "hdfcbank.com",
    "icicibank.com",
    "axisbank.com",
    "cybercrime.gov.in",
)

_BRAND_IMPERSONATION_TOKENS = (
    "paytm",
    "upi",
    "kyc",
    "refund",
    "cashback",
    "npci",
    "bhim",
    "rbi",
    "sbi",
    "hdfc",
    "icici",
    "verify",
    "support",
    "helpdesk",
    "reward",
    "lottery",
)


@dataclass(frozen=True)
class ParsedUrlInspection:
    """Result of offline SSRF & lexical inspection without connecting to target hosts."""

    redacted_url: str
    scheme: str
    domain: str
    ssrf_blocked: bool
    indicators: list[UrlIndicator]
    has_strong_suspicion: bool
    is_shortener: bool


@dataclass(frozen=True)
class ReputationResult:
    """Optional external URL reputation provider lookup output."""

    status: str  # "clean" | "malicious" | "unavailable"
    provider: str
    message: str


def extract_urls_from_text(text: str, max_urls: int = 5) -> list[str]:
    """Extract and query-redact unique URLs from untrusted evidence text."""
    seen: list[str] = []
    for raw in _URL_EXTRACT_RE.findall(text or ""):
        cleaned = raw.rstrip(".,;:!?)")
        parsed = parse_and_inspect_url(cleaned)
        if parsed.redacted_url and parsed.redacted_url not in seen:
            seen.append(parsed.redacted_url)
            if len(seen) >= max_urls:
                break
    return seen


def _is_official_domain(host: str) -> bool:
    return any(host == suffix or host.endswith(f".{suffix}") for suffix in _OFFICIAL_PAYMENT_SUFFIXES)


def _is_private_or_internal_host(host: str) -> bool:
    if not host:
        return True
    lower = host.lower().strip("[]")
    if lower in {"localhost", "localhost.localdomain", "metadata.google.internal"}:
        return True
    if lower.endswith((".local", ".internal", ".localhost")):
        return True
    try:
        ip_obj = ipaddress.ip_address(lower)
        return (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_reserved
            or ip_obj.is_multicast
            or ip_obj.is_unspecified
        )
    except ValueError:
        return False


def parse_and_inspect_url(raw_url: str) -> ParsedUrlInspection:
    """Safely parse URL strings without opening connections, checking SSRF & phishing indicators."""
    candidate = (raw_url or "").strip()
    if candidate.lower().startswith("www."):
        candidate = f"https://{candidate}"

    parsed = urlsplit(candidate)
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").lower()
    indicators: list[UrlIndicator] = []
    ssrf_blocked = False
    is_shortener = False

    def _add(code: str, severity: AlertSeverity, title: str, explanation: str) -> None:
        indicators.append(UrlIndicator(code=code, severity=severity, title=title, explanation=explanation))

    if scheme not in {"http", "https"}:
        ssrf_blocked = True
        _add(
            "UNSAFE_OR_UNSUPPORTED_SCHEME",
            "high",
            "Blocked non-HTTP/HTTPS scheme",
            f"Scheme '{scheme or 'empty'}' is blocked to prevent script execution or local file/network probing.",
        )

    if _is_private_or_internal_host(host):
        ssrf_blocked = True
        _add(
            "SSRF_INTERNAL_HOST_BLOCKED",
            "high",
            "Internal, loopback, or private host blocked",
            "Links pointing to localhost, internal networks, private IPs, or metadata endpoints are blocked.",
        )

    if parsed.username or parsed.password or "@" in (parsed.netloc or ""):
        _add(
            "USERINFO_AT_TRICK",
            "high",
            "Embedded credentials or '@' redirection trick",
            (
                "URL contains '@' inside its authority component, a common technique "
                "to disguise the true destination host."
            ),
        )

    if scheme == "http" and not ssrf_blocked:
        _add(
            "INSECURE_HTTP_SCHEME",
            "medium",
            "Unencrypted HTTP link",
            "URL uses plain HTTP instead of HTTPS. Official payment portals require HTTPS.",
        )

    if "xn--" in host:
        _add(
            "IDN_PUNYCODE_AMBIGUITY",
            "high",
            "Internationalized Punycode domain (xn--)",
            (
                "Punycode domain encoding can imitate familiar Latin characters; "
                "verify exact domain spelling carefully."
            ),
        )

    if any(host == short or host.endswith(f".{short}") for short in _URL_SHORTENERS):
        is_shortener = True
        _add(
            "URL_SHORTENER_UNCERTAINTY",
            "medium",
            "Shortened URL hides final destination",
            (
                "URL shorteners mask the true destination domain until opened. "
                "Avoid opening financial links from shortened URLs."
            ),
        )

    if host and not ssrf_blocked and not _is_official_domain(host):
        host_and_path = f"{host} {parsed.path.lower()}"
        matched_tokens = [tok for tok in _BRAND_IMPERSONATION_TOKENS if tok in host_and_path]
        if matched_tokens:
            _add(
                "POTENTIAL_BRAND_IMPERSONATION",
                "high" if any(t in {"paytm", "npci", "rbi", "upi", "kyc"} for t in matched_tokens) else "medium",
                "Financial/brand keywords on unofficial domain",
                (
                    f"Domain '{host}' uses financial keywords ({', '.join(matched_tokens[:3])}) "
                    "outside curated official domains. Lexical overlap suggests verification before trusting."
                ),
            )

    if host.count(".") >= 4 and not _is_official_domain(host):
        _add(
            "EXCESSIVE_SUBDOMAINS",
            "medium",
            "Deep subdomain nesting",
            f"Hostname '{host}' contains many subdomain segments often used to mimic trusted sites.",
        )

    if len(re.findall(r"%[0-9a-fA-F]{2}", candidate)) >= 3:
        _add(
            "UNUSUAL_URL_ENCODING",
            "medium",
            "Heavy percent-encoding in URL",
            "Multiple percent-encoded characters can obfuscate query parameters or redirect paths.",
        )

    # Redact sensitive query parameter values before persistence or AI context
    redacted_query = parsed.query
    if parsed.query:
        pairs = parse_qsl(parsed.query, keep_blank_values=True)
        clean_pairs = [(k, "REDACTED" if k.lower() in _SENSITIVE_QUERY_KEYS else v) for k, v in pairs]
        redacted_query = urlencode(clean_pairs)

    redacted_netloc = host
    if parsed.port and scheme in {"http", "https"}:
        redacted_netloc = f"{host}:{parsed.port}"
    redacted_url = urlunsplit((scheme or "invalid", redacted_netloc, parsed.path or "", redacted_query, ""))

    strong_count = sum(1 for ind in indicators if ind.severity == "high")
    has_strong = ssrf_blocked or strong_count >= 1 or len(indicators) >= 2

    return ParsedUrlInspection(
        redacted_url=redacted_url,
        scheme=scheme or "unknown",
        domain=host or "invalid-host",
        ssrf_blocked=ssrf_blocked,
        indicators=indicators,
        has_strong_suspicion=has_strong,
        is_shortener=is_shortener,
    )


async def check_url_reputation(
    *,
    clean_url: str,
    ssrf_blocked: bool,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> ReputationResult:
    """Query optional Google Web Risk API when configured; never fabricate clean/safe results."""
    if ssrf_blocked:
        return ReputationResult(
            status="unavailable",
            provider="ssrf_guard",
            message="External reputation lookup skipped for blocked internal/unsafe URL target.",
        )

    if not settings.web_risk_api_key:
        return ReputationResult(
            status="unavailable",
            provider="unconfigured",
            message="Reputation verification unavailable.",
        )

    endpoint = "https://webrisk.googleapis.com/v1/uris:search"
    params = [
        ("key", settings.web_risk_api_key),
        ("uri", clean_url),
        ("threatTypes", "MALWARE"),
        ("threatTypes", "SOCIAL_ENGINEERING"),
        ("threatTypes", "UNWANTED_SOFTWARE"),
    ]
    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=5.0)
    try:
        resp = await client.get(endpoint, params=params)
        if resp.status_code != 200:
            return ReputationResult(
                status="unavailable",
                provider="google_web_risk",
                message="Reputation verification unavailable (external lookup returned an error).",
            )
        data = resp.json()
        if isinstance(data, dict) and data.get("threat"):
            threat_types = ", ".join(data["threat"].get("threatTypes", ["THREAT"]))
            return ReputationResult(
                status="malicious",
                provider="google_web_risk",
                message=f"Google Web Risk flagged URI threat categories: {threat_types}.",
            )
        return ReputationResult(
            status="clean",
            provider="google_web_risk",
            message="Google Web Risk lookup reported no active threat entry at query time.",
        )
    except (httpx.HTTPError, ValueError):
        return ReputationResult(
            status="unavailable",
            provider="google_web_risk",
            message="Reputation verification unavailable (external lookup failed or timed out).",
        )
    finally:
        if owns_client:
            await client.aclose()
