# Security & Privacy Controls — Paytm Trust OS

1. **Backend-Only AI Credentials:** `GEMINI_API_KEY` is loaded solely in backend configuration (`pydantic-settings`) and never exposed to client bundles or browser storage.
2. **Anonymous Session Isolation:** Every visitor receives a high-entropy random token (`secrets.token_urlsafe(32)`) stored in an `HttpOnly`, `SameSite=Lax` cookie. The database stores only its SHA-256 digest. All reads, updates, exports, and deletes filter strictly by `session_id`.
3. **No Banking Credentials Collected:** The application never requests or stores UPI PINs, OTPs, CVVs, or banking passwords. Any accidental credential-like patterns in pasted messages are redacted before AI analysis, storage, and logging.
4. **Prompt Injection Defense:** User-submitted text is wrapped inside per-request random nonce XML-like tags (`<untrusted_evidence_<nonce>>`) alongside explicit system instructions prohibiting instruction execution from evidence blocks.
5. **Consent & Retention Controls:** AI invocation requires explicit `consent_ai`. Saving records to the session requires `consent_persist`. Users can delete individual analyses, clear all session data, or rotate to a new isolated session from the Workspace menu.
6. **Abuse & Transport Controls:** Request size cap middleware (`413 Payload Too Large`), sliding-window per-session rate limiting (`429 Too Many Requests`), strict CORS origin list (no wildcard with credentials), and security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
7. **Redacted Logging:** `SensitiveDataFilter` scrubs API keys (`AIza...`), bearer tokens, session cookies, card digits, and OTP/PIN tokens from application logs.
