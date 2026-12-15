# Paytm Trust OS — Motion System Architecture (MASTER 03)

> **Principle:** Every motion system in Paytm Trust OS is unified under one reactive governance provider (`MotionSettingsProvider`), serves financial decision comprehension, replays cleanly across workspace/viewport transitions, and stops decorative loops whenever paused, backgrounded, or configured with `prefers-reduced-motion`.

---

## 1. Unified Motion Architecture

### Motion Governance (`MotionContext.tsx` & `motionState.ts`)
* `effectivelyPaused` derives strictly from: `userPaused || prefersReducedMotion || documentHidden`.
* Listeners synchronize automatically with:
  1. Top navigation **Motion Pause/Resume** button (`togglePaused()`),
  2. OS/browser `prefers-reduced-motion: reduce` (`MediaQueryList` `'change'` event),
  3. Browser tab backgrounding (`document.addEventListener('visibilitychange', ...)`).
* Reflects globally via `document.documentElement.setAttribute('data-animations-paused', ...)` and Framer Motion `<MotionConfig reducedMotion={userPaused ? 'always' : 'user'}>`.
* Also exposes `dashboardReplayToken` + `triggerDashboardReplay()` so returning from any feature workspace replays coordinated dashboard entrances without browser reload.

### Shared Scroll Replay Engine (`useViewportReplay.ts`)
* Uses `IntersectionObserver` (`threshold = 0.16`, `rootMargin = '-40px 0px -40px 0px'`).
* Tracks `hasExitedRef` so each exit (`!isIntersecting`) resets `inView = false`, and re-entering increments `visitKey`.
* Ensures repeated upward and downward scroll transitions replay Scene A (3D Shield), Scene B (Multimodal Paths), Scene C (Intent vs Transaction Split), Scene D (6-Node Evidence Graph), and Scene E (Orbital Spokes) without spawning duplicate timelines or canvases.

---

## 2. Coordinated Libraries & Separation of Responsibilities

| Layer / Module | Library | Role |
| :--- | :--- | :--- |
| App Shell, Page Routing & Segmented Pills | `motion` (`motion/react`) | `AnimatePresence mode="wait"`, shared `layoutId` pills (`TopNav`, `Analyses`, `Alerts`), accordion height transitions |
| Micro-Brand Shield Draw & Halo | `gsap` (`gsap.context`) | SVG stroke perimeter draw-in on replay (`TrustShieldLogo`) + reverstable pulse timeline |
| Scene A 3D Shield | `three` (dynamic `import('three')`) + Canvas 2D fallback | Volumetric WebGL `THREE.Points` particle shield + 2D Canvas projection fallback when WebGL is unavailable |
| Analyses Neural Core | HTML5 2D Canvas | Projected Fibonacci-sphere lattice responding dynamically to `idle`, `evidence_attached`, `processing`, `complete`, and `error` |
| Graph Conduits & Spoke Pulses | SVG + CSS / SMIL `<animateMotion>` | Highlighted curve tracing in `EvidenceGraph`, `MultimodalShowcaseSection`, and `EcosystemOrbitalSection` |
| Cyan Sweep & Ambient Glow | CSS keyframes (`index.css`) | `@supports` gradient sweep (`.trust-cyan-illuminate`), halted automatically under `.ambient-animated` / `[data-animations-paused='true']` |

---

## 3. Navigation, Browser History & Scroll Restoration (`App.tsx`)

* Workspace navigation synchronizes cleanly with browser history via URL hash state (`#analyses`, `#intent-firewall`, `#evidence`, `#alerts`, `#resolution`) and `popstate`, supporting Back/Forward navigation with zero page reloads.
* Per-tab scroll positions (`scrollPositionsRef`) are preserved for Back/Forward returns, while direct workspace selection scrolls cleanly to top (`y = 0`) and dismisses stale transient toast banners (`setToast(null)`).

---

## 4. Accessibility & Cleanup Guarantees

* **Global Pause Halt:** Stopping motion immediately pauses `<video>`, cancels `requestAnimationFrame` loops, pauses GSAP timelines, hides SVG pulse `<animateMotion>` elements, and halts CSS `.ambient-animated` / `.trust-cyan-illuminate` keyframes.
* **Resource Disposal:** Three.js `BufferGeometry`, `PointsMaterial`, `CanvasTexture`, `RingGeometry`, `MeshBasicMaterial`, `WebGLRenderer.dispose()`, canvas DOM nodes, Resize/Pointer listeners, and GSAP contexts all clean up deterministically inside React effect destructors.
* **Accessible Alternatives:** `EvidenceGraph` exposes both keyboard-navigable SVG nodes (`tabIndex`, Enter/Space) and a dedicated **List View** toggle alongside zoom (`0.8x–1.25x`), pan, and reset controls.
