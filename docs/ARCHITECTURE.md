# Architecture Overview — Paytm Trust OS (MASTER 02)

## 1. Unified Application & Scrollable Cinematic Experience
- Single unified React 19 + TypeScript + Vite SPA serving the preserved MASTER 01 dark-navy (`#060D1C`) cinematic hero immediately on load without login pages or separate marketing sites.
- Extending below the first-screen hero, the Dashboard flows into five interactive viewport-replaying sections:
  1. **Section 01 — The Intelligence Behind Trust**: Three.js WebGL 3D volumetric particle Trust OS shield (`ParticleShield3D`, with automatic Canvas 2D fallback when WebGL is unavailable) assembling from scattered 3D depth on viewport entry and resetting on exit.
  2. **Section 02 — Multimodal Intelligence**: Interactive stream convergence paths linking Messages, Screenshots, Voice, and Financial Context to the AI Core.
  3. **Section 03 — Payment Intent Firewall**: Interactive split-screen demo wired to stateless `POST /api/v1/reconciliations/evaluate` with row-level conflict highlights.
  4. **Section 04 — Evidence Intelligence**: Interactive 6-node SVG relationship graph (`EvidenceGraph`: Submitted Evidence → Extracted Context → Customer Intent → Proposed Transaction → Discrepancies → Verification Guidance) with zoom, pan, and accessible List View toggle.
  5. **Section 05 — Trust Across Every Decision**: Interactive 5-node orbital navigation ecosystem with SVG spoke pulses.
- Lazy-loaded feature workspaces (`AnalysesWorkspace`, `IntentFirewallWorkspace`, `EvidenceWorkspace`, `AlertsWorkspace`, `ResolutionWorkspace`) plus dynamic `import('three')` code-splitting keep the initial entry bundle compact (`~439 kB`, `~148.8 kB` gzip). Motion governance handles Pause/Resume, `prefers-reduced-motion`, and background-tab `visibilitychange` pausing alongside hash-based Back/Forward workspace routing.

## 2. Backend Service Modularity
- `app/core/config.py` & `security.py`: Validated `pydantic-settings`, per-endpoint body size caps (`256 KB` JSON / `5 MB` multipart), sliding-window rate limits, and security headers.
- `app/services/data_minimizer.py`: Text PII/credential scrubbing + Pillow EXIF/bomb-safe image sanitization.
- `app/services/ai_provider.py`: Configurable `GeminiProvider` (`gemini-3.5-flash-lite`), bounded transient retries (`429`/`503`), timeouts (`25s`), usage token accounting, and strict Pydantic schema enforcement.
- `app/services/reconciliation_engine.py`: Deterministic decimal/integer-paise reconciliation completely independent of AI inference.
- `app/services/pipeline_orchestrator.py`: Coordinates all 11 stages and stage latency tracking.

## 3. PostgreSQL Schema & Migrations
- Managed via SQLAlchemy 2 (`app/models/trust.py`) and Alembic:
  - `ac27bc9f73d1`: Initial MASTER 01 tables (`workspace_sessions`, `analyses`, `reconciliations`, `risk_alerts`, `resolutions`).
  - `32608574fb2a`: MASTER 02 additions (`input_mode`, `detected_language`, `response_language`, `has_image`, `image_mime_type`, `image_sha256`, `token_usage`, `stage_timings_ms`, `user_confirmed_details`, `assessment_state`, and enriched alert metadata).
