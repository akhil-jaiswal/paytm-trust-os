# Paytm Trust OS — Official Hackathon Submission Documentation

**Event:** Paytm Build for India AI Hackathon — Bengaluru, December 20, 2026  
**Product:** Paytm Trust OS  
**Theme:** Cross-Cutting Plays  
**Problem Statement:** Trust as a Product Feature  
**Status Disclosure:** Independent hackathon prototype designed for the Paytm ecosystem. Not an official Paytm product, and no production integration or regulatory approval is implied.

---

## Evidence Classification Legend

To prevent mixing engineering outputs with projections, every statement in this document is categorized as:
- **[VERIFIED IMPLEMENTATION]** — Observed directly in the running MASTER 01 codebase and tests.
- **[MARKET ASSUMPTION]** — Working commercial hypothesis requiring partner validation; not a measured statistic.
- **[PILOT TARGET]** — Proposed evaluation goal for the planned field pilot; not an achieved outcome.

---

## 1. Team and Theme

- **Theme Alignment:** *Cross-Cutting Plays — Trust as a Product Feature.*
- Rather than building a standalone fraud blog or post-facto complaint portal, Paytm Trust OS embeds pre-transaction decision protection directly into the payment journey across chat, QR scan, collect requests, and post-incident guidance.

## 2. Customer and Problem

- **Target Customer:** Everyday Indian UPI payers, senior citizens, first-time digital commerce buyers/sellers, and small merchants who receive payment-related messages over SMS, messaging apps, phone calls, or classifieds platforms.
- **Core Problem:** Most existing payment controls verify *authentication* (correct UPI PIN, valid handle, device binding). Social-engineering scams succeed **before** the PIN screen by tricking users about *why* money is moving — e.g., persuading a seller expecting an incoming refund or buyer payment to approve an outgoing UPI Collect request, enter an amount discrepancy, or follow urgency/impersonation instructions.
- When a user willingly enters their own UPI PIN under deception, traditional transaction-rail checks see a valid authorized transaction.

## 3. The Idea

**"Protect the decision, not just the transaction."**

Paytm Trust OS introduces a two-layer decision shield:
1. **Unstructured Context Intelligence (`AI Layer`):** Interprets pasted messages, chat transcripts, or user-described scenarios (English, Hindi, Hinglish, Kannada) using structured multimodal/text AI (`Gemini`) to extract the user's *believed financial intent*, manipulation cues (urgency, impersonation, secrecy/screen-sharing), supporting evidence quotes, and explicit uncertainty notes **[VERIFIED IMPLEMENTATION — text pipeline in MASTER 01; image/voice planned in MASTER 02]**.
2. **Deterministic Intent Firewall (`Rule Engine`):** Separates probabilistic AI from hard safety invariants. Deterministic Python rules compare intended outcome (e.g., `receive_refund` / `incoming` / `₹2,500`) against the proposed UPI prompt (`collect_request`, debit direction, recipient handle, amount) and explain discrepancies before a simulated decision is made **[VERIFIED IMPLEMENTATION]**.

## 4. Market and Capture

- **Addressable Scope [MARKET ASSUMPTION]:** India's digital retail payments ecosystem serves hundreds of millions of monthly active UPI users and tens of millions of merchant QR endpoints. Social-engineering risk disproportionately affects high-frequency peer-to-peer and small-merchant interactions where decisions happen under time pressure.
- **12–24 Month Capture Strategy [MARKET ASSUMPTION]:**
  - *Phase A (Opt-in Companion Mode):* Launch as an opt-in pre-check sheet ("Verify Intent Before Paying") triggered on suspicious collect requests, unrecognized high-value peer transfers, or user-shared messages.
  - *Phase B (Merchant & Consumer Trust Layer):* Surface confidence-calibrated contextual friction (plain-language direction reminders, mismatch explanations, and cooldown nudges) across consumer and merchant UPI flows without blocking legitimate instant commerce.
  - *Business Viability Hypothesis [MARKET ASSUMPTION]:* Reduced customer dispute/chargeback handling costs, higher user trust retention among hesitant or older demographics, and higher active wallet/UPI engagement when users feel protected against deception. (No invented revenue or loss-reduction figures are claimed here.)

## 5. Why Paytm

- **End-to-End Decision Surface [MARKET ASSUMPTION]:** Paytm spans both consumer UPI/wallet workflows and millions of merchant soundbox/QR endpoints, uniquely positioning it to inspect context on the payer side *and* merchant trust signals in one ecosystem.
- **Cross-Cutting Synergy:** Existing transaction risk engines already inspect device, velocity, and account signals. Adding an **intent-reconciliation layer** complements transaction telemetry with human-decision context without replacing core NPCI settlement flows.

## 6. Regulatory and Partner Route

- **No Assumed Approval:** This prototype does **not** hold or claim RBI, NPCI, DPDP, or Paytm production authorization.
- **Required Production Pathway:**
  1. **NPCI & Sponsor Bank Alignment:** Any live interception of UPI Collect/Pay flows requires partner bank and NPCI procedural review, ensuring UX friction complies with UPI mandate/collect guidelines.
  2. **DPDP Act Data Minimization & Consent:** Explicit user consent before analyzing message context, automated credential/PII stripping (`OTP`, `PIN`, `Aadhaar`, `PAN`, `card numbers`) prior to model invocation, strict retention limits, and user-triggered deletion **[VERIFIED IMPLEMENTATION in prototype]**.
  3. **RBI Digital Payment Security Controls:** Strict separation of AI advisory signals from deterministic payment authorization controls; no storage of UPI PINs, OTPs, or CVVs **[VERIFIED IMPLEMENTATION]**.
  4. **Cybercrime Reporting Integration:** Currently provides user-editable incident drafts and guidance pointing to official channels (`cybercrime.gov.in` and `1930`) without claiming automated official submission **[VERIFIED IMPLEMENTATION]**.

## 7. First Pilot (Proposed 45-Day Study)

- **Design [PILOT TARGET]:** A controlled **45-day opt-in pilot involving 200 consenting adult participants** in an urban/semi-urban cohort (e.g., Bengaluru), balanced across frequent P2P users, marketplace sellers, and less-experienced UPI payers.
- **Methodology [PILOT TARGET]:** Randomized or counterbalanced evaluation using controlled non-monetary payment scenarios plus opt-in real pre-payment pause checks comparing:
  - *Control:* Standard generic UPI warning banners.
  - *Treatment:* Paytm Trust OS contextual AI intent explanation + Intent Firewall mismatch sheet.
- **Primary Success Target [PILOT TARGET — NOT AN ACHIEVED RESULT]:**
  - **At least a 30% relative reduction in unsafe payment decisions** (e.g., approving simulated refund-collect traps, mismatched amounts, or authority-impersonation requests) compared with standard safety guidance.
- **Secondary Guardrails [PILOT TARGET]:** Track false-warning annoyance rate on legitimate payments, user comprehension scores, and completion latency.

## 8. What You Need

To move from the functional MASTER 01 prototype toward a controlled pilot:
1. **Partner Sandbox & Telemetry Access:** De-identified transaction prompt metadata schema review with a payment partner / sponsor bank sandbox.
2. **Multimodal Expansion (MASTER 02):** Screenshot OCR/vision analysis, voice input/output in Indian languages, and an empirical evaluation benchmark harness measuring precision, false-positive rate, and uncertainty calibration.
3. **Security & Compliance Audit:** Independent DPDP privacy review and prompt-injection red-team validation prior to exposing the pilot to 200 consenting participants.
