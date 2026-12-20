# Paytm Trust OS

> **Independent hackathon prototype designed for the Paytm ecosystem.**  
> Not an official Paytm product, and not connected to live banking, UPI rails, NPCI, or production Paytm systems. All financial transactions and sandbox decisions are simulated (`Simulation — No real money will move`).

**Event:** Paytm Build for India AI Hackathon — Bengaluru, December 20, 2026  
**Theme:** Cross-Cutting Plays — *Trust as a Product Feature*  
**Core Thesis:** *Protect the decision, not just the transaction.*

---

## Product Architecture & Implemented Features

Paytm Trust OS separates **unstructured multimodal AI intent extraction** from **deterministic financial safety rules** so AI never silently overrides rule conflicts, and provider failures never fall back to fabricated safety results.

1. **Unified Cinematic Dashboard (`Dashboard`)**:
   - Opens immediately without login/registration barriers in a persistent dark-navy (`#060D1C`) and Paytm-cyan (`#00BAF2`) application shell with horizontal navigation (`Dashboard`, `Analyses`, `Intent Firewall`, `Evidence`, `Report Fraud`), notification bell beside the isolated session badge, and contextual guided tours.
   - Multi-scene animated hero backdrop paired with **5 interactive scrollable storytelling scenes**: dynamic **3D Particle Trust Shield (`ParticleShield3D` WebGL + Canvas 2D fallback)** with viewport exit/re-entry replay, Multimodal Intelligence convergence paths, Split Payment Intent Firewall preview, Interactive 6-node Evidence Graph, and Connected Trust Ecosystem hub.
   - Respects system `prefers-reduced-motion` and automatically pauses animations when the browser tab is hidden (`MotionContext.tsx`).
   - Live PostgreSQL-backed session telemetry strip (`Total Analyses`, `Flagged Cases`, `Intent Mismatches`, `Resolution Rate`).

2. **Multimodal Payment Checker (`Analyses`)**:
   - Supports **Message**, **Screenshot** (PNG/JPEG/WebP drag-drop, Pillow validation & EXIF stripping, synthetic confirmation gate), **Voice** (continuous browser `SpeechRecognition` with separate interim vs. finalized transcripts, ~5s silence auto-stop across natural pauses, manual stop, multi-session append, and editable text fallback), and **Manual Context** with automatic language handling (`auto` across English, Hindi, Hinglish, and Kannada).
   - Powered by backend-only Gemini inference (`gemini-3.5-flash-lite`) with strict Pydantic schema validation, pre-AI credential/PII scrubbing (`data_minimizer.py`), prompt-injection nonce delimiters, and transparent error/retry states.
   - **Clear Decision Authority Separation:** Standalone Gemini checks (`reconciliation = null`) are clearly labeled as **`Standalone AI Risk Assessment`** (`AI RISK SIGNAL: HIGH / REVIEW / UNCLEAR / NO RED FLAGS NOTED`, `verdict_label = null`, `assessment_authority = "ai_assessment"`), distinct from canonical deterministic **`SAFE` / `CAUTION` / `HOLD`** verdicts emitted only by the Payment Intent Firewall.

3. **Payment Intent Firewall & Interactive UPI Sandbox (`Intent Firewall`)**:
   - Independent deterministic `Decimal`/integer-paise reconciliation engine (`reconciliation_engine.py`) comparing expected money direction, amount, and recipient against proposed flows (`qr_scan`, `pay_intent`, `collect_request`, `mandate`).
   - Covers both core hackathon scenarios:
     - **Pay-to-receive scams:** Expecting incoming funds while a QR code or payment link attempts an outgoing debit (`DIRECTION_MISMATCH` -> `HOLD`).
     - **Manipulated authorized payments:** Digital arrest coercion, police/support impersonation, verification transfers, and semantically varied investment/trading return traps to personal handles (`MANIPULATION_PRESSURE_SIGNAL` -> `HOLD`), while protecting legitimate merchant, SIP/FD/PPF, and educational contexts from false warnings.
   - Deterministic findings cannot be overridden by AI inference. Interactive UPI sandbox (`Pause & Verify`, `Cancel Payment`, `Proceed (Simulated)`) logs decisions into PostgreSQL.

4. **TrustBot Assistant & Guided Tours (`TrustBotWidget` + `TourProvider`)**:
   - Enlarged text-free dark-navy circular avatar (`112×112` desktop / `96×96` tablet / `88×88` mobile) paired with a clean light-themed chat drawer (`#FFFFFF` / `#F5F7FA` / `#002970` / `#00BAF2`), natural blinking, cursor-tracking eyes, idle breathing, dynamic safety states, `Take a Tour`, `Check a Payment`, `Understand a Warning`, explicit first-use consent, and continuous mic input.
   - Context-aware **Tour Invitation** (`Not Now | Start Tour`) pops up above TrustBot with a spring entrance, auto-dismisses after 8 seconds of inactivity without interrupting active tours, and resets cleanly per workspace entry.
   - Note: The earlier standalone `Check Link` UI tab was removed from the frontend interface.

5. **Evidence Intelligence, Notification Bell Alerts & 3-Step Report Fraud**:
   - **Evidence:** Interactive 6-node SVG relationship graph with pan/zoom, accessible List View toggle, user detail confirmations, and redacted JSON exports.
   - **Alerts:** Generated from real session discrepancies with deduplication, severity filters, unread count badge on the top-right notification bell, and full review status persistence across reloads.
   - **Report Fraud (`ResolutionWorkspace`):** Streamlined 3-step workflow backed by PostgreSQL Stage 1–5 persistence and IDOR protection: (1) choose an available session check or enter real transaction details manually (plus immediate `1930` / bank / Paytm / `cybercrime.gov.in` urgent banner if money already left), (2) describe what happened via text or continuous voice across categories including **Accidental transfer** (neutral mistaken-transfer drafting without false fraud allegations), and (3) generate an AI-assisted complaint email (`POST /api/v1/resolutions/prepare-email`) with `[INSERT ...]` placeholders for unknown fields, edit/copy/export (`trust-os-resolution-<id>.json`), follow verified official reporting steps, and track local case status.

---

## AI Reliability & Provider Failure Handling

Trust OS configures Gemini strictly on the backend (`GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `AI_TIMEOUT_SECONDS=25.0`). There is **no silent fallback to fake heuristic verdicts or hardcoded AI responses**:
- Missing credentials return `503 AI_PROVIDER_NOT_CONFIGURED`.
- Timeouts return `504 AI_TIMEOUT` / `AI_PROVIDER_TIMEOUT`.
- Daily quota exhaustion (`HTTP 429`) is classified immediately via `classify_gemini_api_error(...)` -> `429 AI_QUOTA_EXHAUSTED` on the first attempt with zero wasted retries, while transient `503` / short `429` throttling performs at most one bounded retry before surfacing `503 AI_PROVIDER_UNAVAILABLE`.
- Empty, schema-invalid, or dropped upstream responses surface typed `502` errors (`AI_EMPTY_RESPONSE`, `AI_INVALID_STRUCTURED_OUTPUT`, `AI_UPSTREAM_ERROR`) and preserve all user-entered form inputs without creating duplicate or stale drafts.

---

## Local Development & Deployment

### Prerequisites
- Node.js `20+` & npm
- Python `3.12+` (verified on Python `3.14.7`)
- PostgreSQL `15+` running locally (`paytm_trust_os` and `paytm_trust_os_test`)

### Local Startup Commands (Isolated Ports `8011` / `5179`)
```bash
# 1. Create databases (once)
createdb paytm_trust_os
createdb paytm_trust_os_test

# 2. Backend setup & Alembic migrations
cd backend
cp .env.example .env
# Edit backend/.env to set DATABASE_URL, TEST_DATABASE_URL, and GEMINI_API_KEY
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8011

# 3. Frontend (new terminal)
cd frontend
cp .env.example .env
npm install
VITE_API_PROXY_TARGET=http://127.0.0.1:8011 npm run dev -- --port 5179 --strictPort
```
Open `http://127.0.0.1:5179`. Backend health check: `http://127.0.0.1:8011/api/v1/health`.

### Deployment Architecture
- **Frontend (Vercel — [`frontend/vercel.json`](frontend/vercel.json)):** Static Vite build (`npm run build` -> `dist/`) with `/api/:path*` rewrite proxying requests cleanly to the Render backend (`https://paytm-trust-os.onrender.com/api/:path*`) and SPA fallback rewrite to `/index.html`.
- **Backend & PostgreSQL (Render — [`render.yaml`](render.yaml)):** Python web service under `backend/` running `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT` with PostgreSQL managed database (`paytm-trust-os-db`), `SESSION_COOKIE_SECURE=true`, `SESSION_COOKIE_SAMESITE=none`, and `/api/v1/health` readiness check.

---

## Verified Test Results (Current Release Polish)

- **Backend (`ruff format --check app tests`, `ruff check app tests`, `alembic current`, `TEST_DATABASE_URL=... pytest -q`):**
  - `47` files formatted, `0` Ruff lint errors, Alembic at `4b8f19c2a011 (head)`.
  - **`186 / 186` Pytest tests passed in `0.68s`** (deterministic firewall, investment manipulation variants, accidental transfers, database isolation, PII redaction, mocked Gemini failures/quotas/retries, TrustBot safety invariants, Stage 1–5 resolutions, and email drafting).
- **Frontend (`npm test`, `npm run lint`, `npm run build`):**
  - **`10 / 10` Vitest files (`20 / 20` tests) passed in `1.92s`** (including standalone AI vs. deterministic verdict labels, 3-step Report Fraud, continuous voice capture, 8s tour auto-dismiss, and light TrustBot drawer).
  - `0` ESLint errors; TypeScript (`tsc -b`) + Vite build succeeded in `189ms` (`index` `483.99 kB` / `161.93 kB` gzip; lazy workspace chunks `8.90–421.83 kB`).
- **Playwright Browser Smoke (`e2e/trustbot-layout.spec.ts`, `e2e/usability-and-tours.spec.ts`):** Mocked zero-quota browser verification of light TrustBot panel, 112px avatar + tour invitation, simplified voice workspace, standalone AI assessment vs. Intent Firewall verdict, and `390×844` mobile responsiveness.
- **Earlier Historical Live Benchmark (110 synthetic scenarios on `gemini-3.5-flash-lite`):** Documented in [`docs/AI_EVALUATION_REPORT.md`](docs/AI_EVALUATION_REPORT.md) (`100%` valid JSON, `0` errors); not re-run in this pre-hackathon cycle to preserve live API quota.

---

## Known Limitations
- **Simulated Payments Only:** No NPCI, bank, or live Paytm transaction API integration; `Safe (limited check)` never verifies legal recipient identity or guarantees financial safety.
- **Browser Speech Capture:** Continuous voice capture relies on browser `SpeechRecognition` (Chromium/Safari); unsupported browsers provide an editable text fallback without fake transcription.
- **Manual Grievance Submission:** Report Fraud prepares, copies, and exports local drafts cleanly (`trust-os-resolution-*.json`), but never sends emails or files official complaints (`1930` / `cybercrime.gov.in`) automatically.

---

## Additional Documentation
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/AI_EVALUATION_REPORT.md`](docs/AI_EVALUATION_REPORT.md)
- [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md)
- [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md)
- [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md)
