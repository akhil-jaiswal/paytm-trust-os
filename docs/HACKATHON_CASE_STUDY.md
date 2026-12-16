# Hackathon Case Study — Paytm Trust OS

**Event:** Paytm Build for India AI Hackathon — Bengaluru, December 20, 2026  
**Theme:** Cross-Cutting Plays — Trust as a Product Feature  
**Tagline:** *Protect the decision, not just the transaction.*  
**Identity & Independence Notice:** Paytm Trust OS is an **independent hackathon prototype** designed for the Paytm ecosystem. It is not an official Paytm product, has no live banking/NPCI integration, and makes no claim of official endorsement or regulatory clearance.

---

## 1. Team and Theme
- **Theme:** Cross-Cutting Plays (*Trust as a Product Feature*).
- **Core Thesis:** Rather than adding another post-fraud helpline or isolated scam-checker page, Trust OS embeds multimodal payment-intent protection directly inside the pre-authorization user decision flow.

## 2. Customer and Problem
- India's UPI ecosystem makes sending money effortless, which social-engineering attackers exploit by inducing **user-authorized payments** (e.g., tricking first-time payers or small merchants into entering their UPI PIN for a "refund" Collect request, fake KYC auto-debit mandate, altered QR amount, or screen-sharing link).
- Standard transaction-layer checks inspect device/account risk *after* social engineering succeeds—because the user clicks "Pay" and enters a valid PIN, the rails see an authorized transaction.
- First-time digital payers and multilingual customers often receive urgency cues in Hindi, Hinglish, Kannada, or mixed-script screenshots without clear, plain-language verification before approving.

## 3. The Idea
- **Pre-Authorization Decision Firewall:** Uses multimodal AI (`gemini-3.5-flash-lite`) to translate unstructured WhatsApp/SMS chats, screenshots, voice transcripts, and suspicious URLs into structured financial intent (`Expected Direction`, `Amount`, `Counterparty`, `Uncertainty`), then feeds that structured intent into an **independent deterministic decimal/paise rule engine** (`Payment Intent Firewall`) to detect direction reversals and amount/payee tampering *before* a simulated payment moves forward.
- **TrustBot — Real-Time AI Guardian:** A persistent, expressive interactive assistant in the workspace that explains discrepancy reasoning cleanly in English, Hindi, Hinglish, or Kannada, inspects pasted URLs safely without visiting them (SSRF-blocked), and avoids false "100% safe" assurances.

## 4. Market and Capture `[Verified Context vs. Market Assumption]`
- **Verified Macro Context:** UPI processes billions of monthly retail transactions across hundreds of millions of active users and merchants in India, making social-engineering defense at the pre-PIN decision layer a high-leverage trust surface.
- **Market Assumption (`12–24 Months`):** Embedding contextual pre-PIN intent warnings inside high-friction P2P/Collect/unknown-link flows without slowing routine offline merchant QR payments can position Trust OS as a cross-cutting trust layer across wallet, merchant app, and post-incident dispute workflows. Exact commercial conversion/adoption rates remain unvalidated market assumptions pending field trials.

## 5. Why Paytm
- **Full-Stack Surface Area:** Paytm spans consumer UPI flows, merchant QR/Soundbox acceptance, Mini-Apps, and dispute resolution—all five stages represented in Trust OS (`Analyses -> Intent Firewall -> Evidence -> Alerts -> Resolution`).
- **Trust as Retention:** Protecting vulnerable or first-time payers from reverse-payment traps builds long-term ecosystem confidence without requiring changes to core NPCI settlement primitives.

## 6. Regulatory and Partner Route
- Any real-world deployment would be gated on formal **RBI** guidelines, **NPCI** UPI Collect/Mandate UI & circular compliance, **DPDP Act** explicit consent/data-minimization obligations, and **CERT-In / partner issuer bank** security audits.
- **Implemented Prototype Controls Already Aligned in Code:** Explicit consent checkboxes prior to AI inference (`consent_ai`) and DB storage (`consent_persist`), non-retention of raw screenshot bytes/audio, automated PII/OTP/PIN regex scrubbing, strict non-collection of real UPI PINs/OTPs, encrypted-in-transit deployment config, and local complaint drafting that never impersonates official 1930/cybercrime.gov.in submissions.

## 7. First Pilot `[Proposed Study Target — Not Yet Conducted]`
- **Design:** A controlled **45-day opt-in pilot** involving **200 consenting adult participants** evaluating realistic simulated & guided pre-payment edge scenarios (Collect refunds, urgent KYC links, altered-amount merchant prompts, legitimate QR baselines).
- **Control vs. Treatment:** Standard generic warning banner vs. Trust OS side-by-side *Customer Intent vs. Proposed Transaction* explanations + TrustBot multilingual verification prompts.
- **Primary Success Target:** **At least 30% relative reduction in unsafe payment decisions** compared with standard safety guidance, alongside secondary usability measurement (time-to-decision and false-friction rate on legitimate QR payments).
- *Integrity Clarification:* This 45-day pilot has **not** yet been conducted; it must not be conflated with offline synthetic benchmark metrics reported in `AI_EVALUATION_REPORT.md`.

## 8. What You Need
- Institutional **sponsor/partner sandbox alignment** (Paytm consumer/merchant PM + Trust & Safety engineering review) to run the IRB/consent-governed 200-adult 45-day study.
- Production-grade **cloud secret & quota provisioning** (`GEMINI_API_KEY` tier with guaranteed RPM SLA + authorized `WEB_RISK_API_KEY` or partner threat feed).
- Bilingual vernacular user-testing feedback across Tier-2/3 cities (Hindi, Hinglish, Kannada, and additional regional languages).
