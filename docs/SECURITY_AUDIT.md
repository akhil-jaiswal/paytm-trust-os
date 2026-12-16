# Security & Privacy Audit — Paytm Trust OS (MASTER FINAL)

## 1. Credential & Repository Secret Hygiene
- **Backend-Only Secrets:** `GEMINI_API_KEY` and optional `WEB_RISK_API_KEY` live exclusively in untracked `backend/.env` (development) or Render Secret environment variables (production). No Vite `VITE_*` frontend variables ever reference API keys or secrets.
- **Git & Artifact Inspection:** `git ls-files` confirmed zero tracked `.env`, `.pem`, `.key`, or credential files. `git log -p -S "AIzaSy" --all` matched only the synthetic dummy pattern (`test_log_redaction_strips_api_keys_and_bearer_tokens`) inside `backend/tests/test_data_minimizer.py`.
- **Log Redaction (`app/core/logging.py`):** Configured log filter masks API keys (`AIzaSy...` -> `[REDACTED_API_KEY]`) and `Bearer` secrets before stdout emission.

## 2. Session Isolation, Cookie Hardening & IDOR Prevention
- **Anonymous Isolation (`app/api/deps.py`):** Every visitor receives an independent 32-byte `secrets.token_urlsafe(32)` token; PostgreSQL stores only its SHA-256 digest (`workspace_sessions.session_token_hash`) paired with a public `DEMO-XXXX` code. Cross-session isolation was verified both in backend integration tests (`pytest`) and live dual-context Playwright tests (`browser.newContext()`).
- **Cookie Security & TTL Enforcement (Fixed in MASTER FINAL):**
  - Cookie is `HttpOnly`, expires alongside DB `session_ttl_hours` (72h default), and automatically switches `SameSite=None` when `SESSION_COOKIE_SECURE=true` (`app/api/deps.py`, `render.yaml`) so split Vercel + Render HTTPS origins preserve cookie auth without CSRF exposure from permissive CORS.
  - `CORS_ORIGINS` validator forbids wildcard `"*"` whenever credentials are enabled (`app/core/config.py`).
- **IDOR Fix in Resolution Workflow (`app/api/routes_resolutions.py`, Fixed in MASTER FINAL):** Added explicit `session_id` ownership verification when linking `analysis_id` or `reconciliation_id` to a new Resolution case (`404` if linked record belongs to another session), plus added `DELETE /api/v1/resolutions/{resolution_id}` scoped strictly to `session.id`.

## 3. SSRF-Safe Suspicious Link Inspection (`app/services/url_inspector.py`)
- **Zero Automatic Fetching:** Neither the backend nor the frontend ever requests, resolves DNS for, or renders submitted URLs.
- **Scheme & Network Blocks:** Explicitly rejects `javascript:`, `file:`, `data:`, `vbscript:`, `localhost`, `.local`, loopback (`127.*`), IPv6 link-local/ULA, cloud-metadata (`169.254.*`), and RFC1918 private subnets (`10.*`, `172.16-31.*`, `192.168.*`).
- **Sensitive Query Redaction & Anti-Phishing Signals:** Query parameter values matching `otp`, `pin`, `token`, `key`, `secret`, `password`, `auth`, `session` are rewritten as `REDACTED` before display or Gemini inspection. URLs rendered in the UI are plain monospace text (`Parsed Domain (non-clickable)`), never `<a href>` links.

## 4. Prompt-Injection Resistance, Input Validation & Data Minimization
- **Untrusted Evidence Framing (`app/services/ai_provider.py`, `trustbot_service.py`):** User messages, pasted screenshots, and URL strings are wrapped in randomized per-request XML nonce delimiters (`<untrusted_user_message_<hex>>`, `<untrusted_url_data_<hex>>`) with explicit system instructions forbidding role override or credential collection. Verified against injected text/image banners in both `pytest`, live Playwright/smoke tests, and `held_out_dataset.json`.
- **Upload & Body Limits (`app/core/security.py`):** `RequestSizeLimitMiddleware` rejects oversized JSON (`>256 KB`) and multipart uploads (`>5 MB`) with HTTP `413`. Image uploads validate magic bytes/MIME (`PNG`, `JPEG`, `WebP`), decode with Pillow decompression-bomb guards, strip EXIF/metadata (`<=1600px`), and discard image bytes immediately after AI inference (only `image_sha256` & `image_mime_type` are stored if consent is checked).
- **Rate Limiting & Cache Headers (`app/core/security.py`, Refined in MASTER FINAL):**
  - Sliding-window rate limiter prunes stale buckets (>2048 keys), keeps strict `ai_rate_limit_per_minute=15` on Gemini routes (`/analyses`, `/analyses/multimodal`, `/trustbot/*`), and sets general session CRUD/read capacity to `240/min` (fixed from `60/min` after Playwright surfaced legitimate multi-workspace navigation bursts tripping 429).
  - `/api/*` responses include `Cache-Control: no-store` and `Pragma: no-cache`.

## 5. Dependency Vulnerability Check
- **Frontend (`npm audit --omit=dev`):** Executed during MASTER FINAL — **`0` known vulnerabilities** in production dependencies.
- **Security Test Coverage (`pytest` + Playwright):** Covered invalid MIME/empty upload (`400`), oversized payload (`413`), missing AI consent (`400`), cross-session data access (`404`/`0` records), unconfigured Web Risk fallback (`unavailable` never `green`), and zero leaked credentials.
