# Architecture Overview — Paytm Trust OS (MASTER 01)

## 1. Unified Application Shell
- Single unified React + TypeScript + Vite SPA serving the approved dark-navy (`#060D1C`) cinematic dashboard immediately on load without login walls, marketing landing pages, or separate admin portals.
- Persistent floating navigation bar switches seamlessly between `Dashboard`, `Analyses`, `Intent Firewall`, `Evidence`, `Alerts`, and `Resolution` while maintaining shared anonymous session state and background motion controls.

## 2. Backend Intelligence Pipeline
`Consent → Input Validation → Data Minimisation → AI Interpretation → Intent Extraction → Deterministic Reconciliation → Evidence & Guidance`

1. **Consent & Input Validation:** FastAPI + Pydantic v2 enforce explicit `consent_ai`, length limits (`10..8000` chars), and body size caps (`256 KB`).
2. **Data Minimisation (`app/services/data_minimizer.py`):** Strips control characters and redacts OTP/UPI PIN/CVV tokens, card digits, bank account numbers, PAN, Aadhaar, and phone numbers prior to both Gemini API calls and PostgreSQL persistence.
3. **AI Interpretation (`app/services/ai_provider.py`):** Uses `google-genai` (`GeminiProvider`) with randomized boundary tags (`<untrusted_evidence_*>`) to isolate untrusted evidence from system instructions, enforces `AI_TIMEOUT_SECONDS`, and validates structured JSON output against `ExtractedFinancialIntent`. Missing credentials or upstream failures return typed HTTP `502`/`503`/`504` errors cleanly.
4. **Deterministic Reconciliation (`app/services/reconciliation_engine.py`):** Pure Python rule engine completely decoupled from AI calls. Evaluates direction conflicts, collect/mandate traps, amount discrepancies, recipient/VPA mismatches, ambiguous purpose, missing verification fields, and manipulation cues. Never treats zero findings as proof of safety.

## 3. PostgreSQL Data Model & Metrics
Managed via SQLAlchemy 2 and Alembic (`backend/alembic/versions/ac27bc9f73d1_initial_trust_os_schema.py`):
- `workspace_sessions`: Stores SHA-256 hash of HttpOnly session cookie token and non-sensitive `workspace_code`.
- `analyses`: Consent-based, minimized analysis records scoped to `session_id`.
- `reconciliations`: Deterministic firewall verdicts and Interactive Payment Sandbox user decisions.
- `risk_alerts`: Alerts derived strictly from flagged analyses or firewall mismatches.
- `resolutions`: Editable drafts and outcome statuses that drive the Dashboard `Resolution Rate` (`resolved_cases / resolvable_cases * 100`, or `null` when `resolvable_cases == 0`).
