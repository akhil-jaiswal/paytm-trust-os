# Paytm Trust OS — Performance & Optimization Report (MASTER 03)

> **Measurement Honesty Policy:** Every figure below was recorded directly from production builds (`vite build`) and live headless Chromium Playwright measurements (`perf-metrics.json`) on macOS (`1440×900` desktop & `390×844` mobile). Software-composited headless frame rates are reported transparently rather than inflated to `60.0 FPS`.

---

## 1. Optimization Techniques Applied

1. **Dynamic Library Splitting (`import('three')` inside `ParticleShield3D.tsx`):**
   * `three` is **not** part of the initial hero entry chunk (`index-*.js`). It loads asynchronously only when `supportsWebGL()` succeeds and the user mounts scroll sections, keeping initial hero JS decoupled (`~439 kB` total, `148.8 kB` gzip) and `DashboardScrollSections` compact (`35.99 kB` / `10.75 kB` gzip).
2. **Lazy Workspace Chunks (`React.lazy` in `App.tsx`):**
   * All five secondary workspaces (`Analyses`, `Intent Firewall`, `Evidence`, `Alerts`, `Resolution`) load strictly on demand with lightweight `WorkspaceSkeleton` fallback.
3. **Adaptive Particle Counts & Pixel Ratio Clamping:**
   * Desktop renders `2,100` WebGL points (`950` compact mobile), capped at `Math.min(window.devicePixelRatio || 1, 2)` and disabling MSAA antialiasing on compact screens.
4. **Off-Screen, Paused & Background-Tab Throttling:**
   * `useViewportReplay` halts Three.js RAF loops immediately when Scene A scrolls out of view.
   * `MotionContext` listens for `visibilitychange` (`document.hidden`), pausing HTML5 `<video>`, canvas loops, WebGL frames, and GSAP timelines immediately in background tabs.
5. **Zero Canvas / WebGL Leaks:**
   * Repeated upward/downward scroll cycles verified in Playwright confirm `postLoopCanvases = 2` (exact expected count: `1` background ambient canvas + `1` Scene A WebGL canvas).
6. **Compressed Media Assets:**
   * Seamless 24.2s 1080p looping hero video occupies `3.2 MiB` (`1,121 kbps` H.264 `+faststart`).

---

## 2. Measured Production Bundle Breakdown (`npm run build`)

| Chunk / Asset | Raw Size | Gzip Size | Notes |
| :--- | :---: | :---: | :--- |
| `index-*.js` (Core Shell + Hero + Nav) | `439.26 kB` | `148.81 kB` | Immediate first-screen load |
| `DashboardScrollSections-*.js` | `35.99 kB` | `10.75 kB` | Scroll scenes wrapper (excluding `three`) |
| `three.module-*.js` (Dynamic WebGL chunk) | `742.28 kB` | `187.43 kB` | Loaded on demand when WebGL supported |
| `EvidenceWorkspace-*.js` (incl. `recharts`) | `418.71 kB` | `119.44 kB` | Lazy workspace chunk |
| `AnalysesWorkspace-*.js` | `38.04 kB` | `10.13 kB` | Lazy workspace chunk |
| `IntentFirewallWorkspace-*.js` | `20.64 kB` | `4.88 kB` | Lazy workspace chunk |
| `ResolutionWorkspace-*.js` | `9.31 kB` | `3.19 kB` | Lazy workspace chunk |
| `AlertsWorkspace-*.js` | `7.30 kB` | `2.41 kB` | Lazy workspace chunk |
| `index-*.css` | `60.12 kB` | `10.52 kB` | Tailwind CSS v4 + design tokens |
| **Total Build Time** (`tsc -b && vite build`) | **225 ms** | — | Zero TypeScript / lint errors |

---

## 3. Measured Live Chromium Runtime Telemetry

Collected during MASTER 03 E2E execution against `http://localhost:5179` backed by Uvicorn + PostgreSQL:

| Metric | Measured Value | Measurement Conditions |
| :--- | :---: | :--- |
| WebGL Availability (`webgl2`/`webgl`) | **`true`** | Headless Chromium (Desktop `1440×900`) |
| Scene A 3D Shield FPS (Unrecorded) | **`50.8 FPS`** (`19.69 ms` avg frame, `50 ms` max, `61` frames / `1.2s`) | Unrecorded headless Chromium over `1920×1080` video + translucent glass layers |
| Scene A 3D Shield FPS (During VP8 Video Capture) | **`43.4 FPS`** (`23.06 ms` avg frame, `33.4 ms` max, `44` frames / `1.0s`) | Simultaneous Playwright `1280×800` VP8 video encoding in headless mode |
| DOMContentLoaded / Load Complete | **`207 ms` / `209 ms`** | Local Vite dev server transfer (`1357` B doc transfer) |
| Total Scrollable Height (`1440×900`) | **`4,906 px`** | `5.45×` viewport height across Hero + Scenes A–E |
| Canvas Count After 3 Scroll Replay Loops | **`2`** | Zero leaked canvas/WebGL contexts (`1` ambient + `1` Scene A) |
| Mobile Horizontal Overflow (`390×844`) | **`false`** (`0 px` overflow) | Verified responsive stacking without clipping |

### Honest Performance Note
Headless Chromium renders composited GPU layers (`<video>` + `backdrop-filter: blur` + Three.js WebGL `Points`) slower than native hardware browser VSync and dropped to `43.4 FPS` when also software-encoding a `.webm` walkthrough video; in unrecorded Chromium Scene A measured `50.8 FPS`. Native hardware-composited MacBook Air Safari/Chrome DevTools timeline frame logs were not separately captured in this automated session and remain straightforward to inspect interactively if desired.
