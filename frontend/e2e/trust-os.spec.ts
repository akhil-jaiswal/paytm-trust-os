import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/akhiljaiswal/.gemini/antigravity/brain/b58cb441-ab1a-48db-872d-afdbda925138/scratch';

// Minimal 1x1 valid PNG bytes for synthetic upload E2E check
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC';

test.describe('Paytm Trust OS — MASTER 02 + Scroll Experience E2E Verification', () => {
  test('verifies hero preservation, 5 scroll sections with replay, multimodal upload, 5 workspaces, motion controls, and mobile layout', async ({
    page,
  }) => {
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
    await page.waitForTimeout(700);

    // 1. MASTER 01 Hero preservation & scroll cue
    await expect(page.getByRole('heading', { name: /Protect the decision/i })).toBeVisible();
    await expect(page.getByText('Scroll to explore Trust OS')).toBeVisible();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('—');
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-desktop-hero.png` });

    // 2. Scroll down through all 5 added Dashboard sections & capture screenshots
    await page.getByText('Scroll to explore Trust OS').click();
    await page.waitForTimeout(900);
    await expect(page.getByRole('heading', { name: /Intelligence that understands/i })).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-desktop-shield.png` });

    await page.getByText('What the customer intends.').scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await expect(page.getByText('What the transaction actually does.')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-desktop-firewall-split.png` });

    await page.getByText('Understand before you pay.').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await expect(page.getByRole('button', { name: /Start New Analysis/i })).toBeVisible();

    // Verify scroll-out and scroll-back replay on Section 01 without console errors
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.getByText('Scroll to explore Trust OS').click();
    await page.waitForTimeout(700);
    await expect(page.getByRole('heading', { name: /Intelligence that understands/i })).toBeVisible();

    // 3. Global Motion Pause / Resume
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: /Pause animations/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');
    const videoPaused = await page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? v.paused : true;
    });
    expect(videoPaused).toBe(true);
    await page.getByRole('button', { name: /Resume animations/i }).click();

    // 4. Analyses Workspace: Multimodal tabs, screenshot validation, error/retry UI, live/API flow
    await page.getByRole('button', { name: /^New Analysis$/i }).click();
    await expect(page.getByText('Intelligence Region')).toBeVisible();

    // Test Voice permission/fallback UI & Screenshot tab validation
    await page.getByRole('button', { name: /^Voice$/i }).click();
    await expect(
      page.getByText(/Browser Speech Capture|Text Transcript Fallback/i),
    ).toBeVisible();
    await expect(page.getByText(/I confirm this transcribed context is accurate/i)).toBeVisible();

    await page.getByRole('button', { name: /^Screenshot$/i }).click();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: 'synthetic-upi-prompt.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await expect(page.getByAltText('Uploaded payment context preview')).toBeVisible();

    // Confirm synthetic checkbox & enter short notes
    await page
      .getByLabel(/I confirm this screenshot is synthetic or manually redacted/i)
      .check();
    await page
      .getByLabel(/Optional Notes Alongside Screenshot/i)
      .fill('Synthetic UPI collect prompt asking INR 2,500 to receive refund.');

    // Intercept 1 request with 503 to verify error+retry UI, then allow real backend Gemini call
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

    // Wait for genuine Gemini result (or unconfigured error if key missing)
    await expect(page.getByText('AI Assessment Summary')).toBeVisible({ timeout: 35_000 });
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-desktop-analyses.png` });

    // 5. Intent Firewall & Sandbox
    await page.getByRole('button', { name: /Check in Intent Firewall & Sandbox/i }).click();
    await expect(page.getByText('Simulation — No real money will move.')).toBeVisible();
    await page.getByRole('button', { name: /Run Intent Firewall Check/i }).click();
    await expect(page.getByText(/Payment direction conflict/i)).toBeVisible();
    await page.getByRole('button', { name: /Pause & Verify/i }).click();
    await expect(page.getByText('paused to verify')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-desktop-firewall-workspace.png` });

    // 6. Evidence Workspace (Interactive Graph + User Confirmation)
    await page.getByRole('button', { name: /^Evidence$/i }).click();
    await expect(page.getByText('Evidence Relationship Map')).toBeVisible();
    await page.getByText('User Confirmation Controls').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: /Save User Confirmation/i }).click();
    await expect(page.getByText('User-confirmed details saved cleanly.')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-desktop-evidence.png` });

    // 7. Alerts Workspace
    await page.getByRole('button', { name: /^Alerts/i }).click();
    await expect(page.getByText('Alerts Derived from Completed Assessments')).toBeVisible();
    const markReviewed = page.getByRole('button', { name: /Mark as Reviewed/i }).first();
    if (await markReviewed.isVisible()) {
      await markReviewed.click();
    }

    // 8. Resolution Workspace (5-stage animated timeline)
    await page.getByRole('button', { name: /^Resolution$/i }).click();
    await expect(page.getByText('Stage 01')).toBeVisible();
    await expect(page.getByText('Avoided Unsafe Payment').first()).toBeVisible();

    // 9. Return to Dashboard -> verify stats updated from live session activity
    await page.getByRole('button', { name: /^Dashboard$/i }).click();
    await page.waitForTimeout(700);
    await expect(page.getByTestId('stat-total-analyses')).toContainText('1');
    await expect(page.getByTestId('stat-intent-mismatches')).toContainText('1');
    await expect(page.getByTestId('stat-resolution-rate')).toContainText('100.0%');

    // 10. Mobile viewport check & screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(mobileOverflow).toBe(false);
    await page.screenshot({ path: `${ARTIFACT_DIR}/master02-mobile-hero.png` });

    // 11. Reduced-motion emulation check
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');

    // 12. Clean up test session data
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTitle('Anonymous Isolated Demo Workspace').click();
    await page.getByRole('button', { name: /Clear Session Records/i }).click();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');

    expect(consoleErrors).toEqual([]);
  });
});
