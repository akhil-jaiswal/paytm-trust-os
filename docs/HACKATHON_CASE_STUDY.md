# Hackathon Case Study — Paytm Trust OS

**Event:** Paytm Build for India AI Hackathon — Bengaluru, December 20, 2026  
**Theme:** Cross-Cutting Plays — Trust as a Product Feature  
**Status Disclosure:** Independent hackathon prototype designed for the Paytm ecosystem; not an official Paytm product and not connected to live banking/NPCI rails.

---

## 1. AI as a Core Product Feature
Traditional UPI payment checks verify authentication *after* social engineering has already succeeded (when a tricked user enters their own UPI PIN). Trust OS places structured multimodal AI at the center of the pre-authorization loop to interpret unstructured chat threads, multilingual urgency tactics, and screenshots — turning human expectations into structured intent that deterministic rules can reconcile. Removing AI eliminates unstructured intent extraction from messages, mixed-language transcripts, and screenshots (verified directly in our evaluation suite).

## 2. Customer Problem & Financial Inclusion
Everyday UPI users, first-time digital payers, and small merchants face deceptive collect-request "refunds", fake KYC suspension threats, amount tampering, and screen-sharing scams across English, Hindi, Hinglish, and regional languages like Kannada. Trust OS provides plain-language explanations in accessible Indian languages and avoids opaque jargon or false "100% safe" stamps.

## 3. Product Differentiation
- **Intent vs. Execution Comparison:** Visualizes `CUSTOMER INTENT` alongside `PROPOSED TRANSACTION` rather than acting as a generic scam chatbot.
- **Deterministic Firewall Separation:** Exact integer-paise arithmetic and direction checks cannot be overridden by AI hallucination or prompt injection.
- **Evidence & Uncertainty Transparency:** Separates observed facts from AI interpretations, user confirmations, and missing information.

## 4. Paytm Ecosystem Integration Potential [Market Assumption]
Paytm spans consumer UPI apps, merchant QR/Soundbox endpoints, and post-payment support. An opt-in pre-check sheet on suspicious Collect prompts or high-friction peer requests could integrate upstream of PIN entry alongside existing velocity/device risk scoring without slowing routine merchant QR scans.

## 5. Regulatory Realism, Consent & Privacy
- Explicit consent gates before external AI inference (`consent_ai`) and before persistence (`consent_persist`).
- Synthetic/manually redacted screenshot requirement and automated credential scrubbing (`OTP`, `UPI PIN`, `Aadhaar`, `PAN`, `card digits`).
- Production rollout would require RBI, NPCI, DPDP Act, and partner bank compliance reviews.

## 6. Proposed First Pilot (45-Day Controlled Study) [Pilot Target — Not Yet Conducted]
- **Scope:** 45-day opt-in pilot involving **200 consenting adult participants** evaluated across simulated and opt-in pre-payment verification prompts comparing standard warning banners against Trust OS contextual intent explanations.
- **Primary Success Target:** **At least 30% relative reduction in unsafe payment decisions** compared with standard safety guidance.
- *Note: This pilot target is a proposed field study objective, distinct from offline synthetic benchmark metrics and not a claim of achieved clinical/production efficacy.*
