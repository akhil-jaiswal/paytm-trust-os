# Live Hackathon Demo Script — Paytm Trust OS

**Event:** Paytm Build for India AI Hackathon — Bengaluru (Dec 20, 2026)  
**Target Demo Duration:** 4–5 Minutes  
**Important Framing:** State clearly up front that Paytm Trust OS is an independent hackathon prototype; all UPI prompts are simulated (`Simulation — No real money will move`).

---

## Step 1 — Unified Cinematic Entry (~30s)
1. Open the app directly at `http://localhost:5179` (no login or marketing barrier).
2. Point out the **floating single-bar navigation**, dark-navy & Paytm-cyan palette, headline **"Protect the decision, not just the transaction."**, and real **session-scoped bottom statistics strip** (`Total Analyses`, `Flagged Cases`, `Intent Mismatches`, `Resolution Rate` starting from genuine zero/`—` state).
3. Point out **TrustBot** (`Cyan — Ready to assist`) sitting quietly at bottom-right with cursor-following eyes, plus the global **Motion** Pause/Resume toggle in the header.
4. Click **"Scroll to explore Trust OS"** once to show the **3D Volumetric Particle Shield (`Scene A`)** assembling on scroll, then return cleanly to Hero / click **"New Analysis"**.

## Step 2 — Multimodal AI Intent Extraction (~60s)
1. In **Analyses**, load or paste a synthetic Hinglish/English refund trap or upload a **synthetic UPI Collect screenshot**.
2. Point out the dual explicit consent checkboxes (**AI processing** + **isolated session persistence**) and the **synthetic screenshot confirmation**.
3. Click **Analyze Payment Intent** and highlight the live pipeline feedback (`Evidence Submitted -> AI Processing -> Validated Extraction -> Assessment`).
4. On completion:
   - Point out the side-by-side **CUSTOMER INTENT** (`Expected Flow: Incoming`) vs **PROPOSED TRANSACTION** card.
   - Show the scrubbed credential token (`otp=[REDACTED_SECRET]`), extracted URL badge (`URL Detected in Submitted Evidence`), and **Verification Guidance**.
   - Show **TrustBot** proactively surfacing a Red alert (`Potential danger detected`) with a quiet notification bubble pointing to **Intent Firewall**.

## Step 3 — TrustBot Contextual Guidance & SSRF-Safe Link Check (~45s)
1. Click **TrustBot** to open its interactive panel.
2. Ask in plain language (or Kannada/Hindi/English): *"Why is approving a collect request unsafe for receiving a refund?"* — highlight the contextual, verified-session-aware Gemini explanation without false guarantees.
3. Switch to **Check Link** tab and paste `http://paytm-kyc-refund.example.com/claim?otp=112233`.
4. Show that TrustBot inspects **without fetching the URL** (`otp=REDACTED`, flags `http`, unofficial `paytm-kyc` domain, surfaces explicit **`Reputation verification unavailable`** instead of faking a green badge, and turns **Red**).

## Step 4 — Payment Intent Firewall & Interactive UPI Sandbox (~60s)
1. Click **"Check in Intent Firewall & Sandbox"** from the analysis result.
2. Notice the pre-filled **Customer Intent** (Incoming INR 2,500) vs **Proposed UPI Flow** (Collect Request Debit INR 2,500).
3. Click **Run Intent Firewall Check** -> show deterministic rules firing independently of AI:
   - *Payment direction conflict (Expecting credit vs debit flow)*
   - *Suspicious Collect/Mandate request during verification or refund*
   - *Institutional claim paired with consumer handle*
4. Click **Pause & Verify** (Sandbox remains clearly labeled `SIMULATED ONLY`). Notice **TrustBot** adapts smoothly and logs the user decision.

## Step 5 — Evidence Graph, Alerts & Resolution (~45s)
1. Click **Evidence** -> show the interactive **6-node Relationship Map** (Evidence -> Context -> Intent -> Transaction -> Discrepancy -> Guidance) and Toggle **List View** accessibility mode.
2. Click **Alerts** -> show real session alert derived strictly from the completed assessment; mark one as **Reviewed** (notification count drops immediately and survives refresh).
3. Click **Resolution** -> inspect the auto-generated redacted draft, official **1930 / cybercrime.gov.in** guidance, update status to **Avoided Unsafe Payment**, and point to **Export Redacted Report**.
4. Return to **Dashboard** -> highlight the live updated stats strip (`Total Analyses`, `Flagged Cases`, `Intent Mismatches`, updated `Resolution Rate`).
