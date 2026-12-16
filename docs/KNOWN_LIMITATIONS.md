# Known Limitations & Scope Boundaries — Paytm Trust OS

> **Prototype Disclosure:** Paytm Trust OS is an **independent hackathon prototype** designed for the Paytm ecosystem. It is not an official Paytm product, does not hold RBI/NPCI/DPDP production authorization, and never connects to live banking rails, UPI switches, or customer accounts.

---

## 1. External AI & Reputation Dependencies
- **Standard Gemini API Rate Limits & Upstream 503 Spikes:** Live inference runs against `gemini-3.5-flash-lite`. During rapid consecutive bursts or temporary Gemini preview server congestion, upstream HTTP `429` or `503` errors can occur. Trust OS performs bounded retries (up to 3 attempts) and transitions cleanly to an explicit `Unable to verify` (`AI_PROVIDER_UNAVAILABLE`) state with a manual `Retry` button — it never fabricates fallback AI answers.
- **Optional URL Reputation Verification (`WEB_RISK_API_KEY`):** By default, no external commercial threat-intelligence key is bundled. Without `WEB_RISK_API_KEY`, TrustBot runs SSRF-safe lexical parsing and Gemini risk explanation, reports `"Reputation verification unavailable"`, and intentionally avoids granting a `Green — No known risk detected` badge for arbitrary external HTTPS links.

## 2. Multimodal, Voice & Real-World Media Scope
- **Voice Input & Text-to-Speech:** Voice capture in `Analyses` and `TrustBot` relies on the browser's Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) and `window.speechSynthesis`. Headless environments, browsers lacking Web Speech support (e.g., some Linux/Firefox builds), or denied microphone permissions cleanly fall back to text entry without fabricated transcripts. No server-side audio transcription model is wired yet.
- **Screenshot Redaction:** While EXIF metadata is stripped and text/URL fields scrub sensitive tokens (`OTP`, `PIN`, `Aadhaar`, `PAN`), raw uploaded pixels are forwarded to the configured Gemini multimodal endpoint after explicit user confirmation. Users are explicitly required to confirm screenshots are synthetic or manually redacted before submission.
- **No Raw Screenshot / Audio Persistence:** Uploaded image bytes and voice audio streams are processed transiently in memory during the AI request and are **not** stored in PostgreSQL (only an image SHA-256 digest, MIME type, and redacted summary are stored when persistence consent is checked).
- **Dashboard Background Visuals:** Hero backdrop scenes are high-resolution dark-navy fintech stills animated via layered CSS/parallax camera transitions (`Motion` + ambient glow) paired with a procedural `ParticleShield3D` WebGL scene — not live-action commercial MP4 stock video.

## 3. Financial Simulation, Resolution & Benchmark Boundaries
- **Simulated Payments Only:** The Payment Intent Firewall & Interactive UPI Sandbox operate solely on synthetic user-entered or scenario values; no money moves and real UPI PINs/OTPs/credentials are never requested.
- **Local Resolution Case Management Only:** Complaint drafts and local status updates (`Open`, `Avoided Unsafe Payment`, `Reported by User`, `Verified Legitimate`, `Closed`) persist only to the user's isolated anonymous session. Exporting produces a redacted JSON/text summary for manual filing on `1930` / `cybercrime.gov.in` — no direct submission API to NPCI, banks, or Paytm exists.
- **Prototype Benchmarks vs. Real-World Efficacy:** All evaluation metrics come from our reproducible synthetic text/PIL-screenshot corpus (`backend/eval/`). The proposed 45-day, 200-adult controlled pilot targeting a >=30% relative reduction in unsafe payment decisions is a future field-study plan, not an achieved empirical result.
- **Language Verification:** Hindi, Hinglish, Kannada, and English have been tested across synthetic text scenarios and TrustBot responses; nuanced regional dialects, code-mixed voice audio, and handwritten notes remain untested at production scale.
