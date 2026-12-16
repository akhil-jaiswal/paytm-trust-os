# Paytm Trust OS

> **Independent hackathon prototype designed for the Paytm ecosystem.**  
> Not an official Paytm product, and not connected to live banking, UPI rails, NPCI, or production Paytm systems. All financial transactions are simulated (`Simulation — No real money will move`).

**Event:** Paytm Build for India AI Hackathon — Bengaluru, December 20, 2026  
**Theme:** Cross-Cutting Plays — *Trust as a Product Feature*  
**Core Thesis:** *Protect the decision, not just the transaction.*

---

## Implemented Architecture & Features (MASTER FINAL)

1. **Unified Cinematic Dashboard (`Dashboard`)**:
   - Opens immediately without login/registration barriers in a persistent dark-navy (`#060D1C`) and Paytm-cyan (`#00BAF2`) application shell.
   - Multi-scene animated hero backdrop paired with **5 interactive scrollable storytelling scenes**: animated **3D Particle Trust Shield (`ParticleShield3D` WebGL + Canvas 2D fallback)** with viewport exit/re-entry replay, Multimodal Intelligence convergence paths, Split Payment Intent Firewall preview, Interactive 6-node Evidence Graph, and Connected Trust Ecosystem orbital hub.
   - Global **Motion Pause/Resume** toggle (`data-animations-paused`), `prefers-reduced-motion` support, and automatic background-tab pause.
   - Live PostgreSQL-backed telemetry strip (`Total Analyses`, `Flagged Cases`, `Intent Mismatches`, `Resolution Rate`).

2. **Multimodal AI Scanner (`Analyses`)**:
   - Supports **Messages**, **Screenshots** (PNG/JPEG/WebP drag-drop, Pillow validation & EXIF stripping, synthetic confirmation gate), **Voice** (Web Speech API where supported with editable transcript + text fallback), and **Manual Context** across English, Hindi, Hinglish, and Kannada.
   - Powered by configurable Gemini provider (`gemini-3.5-flash-lite`) with structured Pydantic validation, pre-AI credential/PII scrubbing (`data_minimizer.py`), prompt-injection nonce delimiters, extracted URL badges, and transparent error/retry states.

3. **Payment Intent Firewall & Interactive UPI Sandbox (`Intent Firewall`)**:
   - Independent deterministic `Decimal`/integer-paise reconciliation engine comparing expected direction/amount/recipient against proposed UPI flows (`pay_intent`, `collect_request`, `qr_scan`, `mandate`).
   - Deterministic findings cannot be overridden by AI inference. Interactive UPI sandbox (`Pause & Verify`, `Cancel Payment`, `Proceed (Simulated)`) logs decisions into the isolated session.

4. **TrustBot — Real-Time AI Financial Guardian (`TrustBotWidget` + `TrustBotAvatar`)**:
   - Global bottom-right assistant with animated cursor-tracking eyes, natural blinking, speaking sync, expand/minimise/close/mute/notification/clear controls, voice mic + Web Speech TTS, and 6 dynamic safety states (`Cyan`, `Blue`, `Green`, `Amber`, `Red`, `Grey`).
   - **Contextual Gemini Chat (`POST /api/v1/trustbot/chat`)** grounded in opt-in minimized session state.
   - **SSRF-Safe Suspicious Link Inspector (`POST /api/v1/trustbot/url-check`)**: Never fetches or renders clickable URLs; blocks `localhost`/`127.*`/`169.254.*`/RFC1918/`javascript:`/`file:`; redacts query secrets (`otp`, `pin`, `token`, `key`); supports optional Google Web Risk lookup via `WEB_RISK_API_KEY` (honestly reports `"Reputation verification unavailable"` and never awards Green without verified safety).

5. **Evidence Intelligence, Real Alerts & Local Resolution**:
   - **Evidence:** Interactive 6-node SVG relationship graph with pan/zoom, accessible List View toggle, user detail confirmations, and redacted JSON exports.
   - **Alerts:** Generated strictly from real session discrepancies with unreviewed deduplication, severity filters, notification badge counter, and PostgreSQL persistence across reloads.
   - **Resolution:** 5-stage animated case journey with cross-session IDOR guards, user-editable redacted complaint drafts, official India reporting channels (`1930` & `cybercrime.gov.in`), redacted exports, and single-case deletion.

---

## Local Development Setup

### Prerequisites
- Node.js `20+` & npm
- Python `3.12+` (verified on Python `3.14.7`)
- PostgreSQL `15+` running locally (verified on PostgreSQL `17`, databases `paytm_trust_os` and `paytm_trust_os_test`)

### Exact Startup Commands (Isolated Ports `8011` / `5179`)
```bash
# 1. Create databases (once)
createdb paytm_trust_os
createdb paytm_trust_os_test

# 2. Backend setup & Alembic migrations
cd backend
cp .env.example .env
# Edit backend/.env to configure DATABASE_URL, TEST_DATABASE_URL, and GEMINI_API_KEY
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
Open `http://localhost:5179` directly. Backend health check: `http://127.0.0.1:8011/api/v1/health`.

### AI & Quota Configuration
- **Required for Live AI:** Set `GEMINI_API_KEY` inside `backend/.env` (`GEMINI_MODEL=gemini-3.5-flash-lite`, `AI_TIMEOUT_SECONDS=25.0`, `AI_RATE_LIMIT_PER_MINUTE=15`). Never expose keys to `frontend/`.
- **Quota Protection:** Both `ai_provider.py` and `trustbot_service.py` inspect HTTP `429` errors to stop retries immediately on exhausted daily quota (`AI_QUOTA_EXHAUSTED`), while honoring short `Retry-After` throttles cleanly. `eval/run_eval.py` defaults to `--limit 20` on `--live` runs (use `--all` only intentionally) and checkpoints each completed record to JSONL.
- **Optional Link Reputation:** Leave `WEB_RISK_API_KEY` blank unless using a Google Web Risk key; TrustBot transparently displays `"Reputation verification unavailable"` when unconfigured.

---

## Verification & Evaluation Summary

- **Backend (`pytest -v`, `ruff`):** `23 / 23 passed in 0.65s`, `38` files formatted, `0` lint issues, Alembic at `32608574fb2a (head)`.
- **Frontend (`npm test`, `npm run lint`, `npm run build`, `npm audit --omit=dev`):** `7 / 7` Vitest files (`8 / 8` tests) passed, `0` ESLint errors, Vite build passed (`308ms`), `0` production npm vulnerabilities.
- **Playwright Browser Verification:**
  - Full live Gemini E2E (`e2e/trust-os.spec.ts`): `1 passed (1.2m)` across desktop/laptop/tablet/mobile (`1440×900`, `1280×800`, `768×1024`, `390×844`) with 5 live `gemini-3.5-flash-lite` requests (`200 OK`), session isolation (`browser.newContext()`), reload persistence, and `0` console errors.
  - Zero-quota TrustBot drawer layout regression (`e2e/trustbot-layout.spec.ts`): `1 passed (13.6s)` confirming opaque drawer contrast and zero horizontal clipping post-CSS fix.
- **Quantitative AI Evaluation (`gemini-3.5-flash-lite`, `0` errors across all `110` synthetic scenarios):**
  - Held-Out (`30` live): `100.0%` valid JSON, `93.33%` payment-direction accuracy, `100.0%` discrepancy recall (`TP=18, FP=1, TN=11, FN=0`), `8.33%` false warning rate, `3,484.1 ms` mean latency (`p95: 5,560.0 ms`).
  - Primary (`80` live): `100.0%` valid JSON, `85.00%` payment-direction accuracy, `100.0%` discrepancy recall (`TP=55, FP=0, TN=25, FN=0`), `0.00%` false warning rate, `3,900.4 ms` mean latency (`p95: 6,307.0 ms`).
  - Standalone Rules-Only Baseline (`80` / `30`): `76.36%` / `72.22%` recall (`0/3` held-out `recipient_ambiguity`), confirming AI context extraction is critical.

---

## Key Documentation
- [`docs/FINAL_FUNCTIONAL_AUDIT.md`](docs/FINAL_FUNCTIONAL_AUDIT.md)
- [`docs/FINAL_TEST_REPORT.md`](docs/FINAL_TEST_REPORT.md)
- [`docs/AI_EVALUATION_REPORT.md`](docs/AI_EVALUATION_REPORT.md)
- [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md)
- [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md)
- [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md)
- [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md)
- [`docs/HACKATHON_CASE_STUDY.md`](docs/HACKATHON_CASE_STUDY.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
