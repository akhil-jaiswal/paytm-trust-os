# Paytm Trust OS — Visual Intelligence & Media Provenance (MASTER 03)

> **Design Identity:** Approved dark-navy cinematic foundation (`#060D1C`, `#002970`, `#00BAF2`, `#079FF2`, `#F7FAFC`) preserving MASTER 01 composition across desktop (`1440×900`) and mobile (`390×844`) viewports, reserving amber (`#F59E0B`) and red (`#EF4444`) strictly for semantic verification/risk states.

---

## 1. Honest Hero Media Provenance

The hero background (`frontend/public/media/trust-os-cinematic.mp4`) is **not** misrepresented as live camera cinematography. Its exact provenance is:
* **Base Still Assets (original generated fintech scenes in `frontend/public/media/`):**
  1. [`scene-1-fintech.jpg`](../frontend/public/media/scene-1-fintech.jpg) (`1344×756`): Collaboration scene preserving the approved MASTER 01 initial frame & poster ([`trust-os-poster.jpg`](../frontend/public/media/trust-os-poster.jpg)).
  2. [`scene-2-merchant.jpg`](../frontend/public/media/scene-2-merchant.jpg) (`1344×756`): Local Indian cafe merchant with glowing cyan payment standee and customer holding smartphone.
  3. [`scene-4-consumer.jpg`](../frontend/public/media/scene-4-consumer.jpg) (`1920×1080`, generated for MASTER 03): Indian consumer and Bengaluru retail shopkeeper inspecting a smartphone glowing with a minimal cyan shield under warm tungsten lighting, preserving deep `#060D1C` negative space on the left 45%.
  4. [`scene-3-intelligence.jpg`](../frontend/public/media/scene-3-intelligence.jpg) (`1344×756`): Abstract translucent glass/cyan/amber optical refraction study.
* **Compiled Seamless Loop (`trust-os-cinematic.mp4`):**
  * Encoded locally via `ffmpeg` (`H.264`, `1920×1080`, `30 fps`, `726` frames, `24.20s`, `~1121 kbps`, `3.2 MiB`, `+faststart`) applying gentle Ken Burns pan/zoom and `1.2s` `xfade` cross-dissolves finishing back onto `scene-1-fintech.jpg` (`z=1`) for seamless looping.
* **Fallback & Parallax (`CinematicBackground.tsx`):**
  * Muted `playsInline` HTML5 video with automatic `<img />` crossfade fallback across all 4 scenes if video playback fails, combined with pointer + subtle vertical scroll parallax (`translate3d`), directional dark-navy legibility scrims, mobile portrait scrim, and a compact ambient 2D cyan particle canvas.

---

## 2. Scene-by-Scene Visual Intelligence Architecture

### Dashboard Hero
* Masked two-line headline clip reveal (`Protect the decision,` / `not just the transaction.`), shimmering gradient illumination on `"decision"` (`#00BAF2` safe fallback under `@supports`), coordinated badges/CTAs, real session `StatsStrip` (`AnimatedNumber` tabular counters), and `"Scroll to explore Trust OS"` button cue.

### Scroll Storyline Scenes (`DashboardScrollSections.tsx`)
1. **Scene A — Three-Dimensional Particle Trust Shield ([`ParticleShield3D.tsx`](../frontend/src/components/dashboard/ParticleShield3D.tsx)):**
   * Dynamically imports `three` (`2,100` particles desktop / `950` mobile) to project a layered volumetric shield: multi-tier beveled perimeter, convex interior geodesic shells front & back, embossed ice-white checkmark forward in `+Z`, and equatorial cyan halo ring.
   * Uses a procedural `CanvasTexture` radial sprite with `AdditiveBlending` & `sizeAttenuation`.
   * Falls back cleanly to an identical 3D-projected 2D Canvas renderer when WebGL is unsupported.
2. **Scene B — Multimodal Intelligence ([`MultimodalShowcaseSection.tsx`](../frontend/src/components/dashboard/MultimodalShowcaseSection.tsx)):**
   * Interactive hover/click selector highlighting each stream (`Messages`, `Screenshots`, `Voice`, `Financial Context`), brightening the corresponding convergence rail into the `Structured Intent Contract` preview.
3. **Scene C — Intent Firewall Comparison ([`FirewallDemoSection.tsx`](../frontend/src/components/dashboard/FirewallDemoSection.tsx)):**
   * Split comparison (`"What the customer intends."` vs `"What the transaction actually does."`) powered live by `/api/v1/reconciliations/evaluate`, lighting conflicting attributes (`direction_mismatch`, `amount_inconsistency`, `recipient_inconsistency`) with red borders across the central rules barrier.
4. **Scene D — Evidence Intelligence ([`EvidenceGraph.tsx`](../frontend/src/components/dashboard/EvidenceGraph.tsx) & [`EvidencePreviewSection.tsx`](../frontend/src/components/dashboard/EvidencePreviewSection.tsx)):**
   * Interactive 6-node SVG hierarchy (**Submitted Evidence → Extracted Context → Customer Intent → Proposed Transaction → Discrepancies → Verification Guidance**) with `Graph` / `List View` toggle, zoom (`0.8x–1.25x`), drag-to-pan, highlighted adjacent edges, and labelled synthetic preview when session history is empty.
5. **Scene E — Connected Ecosystem ([`EcosystemOrbitalSection.tsx`](../frontend/src/components/dashboard/EcosystemOrbitalSection.tsx)):**
   * Radial 5-node orbital constellation around `Trust OS Core` with SVG spokes and photon pulses, aligned via wrapper centering around each animated module button.

---

## 3. Feature Workspace Motion Identities

* **Analyses:** Fibonacci 3D-projected Canvas sphere (`IntelligenceCoreAnimation.tsx`) + `layoutId` segmented switcher + observable 5-stage tracker + staggered assessment reveal + retryable provider error surface. Never fakes intermediate progress %.
* **Intent Firewall:** Horizontal attribute-alignment rails between `Customer Intent` and `Simulated Transaction` feeding a semantic Shield Barrier (cyan/amber/red only — never green safety guarantees) + `"Simulation — No real money will move."` UPI review sheet.
* **Evidence:** Recharts actual session telemetry bar chart + 6-node interactive graph/list + `Observed Excerpts & Facts` vs `Interpretations & Missing Info` + `User Confirmation Controls`.
* **Alerts:** `AnimatedNumber` count badge, `layoutId` severity filters, `AnimatePresence` expandable investigation drawers, and radar-pulse SVG empty state.
* **Resolution:** Animated 5-stage horizontal progress track synced to `stageIndex`, manual case creator, editable draft textarea, local outcome selector, and redacted JSON report export.
