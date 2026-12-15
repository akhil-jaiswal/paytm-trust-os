import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/akhiljaiswal/.gemini/antigravity/brain/b58cb441-ab1a-48db-872d-afdbda925138/scratch';

// Minimal 10x10 valid PNG bytes for synthetic upload E2E check
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC';

test.describe('Paytm Trust OS — MASTER 03 Cinematic Motion & Functional E2E Verification', () => {
  test('verifies hero preservation, 5 scroll scenes, replay, FPS, WebGL/canvas, 5 workspaces, Back/Forward, motion pause, and mobile layout', async ({
    page,
  }) => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('503')) {
          consoleErrors.push(text);
        }
      }
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(750);

    // 1. Direct dashboard load, Hero preservation & vertical scroll height check
    await expect(page.getByRole('heading', { name: /Protect the decision/i })).toBeVisible();
    await expect(page.getByText('Scroll to explore Trust OS')).toBeVisible();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('—');
    const scrollDimensions = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(scrollDimensions.scrollHeight).toBeGreaterThan(scrollDimensions.innerHeight * 2);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-hero.png` });

    // 2. Scroll Scene A (3D Particle Shield) + measure real RAF FPS & canvas count
    await page.getByText('Scroll to explore Trust OS').click();
    await page.waitForTimeout(1050);
    await expect(page.getByRole('heading', { name: /Intelligence that understands/i })).toBeVisible();

    const scenePerf = await page.evaluate(
      () =>
        new Promise<{
          fps: number;
          avgFrameMs: number;
          maxFrameMs: number;
          frames: number;
          canvasCount: number;
          hasWebGL: boolean;
        }>((resolve) => {
          const probe = document.createElement('canvas');
          const hasWebGL = Boolean(probe.getContext('webgl2') || probe.getContext('webgl'));
          const canvasCount = document.querySelectorAll('canvas').length;
          const deltas: number[] = [];
          let last = performance.now();
          const start = last;
          const step = (now: number) => {
            deltas.push(now - last);
            last = now;
            if (now - start < 1000) {
              requestAnimationFrame(step);
            } else {
              const sum = deltas.reduce((a, b) => a + b, 0);
              const avg = sum / Math.max(deltas.length, 1);
              const max = Math.max(...deltas, 0);
              const fps = Number(((deltas.length * 1000) / Math.max(sum, 1)).toFixed(1));
              resolve({
                fps,
                avgFrameMs: Number(avg.toFixed(2)),
                maxFrameMs: Number(max.toFixed(2)),
                frames: deltas.length,
                canvasCount,
                hasWebGL,
              });
            }
          };
          requestAnimationFrame(step);
        }),
    );
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-scene-a-shield.png` });

    // 3. Scroll Scenes B, C, D, E + capture each scene
    await page.getByText(/From unstructured evidence to structured payment intent/i).scrollIntoViewIfNeeded();
    await page.waitForTimeout(650);
    await page.getByRole('button', { name: /Screenshots/i }).click();
    await expect(page.getByText(/Screenshots Stream Transformation/i)).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-scene-b-multimodal.png` });

    await page.getByText('What the customer intends.').scrollIntoViewIfNeeded();
    await page.waitForTimeout(650);
    await expect(page.getByText('What the transaction actually does.')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-scene-c-firewall.png` });

    await page.getByText(/Traceable reasoning from evidence to verification/i).scrollIntoViewIfNeeded();
    await page.waitForTimeout(650);
    await expect(page.getByText(/Synthetic Demonstration/i)).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-scene-d-evidence.png` });

    await page.getByText('Understand before you pay.').scrollIntoViewIfNeeded();
    await page.waitForTimeout(650);
    await expect(page.getByRole('button', { name: /Start New Analysis/i })).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-scene-e-ecosystem.png` });

    // 4. Repeated upward/downward scroll replay stress check (ensure no duplicated canvas elements)
    for (let i = 0; i < 3; i += 1) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(220);
      await page.getByText('Scroll to explore Trust OS').click();
      await page.waitForTimeout(450);
    }
    const postLoopCanvases = await page.evaluate(() => document.querySelectorAll('canvas').length);
    expect(postLoopCanvases).toBeLessThanOrEqual(2); // 1 background ambient + 1 Scene A shield

    // 5. Global Motion Pause / Resume verification
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: /Pause animations/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');
    const videoPaused = await page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? v.paused : true;
    });
    expect(videoPaused).toBe(true);
    await page.getByRole('button', { name: /Resume animations/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'false');

    // 6. Analyses Workspace (Idle state -> Voice UI -> Screenshot -> Error Retry -> Live Gemini Result)
    await page.getByRole('button', { name: /^New Analysis$/i }).click();
    await expect(page.getByText('Intelligence Region')).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-analyses-idle.png` });

    await page.getByRole('button', { name: /^Voice$/i }).click();
    await expect(
      page.getByText(/Browser Speech Capture|Text Transcript Fallback/i),
    ).toBeVisible();

    await page.getByRole('button', { name: /^Screenshot$/i }).click();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: 'synthetic-upi-prompt.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await expect(page.getByAltText('Uploaded payment context preview')).toBeVisible();
    await page
      .getByLabel(/I confirm this screenshot is synthetic or manually redacted/i)
      .check();
    await page
      .getByLabel(/Optional Notes Alongside Screenshot/i)
      .fill('Synthetic UPI collect prompt asking INR 2,500 to receive refund.');

    let failOnce = true;
    await page.route('**/api/v1/analyses/multimodal', async (route) => {
      if (route.request().method() === 'POST' && failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'AI_PROVIDER_UNAVAILABLE',
              message: 'Transient E2E retry verification.',
              retryable: true,
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByRole('button', { name: /Analyze Payment Intent/i }).click();
    await expect(page.getByText('AI_PROVIDER_UNAVAILABLE')).toBeVisible();
    await page.getByRole('button', { name: /Retry/i }).click();

    await expect(page.getByText('AI Assessment Summary')).toBeVisible({ timeout: 35_000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-analyses-complete.png` });

    // 7. Intent Firewall & Sandbox
    await page.getByRole('button', { name: /Check in Intent Firewall & Sandbox/i }).click();
    await expect(page.getByText('Simulation — No real money will move.')).toBeVisible();
    await page.getByRole('button', { name: /Run Intent Firewall Check/i }).click();
    await expect(page.getByText(/Payment direction conflict/i)).toBeVisible();
    await page.getByRole('button', { name: /Pause & Verify/i }).click();
    await expect(page.getByText('paused to verify')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-firewall.png` });

    // 8. Evidence Workspace (6-Node Hierarchy + Accessible List View + Confirmation)
    await page.getByRole('button', { name: /^Evidence$/i }).click();
    await expect(page.getByText('Evidence Relationship Map')).toBeVisible();
    await page.getByRole('button', { name: /List View/i }).click();
    await expect(
      page.getByRole('list', { name: /Evidence relationship accessible hierarchy list/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: /^Graph$/i }).click();
    await page.getByText('User Confirmation Controls').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: /Save User Confirmation/i }).click();
    await expect(page.getByText('User-confirmed details saved cleanly.')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-evidence.png` });

    // 9. Alerts Workspace
    await page.getByRole('button', { name: /^Alerts/i }).click();
    await expect(page.getByText('Alerts Derived from Completed Assessments')).toBeVisible();
    const markReviewed = page.getByRole('button', { name: /Mark as Reviewed/i }).first();
    if (await markReviewed.isVisible()) {
      await markReviewed.click();
    }
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-alerts.png` });

    // 10. Resolution Workspace
    await page.getByRole('button', { name: /^Resolution$/i }).click();
    await expect(page.getByText('Stage 01')).toBeVisible();
    await expect(page.getByText('Avoided Unsafe Payment').first()).toBeVisible();
    await page.waitForTimeout(680);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-desktop-resolution.png` });

    // 11. Browser Back / Forward navigation continuity check
    await page.goBack();
    await expect(page.getByText('Alerts Derived from Completed Assessments')).toBeVisible();
    await page.goForward();
    await expect(page.getByText('Manage Case Outcomes & Editable Drafts')).toBeVisible();

    // 12. Return to Dashboard -> verify hero entrance replay & updated telemetry
    await page.getByRole('button', { name: /^Dashboard$/i }).click();
    await page.waitForTimeout(650);
    await expect(page.getByTestId('stat-total-analyses')).toContainText('1');
    await expect(page.getByTestId('stat-intent-mismatches')).toContainText('1');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('100.0%');

    // Collect navigation timing
    const navTiming = await page.evaluate(() => {
      const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      return entry
        ? {
            domContentLoadedMs: Math.round(entry.domContentLoadedEventEnd),
            loadCompleteMs: Math.round(entry.loadEventEnd),
            transferSizeBytes: entry.transferSize,
          }
        : null;
    });

    // 13. Mobile 390x844 check & screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(mobileOverflow).toBe(false);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master03-mobile-hero.png` });

    // 14. Reduced-motion check
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');

    // 15. Clean up session records
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTitle('Anonymous Isolated Demo Workspace').click();
    await page.getByRole('button', { name: /Clear Session Records/i }).click();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');

    fs.writeFileSync(
      `${ARTIFACT_DIR}/perf-metrics.json`,
      JSON.stringify(
        {
          measuredAtIso: new Date().toISOString(),
          viewport: { desktop: '1440x900', mobile: '390x844' },
          scenePerf,
          navTiming,
          scrollDimensions,
          postLoopCanvases,
          mobileOverflow,
        },
        null,
        2,
      ),
    );

    expect(consoleErrors).toEqual([]);
  });
});
