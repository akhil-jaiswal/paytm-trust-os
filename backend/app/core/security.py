"""Security primitives: anonymous session tokens, rate limiting, and size limits."""

import hashlib
import secrets
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response


def generate_session_token() -> str:
    """Generate a high-entropy opaque session secret."""
    return secrets.token_urlsafe(32)


def generate_workspace_code() -> str:
    """Generate a non-sensitive short public identifier for the anonymous workspace."""
    return f"DEMO-{secrets.token_hex(2).upper()}"


def hash_session_token(token: str) -> str:
    """Hash opaque session token with SHA-256 before database storage."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window per-key rate limiter."""

    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window_seconds: int = 60) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if len(self._buckets) > 2048:
                stale = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
                for stale_key in stale:
                    del self._buckets[stale_key]
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(bucket[0] + window_seconds - now) + 1)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail={
                        "code": "RATE_LIMIT_EXCEEDED",
                        "message": "Too many requests in this workspace window. Please wait briefly.",
                        "retry_after_seconds": retry_after,
                    },
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


class RequestSizeLimitMiddleware(BaseHTTPMiddleware):
    """Enforce request body size limits separately for JSON vs multipart screenshot uploads."""

    def __init__(
        self,
        app,  # type: ignore[no-untyped-def]
        max_bytes: int,
        max_multipart_bytes: int = 5_242_880,
    ) -> None:
        super().__init__(app)
        self.max_bytes = max_bytes
        self.max_multipart_bytes = max_multipart_bytes

    def _effective_limit(self, request: Request) -> int:
        content_type = (request.headers.get("content-type") or "").lower()
        if request.url.path.startswith("/api/v1/analyses/multimodal") and "multipart/form-data" in content_type:
            return self.max_multipart_bytes
        return self.max_bytes

    async def dispatch(self, request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        limit = self._effective_limit(request)
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                if int(content_length) > limit:
                    return JSONResponse(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        content={
                            "error": {
                                "code": "PAYLOAD_TOO_LARGE",
                                "message": f"Request exceeds maximum allowed size ({limit} bytes).",
                            }
                        },
                    )
            except ValueError:
                return JSONResponse(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    content={
                        "error": {
                            "code": "INVALID_CONTENT_LENGTH",
                            "message": "Invalid Content-Length header.",
                        }
                    },
                )

        if request.method in {"POST", "PUT", "PATCH"}:
            body = await request.body()
            if len(body) > limit:
                return JSONResponse(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    content={
                        "error": {
                            "code": "PAYLOAD_TOO_LARGE",
                            "message": f"Request exceeds maximum allowed size ({limit} bytes).",
                        }
                    },
                )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response
