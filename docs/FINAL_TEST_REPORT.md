# Final Test Report — Paytm Trust OS (MASTER FINAL)

> All reported results below reflect actual commands executed in `/Users/akhiljaiswal/Desktop/paytm-trust-os` during MASTER FINAL verification. Mocked/deterministic test suites are explicitly separated from live Gemini API runs.

---

## 1. Backend Regression & Database Verification (Zero-Quota Gate)

- **Code Formatting (`backend/.venv/bin/ruff format --check app tests eval`):** **PASS** (`38 files already formatted`)
- **Static Linting (`backend/.venv/bin/ruff check app tests eval`):** **PASS** (`All checks passed!`)
- **Database Migrations (`backend/.venv/bin/alembic current` against PostgreSQL 17):** **PASS** (`32608574fb2a (head)`)
- **Backend Automated Suite (`backend/.venv/bin/pytest -v`):** **PASS — `23 / 23 passed in 0.65s`**
  - `tests/test_api_integration.py` (6 passed): `/api/v1/health`, missing credential transparent error, provider timeout 504 without fake fallback, full analysis -> firewall -> alerts -> resolution session isolation, body size limits (`413`), sandbox decision updates.
  - `tests/test_data_minimizer.py` (3 passed): PII/OTP/PIN/PAN/Aadhaar/phone scrubbing, benign preservation, log API-key redaction.
  - `tests/test_multimodal_and_master02.py` (3 passed): EXIF-stripped image sanitization, corrupt file rejection, synthetic confirmation enforcement, stateless firewall evaluation.
  - `tests/test_reconciliation_engine.py` (5 passed): Collect-vs-refund mismatch, amount/recipient mismatch, institutional claim vs consumer VPA, AI manipulation propagation, decimal/paise precision.
  - `tests/test_trustbot_and_audit.py` (6 passed): URL inspector SSRF blocks (`127.0.0.1`, `localhost`, `169.254.169.254`, `javascript:`, `file:`) + query secret redaction + phishing/IDN/shortener detection, unconfigured Web Risk fallback vs mocked Web Risk responses, TrustBot route consent & error states, Resolution cross-session IDOR guard + `DELETE`, unreviewed alert deduplication, upload validation (`EMPTY_IMAGE` 400 / text MIME 415), `classify_gemini_api_error` quota-exhausted vs transient `Retry-After`, and `eval/run_eval.py` JSONL checkpoint resume without live calls.
- **Standalone Deterministic Benchmark (`eval.run_eval --dataset eval/eval_dataset.json`):** **PASS — `80 / 80` scenarios (`0` AI calls)** (`precision: 1.0`, `recall: 0.7636`, `false_warning_rate: 0.0`, `redaction: 5/5`).

---

## 2. Frontend Automated Tests, Lint & Production Build

- **Unit & Component Suite (`cd frontend && npm test` — Vitest):** **PASS — `7 test files / 8 tests passed in 2.70s`**
  - `DashboardHero.test.tsx` (1), `TopNavAndMotion.test.tsx` (1), `ScrollExperience.test.tsx` (1), `IntentFirewallWorkspace.test.tsx` (1), `AnalysesWorkspace.test.tsx` (1), `MultimodalAndEvidence.test.tsx` (2), `TrustBot.test.tsx` (1).
- **ESLint (`npm run lint`):** **PASS** (`0` errors)
- **TypeScript + Vite Production Build (`npm run build` / `tsc -b && vite build`):** **PASS** (`3318 modules transformed`, built in `308ms`, entry chunk `index-*.js` `477.93 kB` / `158.95 kB` gzip)
- **Dependency Vulnerability Scan (`npm audit --omit=dev`):** **PASS** (`found 0 vulnerabilities`)

---

## 3. End-to-End Browser Verification (Playwright Chromium)

1. **Full Live-Backend E2E Suite (`npx playwright test e2e/trust-os.spec.ts`):** **PASS (`1 passed in 1.2m`)**
   - Executed live Uvicorn (`127.0.0.1:8011`), Vite (`localhost:5179`), PostgreSQL 17, and **`5` live `gemini-3.5-flash-lite` requests (`HTTP 200 OK`)**.
   - Verified: Dashboard immediate mount (`1440×900`, `1280×800`, `768×1024`), scrollable 5-scene storytelling & repeated scroll replay (`<= 2` canvas guard), Global Motion Pause/Resume & `prefers-reduced-motion`, live message & PNG screenshot multimodal analysis, simulated HTTP 503 Grey recovery + live Retry to Red Danger, TrustBot live Gemini chat + Red & Amber URL checks (`Reputation verification unavailable`), Intent Firewall & simulated Payment Sandbox, Evidence Graph & confirmation save, Alerts review persistence across `page.reload()`, Resolution create & delete, cross-context session isolation (`browser.newContext()` -> `0` analyses/mismatches), mobile `390×844` horizontal-overflow check, and `0` unexpected console errors.
   - *Note:* Following the UI visual inspection fix on `TrustBotWidget.tsx` drawer flex-wrapping, we ran the zero-quota layout regression below rather than repeating live Gemini E2E calls (per API quota protection policy).
2. **Zero-Quota TrustBot Drawer & Stacking Verification (`npx playwright test e2e/trustbot-layout.spec.ts`):** **PASS (`1 passed in 13.6s`)**
   - Executed against live Uvicorn (`8011`) & Vite (`5179`) with stubbed TrustBot AI responses (`0` live Gemini calls consumed).
   - Verified expanded TrustBot Chat and `Check Link` panels fit cleanly within container bounds (`scrollWidth <= clientWidth + 2`) with opaque surface contrast over Intent Firewall cards (`masterfinal-trustbot-chat.png`, `masterfinal-trustbot-url-red.png`).

---

## 4. Live Gemini Functional Smoke & Benchmark Evaluations

- **Targeted Multimodal, Multilingual & TrustBot Live Smoke (`eval/live_audit_smoke.py` -> `live_audit_smoke_report.json`):** **PASS — `16 / 16` live `gemini-3.5-flash-lite` calls succeeded** (9 EN/HI/Hinglish/KN/Mixed/Manual/Ambiguous/Legit/Insufficient text prompts `2,405–4,578 ms`; 5 image-only PNG/JPEG/WebP/blurred/prompt-injection screenshots `4,481–7,343 ms`; 2 live TrustBot `url_check` & `chat` calls `1,465–3,414 ms`).
- **Held-Out Live Synthetic Evaluation (`held_out_dataset.json` -> `live_heldout_report.json`):** **30 / 30 completed (`0` errors)** — Structured validity `100.0%`, Payment direction accuracy `93.33%`, Discrepancy recall `100.0%` (`TP=18, FP=1, TN=11, FN=0`), False warning rate `8.33%`, Uncertainty `4/4`, Mean latency `3,484.1 ms` (`p95: 5,560.0 ms`).
- **Primary Live Synthetic Evaluation (`eval_dataset.json` -> `live_eval_report.json`):** **80 / 80 completed (`0` errors)** — Structured validity `100.0%`, Payment direction accuracy `85.00%`, Discrepancy recall `100.0%` (`TP=55, FP=0, TN=25, FN=0`), False warning rate `0.00%`, Uncertainty `10/10`, Mean latency `3,900.4 ms` (`p95: 6,307.0 ms`).
