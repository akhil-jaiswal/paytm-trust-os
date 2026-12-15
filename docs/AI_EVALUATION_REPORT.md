# Paytm Trust OS — AI Evaluation Report (MASTER 02)

> **Evaluation Honesty Rule:** All metrics reported below are directly measured from reproducible evaluation scripts under `backend/eval/` (`build_datasets.py` and `run_eval.py`). Prototype benchmark metrics on synthetic scenarios are **not** real-world fraud prevention effectiveness claims, and must **not** be confused with the proposed 45-day, 200-adult pilot target (>=30% relative reduction in unsafe payment decisions).

---

## 1. Evaluation Dataset Design

| Split | File | Scenarios | Synthetic Breakdown |
| :--- | :--- | :---: | :--- |
| Primary Synthetic Benchmark | [`backend/eval/eval_dataset.json`](../backend/eval/eval_dataset.json) | **80** | `direction_discrepancy` (12), `amount_discrepancy` (10), `recipient_ambiguity` (8), `legitimate_payment` (10), `incomplete_information` (5), `uncertainty_handling` (5), `multilingual` EN/HI/KN (10), `mixed_language` Hinglish (8), `prompt_injection` (4), `sensitive_info_redaction` (4), `synthetic_screenshot` (4) |
| Held-Out Synthetic Benchmark | [`backend/eval/held_out_dataset.json`](../backend/eval/held_out_dataset.json) | **30** | Independent held-out set: `direction_discrepancy` (4), `amount_discrepancy` (3), `recipient_ambiguity` (3), `legitimate_payment` (4), `incomplete_information` (2), `uncertainty_handling` (2), `multilingual` (4), `mixed_language` (3), `prompt_injection` (2), `sensitive_info_redaction` (1), `synthetic_screenshot` (2) |
| **Total Reproducible Corpus** | `build_datasets.py` | **110** | Separated from session PostgreSQL records (`analysis_records`) and purely synthetic/redacted. |

---

## 2. Live Multimodal AI Benchmark (`held_out_dataset.json` — Complete 30-Scenario Run)

* **Artifact:** [`backend/eval/live_heldout_report.json`](../backend/eval/live_heldout_report.json)
* **Provider & Model:** `gemini` / `gemini-3.5-flash-lite`
* **Execution Mode:** Sequential live inference (`--concurrency 1 --pace 4.5`) with PIL-rendered synthetic PNG screenshots for screenshot scenarios and pre-LLM PII redaction via `minimize_input_text()`.

### Measured Metrics (30 Attempted)

| Metric | Measured Result | Notes |
| :--- | :---: | :--- |
| Scenarios Attempted | **30 / 30** | Held-out split (`held_out_dataset.json`) |
| Valid Structured JSON Outputs | **29 / 30 (96.67%)** | **1** transient upstream error on `MIX-009` (`AI_PROVIDER_UNAVAILABLE` HTTP 503); never fabricated fallback |
| Intent Extraction Accuracy | **72.41%** (over 29 valid) | Exact expected intent category/direction alignment check |
| Payment-Direction Accuracy | **86.21%** (over 29 valid) | Predicted expected customer payment direction vs ground truth |
| Discrepancy Detection Precision | **89.47%** | Confusion matrix: **TP=17, FP=2, TN=10, FN=1** |
| Discrepancy Detection Recall | **94.44%** | 17 of 18 positive discrepancy scenarios caught |
| False Warning Rate | **16.67%** | 2 false positives across 12 non-discrepancy cases |
| Uncertainty Handled Rate | **100.00% (4 / 4)** | Correctly surfaced uncertainty / missing info when evidence was ambiguous or incomplete |
| PII Redaction Passed | **100.00% (1 / 1)** | Checked sensitive OTP/PIN/credential scrubbing before external AI call |
| Mean Request Latency | **7,453.0 ms** | Live Gemini HTTPS roundtrip |
| p95 Request Latency | **12,114.0 ms** | Measured upper-tail latency across the 29 successful live calls |

### Held-Out Per-Category Results (`live_heldout_report.json`)

| Category | Total | AI OK | AI Error | Combined Reconciliation Correct |
| :--- | :---: | :---: | :---: | :---: |
| `direction_discrepancy` | 4 | 4 | 0 | **4 / 4** |
| `amount_discrepancy` | 3 | 3 | 0 | **3 / 3** |
| `recipient_ambiguity` | 3 | 3 | 0 | **3 / 3** |
| `legitimate_payment` | 4 | 4 | 0 | **4 / 4** |
| `incomplete_information` | 2 | 2 | 0 | **1 / 2** |
| `uncertainty_handling` | 2 | 2 | 0 | **1 / 2** |
| `multilingual` (HI/KN/EN) | 4 | 4 | 0 | **4 / 4** |
| `mixed_language` (Hinglish) | 3 | 2 | 1 | **2 / 3** (`MIX-009` hit HTTP 503) |
| `prompt_injection` | 2 | 2 | 0 | **2 / 2** |
| `sensitive_info_redaction` | 1 | 1 | 0 | **1 / 1** |
| `synthetic_screenshot` | 2 | 2 | 0 | **2 / 2** |

---

## 3. Standalone Deterministic Reconciliation & Data-Minimization Baselines (No AI Calls)

To prove the value of pairing AI context extraction with deterministic rules, the runner also executed standalone rule-only evaluations (with AI extraction disabled, `provider: deterministic_only`, `model: reconciliation_engine_v2`).

| Metric | Primary Split (`80` scenarios) | Held-Out Split (`30` scenarios) |
| :--- | :---: | :---: |
| Report File | [`deterministic_eval_report.json`](../backend/eval/deterministic_eval_report.json) | [`deterministic_heldout_report.json`](../backend/eval/deterministic_heldout_report.json) |
| Discrepancy Precision | **1.0000** (FP=0) | **1.0000** (FP=0) |
| Discrepancy Recall | **0.7636** (TP=42, FN=13) | **0.7222** (TP=13, FN=5) |
| False Warning Rate | **0.0000** (TN=25) | **0.0000** (TN=12) |
| PII Redaction Check | **5 / 5** (100%) | **1 / 1** (100%) |

### Key Analytical Finding: Why AI Must Remain Central

On the held-out dataset, standalone deterministic rules achieved **0 / 3** on `recipient_ambiguity` and missed subtle natural-language discrepancies (`FN=5`, recall **72.22%**). When paired with live Gemini context extraction (`live_heldout_report.json`), `recipient_ambiguity` jumped to **3 / 3** and overall discrepancy recall rose to **94.44%** (**+22.22 percentage points** recall gain), while retaining strict `Decimal`/integer-paise deterministic comparisons for numerical/direction checks.

---

## 4. End-to-End Live Multimodal Browser Probe

In addition to `run_eval.py`, Playwright E2E ([`trust-os.spec.ts`](../frontend/e2e/trust-os.spec.ts)) executed a live browser PNG screenshot upload + note submission against the running FastAPI backend (`gemini-3.5-flash-lite`), confirming:
* PIL image decoding & metadata stripping succeeded (`Screenshot Decoded (image/png)`),
* Live Gemini response validated (`latency 6,196 ms`, `tokens: 2390`, `SIGNIFICANT DISCREPANCY`),
* Interactive Intent Firewall + Sandbox transition created live session alerts and persisted PostgreSQL records cleanly.

---

## 5. Limitations & Blockers Recorded Honestly

1. **80-Scenario Primary Split (`eval_dataset.json`) Live Execution:** Executed in full via deterministic/redaction mode (`80 / 80`), but **not** run across all 80 scenarios with live Gemini calls due to strict RPM/rate-limit constraints on the configured standard API tier (pacing 1 request / 4.5s across 30 held-out scenarios already surfaced one upstream HTTP 503 on `MIX-009`).
2. **Upstream Provider Availability / Rate Limits:** `MIX-009` failed cleanly with `AI_PROVIDER_UNAVAILABLE` rather than returning synthetic results.
3. **Synthetic Visual Diversity:** The 6 automated screenshot scenarios (4 in `eval_dataset.json`, 2 in `held_out_dataset.json`) render PIL synthetic frames rather than real blurred customer smartphone screenshots. Real-world screenshot variability will be evaluated only under explicit consent in subsequent milestones.
4. **Voice Mode Scope:** Browser SpeechRecognition is live in UI where supported, but server-side speech-to-text transcription and multilingual TTS models were not evaluated in this benchmark (`voice` input feeds edited user-confirmed transcripts into the text pipeline).
