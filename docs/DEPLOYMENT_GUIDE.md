# Deployment Guide — Paytm Trust OS (MASTER FINAL)

> **Status:** Production manifests are verified and ready (`render.yaml`, `frontend/vercel.json`, `docker-compose.yml`), **not yet deployed publicly** during this milestone. Never commit real `.env` files, `GEMINI_API_KEY`, or `WEB_RISK_API_KEY`.

---

## 1. Local Development & Verification Setup

### Prerequisites
- Python 3.12+ (verified on Python 3.14) with virtual environment at `backend/.venv`
- Node.js 20+ & npm
- PostgreSQL 15+ (verified on PostgreSQL 17, databases `paytm_trust_os` and `paytm_trust_os_test`)

### Local Startup Commands
1. **Configure Backend Environment:**
   ```bash
   cp backend/.env.example backend/.env
   # Set DATABASE_URL, TEST_DATABASE_URL, and GEMINI_API_KEY in backend/.env
   ```
2. **Apply Alembic Database Migrations:**
   ```bash
   cd backend
   .venv/bin/alembic upgrade head
   ```
3. **Start Isolated Backend (Port `8011`) & Frontend (Port `5179`):**
   ```bash
   # Terminal 1 — Backend
   cd backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8011

   # Terminal 2 — Frontend
   cd frontend && VITE_API_PROXY_TARGET=http://127.0.0.1:8011 npm run dev -- --port 5179 --strictPort
   ```
   Open `http://localhost:5179` directly (no login wall).

---

## 2. Docker Compose Full-Stack Preview

Verified manifest: [`docker-compose.yml`](../docker-compose.yml)

```bash
export GEMINI_API_KEY="your-key-here"
docker compose up --build
```
- Spins up `postgres:16-alpine` (healthchecked), FastAPI backend (`8000` inside container), and Nginx-served static Vite build (`8080` host port).

---

## 3. Cloud Production Architecture (Render + Vercel + Managed PostgreSQL)

Because frontend (`https://<your-app>.vercel.app`) and backend (`https://<your-api>.onrender.com`) run on **different origins** in split deployment, **all three** of the following production settings are mandatory so anonymous HttpOnly session cookies work reliably:

1. **Backend (`render.yaml`)**:
   - `SESSION_COOKIE_SECURE=true` (requires HTTPS)
   - `SESSION_COOKIE_SAMESITE=none` (automatically enforced when `SESSION_COOKIE_SECURE=true` in `app/api/deps.py`)
   - `CORS_ORIGINS=["https://<your-app>.vercel.app"]` (no `*` wildcard permitted when `allow_credentials=True`)
   - `GEMINI_API_KEY` stored exclusively in Render Secrets (`sync: false`)
   - Optional `WEB_RISK_API_KEY` stored in Render Secrets (`sync: false`)
   - `RATE_LIMIT_PER_MINUTE=240`, `AI_RATE_LIMIT_PER_MINUTE=15` to prevent unrestricted AI billing spikes
2. **Backend Startup & Migrations (`render.yaml`)**:
   - Build command installs `requirements.txt`.
   - Pre-deploy / start command runs `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`.
   - Health probe: `GET /api/v1/health` returns `{"status":"ok","database":"connected",...}` with HTTP 200 (fails fast if PostgreSQL is unreachable).
3. **Frontend (`frontend/vercel.json`)**:
   - Set Vercel environment variable `VITE_API_BASE_URL=https://<your-api>.onrender.com`.
   - `frontend/vercel.json` configures SPA fallback rewrites (`/* -> /index.html`), strict CSP/security headers, and Vite build output (`dist/`).

### Pre-Public Launch Checklist (Manual Actions Remaining)
- Supply a fresh production `GEMINI_API_KEY` inside Render Secrets (never reuse local dev/sandbox keys).
- Provision Managed PostgreSQL (Render Postgres / Neon) with SSL enabled (`sslmode=require` in `DATABASE_URL`).
- Optionally supply a Google Web Risk API key (`WEB_RISK_API_KEY`) if live external URL reputation lookup is desired beyond TrustBot's local lexical + Gemini assessment.
- Update `CORS_ORIGINS` on Render to the exact final Vercel production hostname.
