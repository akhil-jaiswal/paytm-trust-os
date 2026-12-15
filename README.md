# Paytm Trust OS — MASTER 01 Prototype

> **Independent hackathon prototype designed for the Paytm ecosystem.**  
> Not an official Paytm product, and not connected to live banking, UPI rails, NPCI, or production Paytm systems.

**Theme:** Cross-Cutting Plays  
**Problem Statement:** Trust as a Product Feature  
**Core Thesis:** *Protect the decision, not just the transaction.*

---

## Implemented Scope (MASTER 01)

Paytm Trust OS is a single unified dark-navy cinematic application that protects digital payment *decisions* before money moves:

1. **Unified Cinematic Dashboard (`Dashboard`)**:
   - Floating glass navigation (`Dashboard`, `Analyses`, `Intent Firewall`, `Evidence`, `Alerts`, `Resolution`, Prototype status, Notifications, Pause/Resume Motion control, and Anonymous Demo Workspace indicator).
   - Multi-scene animated cinematic background video (`/media/trust-os-cinematic.mp4` synthesized from original generated Bengaluru fintech/merchant/intelligence visuals) with high-resolution poster fallback, animated-image parallax fallback, interactive pointer depth, and Canvas ambient micro-particles.
   - Global Pause/Resume motion toggle & automatic `prefers-reduced-motion` compliance.
   - Real session-scoped telemetry strip (`Total Analyses`, `Flagged Cases`, `Intent Mismatches`, `Resolution Rate`) calculated directly from PostgreSQL without synthetic numbers.
2. **Text-Based AI Intent Scanner (`Analyses`)**:
   - Pipeline: `Consent → Input Validation → Data Minimisation → Gemini Structured Extraction → Optional Reconciliation → Evidence Guidance`.
   - Supports English, Hindi, Hinglish, and Kannada inputs via configurable `google-genai` Gemini provider (`gemini-3.5-flash-lite` default).
   - Treats user-supplied text strictly as untrusted data inside randomized nonce tags (`prompt-injection defense`).
   - Transparent error and retry handling when credentials are absent or upstream AI requests fail (never fabricates AI responses).
3. **Payment Intent Firewall & Interactive Payment Sandbox (`Intent Firewall`)**:
   - Deterministic Python rule engine comparing stated/extracted user intent against proposed UPI transaction parameters (`pay_intent`, `collect_request`, `qr_scan`, `mandate`).
   - Detects direction mismatches (e.g., refund expectation vs debit prompt), Collect-request traps, amount tampering, recipient/handle mismatches, ambiguous purpose, missing verification fields, and manipulation cues.
   - Paytm-inspired interactive UPI review sheet clearly labeled **"Simulation — No real money will move."**
4. **Evidence, Alerts, and Resolution Workspaces**:
   - Session-scoped evidence audit, Recharts telemetry visualization, severity-filtered alerts derived from actual analyses/mismatches, editable incident complaint drafts, redacted JSON exports, and India reporting guidance (`1930` / `cybercrime.gov.in`).
5. **Security & Privacy Controls**:
   - HttpOnly cookie anonymous session isolation (`workspace_sessions`), automatic secret/PII redaction (`data_minimizer.py`), request size limits, sliding-window rate limiting, log redaction filter, and user-initiated session deletion/reset.

---

## Repository Structure

```text
paytm-trust-os/
├── backend/                  # FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL + Gemini
│   ├── alembic/              # Database migrations
│   ├── app/
│   │   ├── api/              # Versioned REST endpoints (/api/v1/*)
│   │   ├── core/             # Validated settings, redacting logging, security middleware
│   │   ├── db/               # Engine and session dependency
│   │   ├── models/           # PostgreSQL ORM models
│   │   ├── schemas/          # Strict Pydantic v2 AI & API contracts
│   │   └── services/         # Data minimizer, Gemini provider, deterministic reconciliation
│   └── tests/                # Pytest unit and integration suite
├── frontend/                 # React 19 + TypeScript + Vite + Tailwind v4 + Motion + GSAP
│   ├── e2e/                  # Playwright end-to-end verification suite
│   ├── public/media/         # Original synthesized cinematic MP4, poster, and scene stills
│   └── src/
│       ├── components/       # Unified shell, dashboard, motion controls, and workspaces
│       ├── context/          # Global animation pause/resume & reduced-motion state
│       ├── data/             # Labeled sample scenarios for testing
│       ├── lib/              # Typed credentials-aware API client
│       └── __tests__/        # Vitest + Testing Library unit tests
├── docs/                     # Hackathon submission, architecture, and security docs
├── references/design/        # Approved UI design reference (never served as static background)
└── docker-compose.yml        # Local PostgreSQL + FastAPI + Vite container setup
```

---

## Local Development Setup

### Prerequisites
- Node.js `v26+` (or LTS Node 20+/22+) & npm
- Python `3.12+` (verified on Python `3.14.7`)
- PostgreSQL `17+` running locally on port `5432`

### 1. Database & Backend
```bash
createdb paytm_trust_os
createdb paytm_trust_os_test

cd backend
cp .env.example .env
# Edit backend/.env to add GEMINI_API_KEY=<your_key> for live AI extraction

python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8000`.

### 3. Configuring Live Gemini AI
1. Obtain a Gemini API key from Google AI Studio.
2. Set `GEMINI_API_KEY` inside `backend/.env` (backend-only; never add API keys to `frontend/.env`).
3. Optional: adjust `GEMINI_MODEL` (default `gemini-3.5-flash-lite`) or `AI_TIMEOUT_SECONDS` (default `25.0`).
4. Restart `uvicorn`. The top-right status pill updates automatically to `Prototype • AI Ready`.

If `GEMINI_API_KEY` is omitted, the backend transparently returns `503 AI_PROVIDER_NOT_CONFIGURED` on AI analysis requests while keeping all deterministic Intent Firewall, Sandbox, Alerts, Resolution, and Session features operational.

---

## Running Verification Suites

```bash
# Backend lint, formatting, and unit + Postgres integration tests
cd backend
.venv/bin/ruff format --check app tests
.venv/bin/ruff check app tests
.venv/bin/pytest -v

# Frontend typecheck, build, lint, unit tests, and Playwright E2E
cd ../frontend
npm run build
npm run lint
npm test
npx playwright test
```
