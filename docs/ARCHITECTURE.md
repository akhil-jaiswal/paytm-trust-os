# Architecture Overview — Paytm Trust OS (MASTER FINAL)

## 1. Unified Application & Scrollable Cinematic Experience
- Single unified React 19 + TypeScript + Vite SPA serving the dark-navy (`#060D1C`) cinematic hero immediately on load without login screens, registration walls, or separate admin portals.
- Extending below the first-screen hero, the Dashboard flows into five interactive viewport-replaying sections:
  1. **Section 01 — The Intelligence Behind Trust**: Three.js WebGL 3D volumetric particle Trust OS shield (`ParticleShield3D`, with automatic Canvas 2D fallback when WebGL is unavailable) assembling from scattered 3D depth on viewport entry and resetting on exit.
  2. **Section 02 — Multimodal Intelligence**: Interactive stream convergence paths linking Messages, Screenshots, Voice, and Financial Context to the AI Core.
  3. **Section 03 — Payment Intent Firewall**: Interactive split-screen demo wired to stateless `POST /api/v1/reconciliations/evaluate` with row-level conflict highlights.
  4. **Section 04 — Evidence Intelligence**: Interactive 6-node SVG relationship graph (`EvidenceGraph`: Submitted Evidence -> Extracted Context -> Customer Intent -> Proposed Transaction -> Discrepancies -> Verification Guidance) with zoom, pan, and accessible List View toggle.
  5. **Section 05 — Trust Across Every Decision**: Interactive 5-node orbital navigation ecosystem with SVG spoke pulses.
- Lazy-loaded feature workspaces (`AnalysesWorkspace`, `IntentFirewallWorkspace`, `EvidenceWorkspace`, `AlertsWorkspace`, `ResolutionWorkspace`) plus dynamic `import('three')` code-splitting keep the initial entry bundle compact. Motion governance (`MotionSettingsProvider`) synchronizes the global Motion Pause/Resume button, `prefers-reduced-motion`, and background-tab `visibilitychange` pausing alongside hash-based Back/Forward workspace routing.

## 2. TrustBot AI Financial Guardian & SSRF-Safe Link Inspector
- **Floating Interactive Assistant (`TrustBotWidget` + `TrustBotAvatar`)**: Available globally in the bottom-right viewport across Dashboard and all five workspaces without obstructing controls (`pb-20` workspace clearance). Features cursor-tracking expressive eyes, natural blinking, speaking mouth sync, and six semantic states:
  - **Cyan** (`Ready to assist`) — idle standby
  - **Blue** (`Analysing your request`) — active inference
  - **Green** (`No known risk detected`) — clean heuristic/AI result with explicit independent-verification caveat
  - **Amber** (`Verification recommended`) — partial context, unverified URL reputation, or sandbox verification pause
  - **Red** (`Potential danger detected`) — high-risk discrepancy, suspicious link indicators, or social-engineering markers
  - **Grey** (`Unable to verify`) — provider unavailability (`503`/timeout/missing credentials)
- **URL Safety Engine (`app/services/url_inspector.py` + `POST /api/v1/trustbot/url-check`)**:
  - Never fetches or follows submitted URLs.
  - Blocks `javascript:`, `file:`, `localhost`, loopback (`127.*`), link-local/cloud-metadata (`169.254.*`), and RFC1918 private networks (`10.*`, `172.16-31.*`, `192.168.*`).
  - Redacts sensitive query parameters (`otp`, `pin`, `token`, `key`, etc.), detects Punycode (`xn--`), `@` userinfo tricks, HTTP transport, URL shorteners, and brand-impersonation tokens.
  - Supports optional Google Web Risk lookup via `WEB_RISK_API_KEY`; returns `"Reputation verification unavailable"` (`status: unavailable`) and never maps unverified public links to green when no reputation provider is configured.
- **Contextual Chat (`app/services/trustbot_service.py` + `POST /api/v1/trustbot/chat`)**:
  - Reuses configured Gemini model (`gemini-3.5-flash-lite`) with bounded exponential retries (`429`/`503`/timeout), nonce-delimited prompt-injection framing, minimized session context (opt-in), stripped clickable links, and server-side safety-state caps.

## 3. Backend Service Modularity & Persistence
- `app/core/config.py` & `security.py`: Validated `pydantic-settings`, per-endpoint body caps (`256 KB` JSON / `5 MB` multipart), sliding-window rate limits (`240/min` general session reads/CRUD, `15/min` AI endpoints), `Cache-Control: no-store` on `/api/*`, and security response headers.
- `app/api/deps.py`: HttpOnly anonymous session isolation (`DEMO-XXXX`), DB-enforced `session_ttl_hours` expiration, and production cross-origin `SameSite=None; Secure` support.
- `app/services/data_minimizer.py`: Regex credential/PII scrubbing (`OTP`, `UPI PIN`, `Aadhaar`, `PAN`, URL query tokens) + Pillow EXIF/bomb-safe image decoding (`max_image_upload_bytes = 4 MB`).
- `app/services/ai_provider.py`: Configurable `GeminiProvider` (`gemini-3.5-flash-lite`), bounded transient retries, timeouts (`25s`), token accounting, and Pydantic structured output validation.
- `app/services/reconciliation_engine.py`: Deterministic decimal/integer-paise reconciliation completely independent of AI output (`Collect`/Mandate vs incoming refund, amount mismatches, payee mismatches, consumer-handle vs institution claims, missing verification).
- **PostgreSQL Schema (`app/models/trust.py`, Alembic head `32608574fb2a`)**: Tables `workspace_sessions`, `analyses`, `reconciliations`, `risk_alerts` (with unreviewed deduplication), and `resolutions` (with session-ownership validation and `DELETE` support).
