import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/akhiljaiswal/.gemini/antigravity/brain/b58cb441-ab1a-48db-872d-afdbda925138/scratch';

test.describe('Paytm Trust OS — MASTER 01 E2E Verification', () => {
  test('renders cinematic dashboard, verifies motion controls, firewall persistence, error handling, and mobile layout', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Expect 503 network console entry only during explicit unconfigured-AI test
        if (!text.includes('503')) {
          consoleErrors.push(text);
        }
      }
    });

    await page.goto('/', { waitUntil: 'networkidle' });

    // 1. Immediate cinematic dashboard without login wall
    await expect(
      page.getByRole('heading', { name: /Protect the decision/i }),
    ).toBeVisible();
    await expect(
      page.getByText('Independent hackathon prototype designed for the Paytm ecosystem.'),
    ).toBeVisible();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('—');

    // Wait briefly for video frame / poster paint and entrance stagger
    await page.waitForTimeout(800);

    // Capture fresh desktop dashboard screenshot for comparison with reference
    await page.screenshot({
      path: `${ARTIFACT_DIR}/desktop-dashboard-fresh.png`,
      fullPage: false,
    });

    // 2. Global Pause / Resume animation control
    const pauseBtn = page.getByRole('button', { name: /Pause animations/i });
    await pauseBtn.click();
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');
    const isVideoPaused = await page.evaluate(() => {
      const video = document.querySelector('video');
      return video ? video.paused : true;
    });
    expect(isVideoPaused).toBe(true);

    await page.getByRole('button', { name: /Resume animations/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'false');

    // 3. Navigate via Secondary CTA ("View Live Demo") -> Intent Firewall & Interactive Sandbox
    await page.getByRole('button', { name: /View Live Demo/i }).click();
    await expect(page.getByText('Simulation — No real money will move.')).toBeVisible();

    await page.getByRole('button', { name: /Run Intent Firewall Check/i }).click();
    await expect(
      page.getByText(/Payment direction conflict/i),
    ).toBeVisible();

    // Record simulated user decision ("Pause & Verify")
    await page.getByRole('button', { name: /Pause & Verify/i }).click();
    await expect(page.getByText('paused to verify')).toBeVisible();
    await page.screenshot({
      path: `${ARTIFACT_DIR}/desktop-intent-firewall.png`,
      fullPage: false,
    });

    // 4. Verify Alerts & Resolution & Evidence tabs reflect actual session records
    await page.getByRole('button', { name: /^Alerts/i }).click();
    await expect(page.getByText('Intent Firewall Mismatch Detected')).toBeVisible();

    await page.getByRole('button', { name: /^Resolution$/i }).click();
    await expect(page.getByText('Avoided Unsafe Payment').first()).toBeVisible();

    // 5. Verify Analyses error transparency & retry UI cleanly (plus live or unconfigured outcome)
    await page.getByRole('button', { name: /^Analyses$/i }).click();
    await page.getByRole('button', { name: /Refund Collect Trap/i }).click();

    let interceptOnce = true;
    await page.route('**/api/v1/analyses', async (route) => {
      if (route.request().method() === 'POST' && interceptOnce) {
        interceptOnce = false;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'AI_PROVIDER_UNAVAILABLE',
              message: 'Transient provider error check.',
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
    await expect(page.getByRole('button', { name: /Retry/i })).toBeVisible();

    // 6. Return to Dashboard -> verify real DB stats updated & entrance animations replay cleanly
    await page.getByRole('button', { name: /^Dashboard$/i }).click();
    await expect(page.getByTestId('stat-intent-mismatches')).toContainText('1');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('100.0%');

    // Reload page -> verify anonymous session persistence across reload
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('stat-intent-mismatches')).toContainText('1');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('100.0%');

    // 7. Mobile viewport screenshot & layout check (no horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(hasHorizontalOverflow).toBe(false);
    await page.screenshot({
      path: `${ARTIFACT_DIR}/mobile-dashboard.png`,
      fullPage: false,
    });

    // 8. Reduced-motion emulation check
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');

    // Clean up test session data
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTitle('Anonymous Isolated Demo Workspace').click();
    await page.getByRole('button', { name: /Clear Session Records/i }).click();
    await expect(page.getByTestId('stat-intent-mismatches')).toContainText('0');

    expect(consoleErrors).toEqual([]);
  });
});
