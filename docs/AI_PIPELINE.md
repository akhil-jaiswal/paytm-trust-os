# AI Intelligence Pipeline — Paytm Trust OS (MASTER 02)

## Implemented 11-Stage Pipeline

Orchestrated cleanly by [pipeline_orchestrator.py](file:///Users/akhiljaiswal/Desktop/paytm-trust-os/backend/app/services/pipeline_orchestrator.py):

1. **User Consent**: Explicit `consent_ai=True` required before invoking external AI (`400 CONSENT_REQUIRED` otherwise). Separate `consent_persist` controls PostgreSQL storage, and `synthetic_screenshot_confirmed=True` is enforced when screenshots are attached.
2. **Input Validation**: Pydantic v2 enforces text length (`10..8000` chars when no screenshot), MIME/file checks, and HTTP payload caps (`256 KB` JSON, `5 MB` multipart).
3. **Data Minimisation ([data_minimizer.py](file:///Users/akhiljaiswal/Desktop/paytm-trust-os/backend/app/services/data_minimizer.py))**:
   - Redacts OTPs, UPI PINs, MPINs, CVVs, passwords, card digits, bank accounts, Aadhaar, PAN, and phone numbers prior to external AI inference, persistence, and logging.
   - Decodes PNG/JPEG/WebP screenshots with `Pillow` (`MAX_IMAGE_PIXELS = 16_000_000`), caps dimensions to `2048px`, and strips EXIF/XMP/ICC metadata via `Image.frombytes(...)`.
4. **Multimodal Evidence Interpretation ([ai_provider.py](file:///Users/akhiljaiswal/Desktop/paytm-trust-os/backend/app/services/ai_provider.py))**: Sends minimized text and/or sanitized image bytes to Gemini (`gemini-3.5-flash-lite`) inside randomized `<untrusted_evidence_<nonce>>` containment tags.
5. **Language Understanding**: Detects actual input language (`en`, `hi`, `hinglish`, `kn`, `mixed`) and outputs explanations in the user's selected `response_language`.
6. **Financial Intent Extraction**: Validates structured output strictly against `ExtractedFinancialIntent`, separating `observed_facts`, `ai_interpretations`, `missing_information`, `uncertainty_notes`, and `uncertainty_status`.
7. **Transaction Context Reconciliation ([reconciliation_engine.py](file:///Users/akhiljaiswal/Desktop/paytm-trust-os/backend/app/services/reconciliation_engine.py))**: Runs deterministic Python rules using exact integer-paise arithmetic (`Decimal` quantized to `0.01`). AI cannot override deterministic discrepancies.
8. **Evidence-Based Assessment**: Maps outcomes strictly into `significant_discrepancy`, `verification_recommended`, `insufficient_information`, or `no_discrepancy_detected` (no arbitrary fraud probability percentages).
9. **Uncertainty Handling**: Surfaces missing context explicitly without fabricating amounts, counterparties, or UPI handles.
10. **Contextual Verification Guidance**: Provides safe out-of-band verification steps (never asking for UPI PIN, OTP, or banking passwords).
11. **Optional Consent-Based Persistence**: Saves minimized session-scoped records only when `consent_persist=True`, tracks actual stage timings (`StageTimings`) and token usage (`TokenUsage`), and derives real `RiskAlert` and `ResolutionCase` items.

## Observable vs. Excluded Reasoning
- Stage durations (`validation_ms`, `minimization_ms`, `ai_inference_ms`, `reconciliation_ms`, `total_ms`) reflect actual measured execution times.
- Hidden model chain-of-thought is never exposed or fabricated.
