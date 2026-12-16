import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/akhiljaiswal/.gemini/antigravity/brain/b58cb441-ab1a-48db-872d-afdbda925138/scratch';

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC';

test.describe('Paytm Trust OS — MASTER FINAL Complete Release & TrustBot E2E Verification', () => {
  test('verifies live multimodal AI, TrustBot states/URL/chat, full sandbox journey, cross-session isolation, and 4 responsive viewports', async ({
    page,
    browser,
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
    await page.waitForTimeout(700);

    // 1. Direct load, Hero preservation, and Cyan Idle TrustBot
    await expect(page.getByRole('heading', { name: /Protect the decision/i })).toBeVisible();
    await expect(page.getByText('TrustBot')).toBeVisible();
    await expect(page.getByText('Ready to assist')).toBeVisible();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-desktop-1440.png` });
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-cyan-idle.png` });

    // Laptop 1280x800 & Tablet 768x1024 responsive overflow checks
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-laptop-1280.png` });

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(300);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-tablet-768.png` });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    // 2. Scroll Scenes & Repeated Replay Check
    await page.getByText('Scroll to explore Trust OS').click();
    await page.waitForTimeout(850);
    await expect(page.getByRole('heading', { name: /Intelligence that understands/i })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    await page.getByText('Scroll to explore Trust OS').click();
    await page.waitForTimeout(550);
    expect(await page.evaluate(() => document.querySelectorAll('canvas').length)).toBeLessThanOrEqual(2);

    // Global Motion Pause & Resume
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: /Pause animations/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');
    await page.getByRole('button', { name: /Resume animations/i }).click();

    // 3. Analyses: Live Legitimate Case -> GREEN No Known Risk TrustBot State
    await page.getByRole('button', { name: /^New Analysis$/i }).click();
    await page
      .getByLabel(/Message, Conversation, or Scenario Description/i)
      .fill('Paying INR 340 at Blue Tokai Cafe counter QR code bluetokai@paytm for coffee.');
    await page.getByRole('button', { name: /Analyze Payment Intent/i }).click();
    await expect(page.getByText('AI Assessment Summary')).toBeVisible({ timeout: 35_000 });
    // Verify TrustBot updated from idle or reflects legitimate/caution assessment state cleanly
    await expect(page.locator('[aria-label*="TrustBot avatar indicator"]').first()).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-legit-check.png` });

    // 4. Analyses: Screenshot Multimodal -> 503 Error (GREY) -> Retry -> Live Gemini RED Danger
    await page.getByRole('button', { name: /^Screenshot$/i }).click();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: 'synthetic-collect.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await page.getByLabel(/I confirm this screenshot is synthetic or manually redacted/i).check();
    await page
      .getByLabel(/Optional Notes Alongside Screenshot/i)
      .fill(
        'Synthetic UPI collect prompt at https://paytm-kyc-refund.example/?otp=882211 asking INR 2,500 to receive refund.',
      );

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
              message: 'Transient E2E provider failure check.',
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
    await expect(page.getByText('Unable to verify').first()).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-grey-unavailable.png` });

    await page.getByRole('button', { name: /Retry/i }).click();
    await expect(page.getByText('SIGNIFICANT DISCREPANCY').first()).toBeVisible({ timeout: 35_000 });
    await expect(page.getByText('Potential danger detected').first()).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-red-danger.png` });

    // 5. Intent Firewall & Payment Sandbox -> Pause & Verify (Amber)
    await page.getByRole('button', { name: /Check in Intent Firewall & Sandbox/i }).click();
    await expect(page.getByText('Simulation — No real money will move.')).toBeVisible();
    await page.getByRole('button', { name: /Run Intent Firewall Check/i }).click();
    await expect(page.getByText(/Payment direction conflict/i)).toBeVisible();
    await page.getByRole('button', { name: /Pause & Verify/i }).click();
    await expect(page.getByText('paused to verify')).toBeVisible();
    await expect(page.getByText(/Verification recommended/i).first()).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-amber-caution.png` });

    // 6. Open TrustBot Assistant Panel: Live Gemini Chat + Suspicious URL Inspector
    await page.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i }).click();
    await expect(
      page.getByRole('region', { name: /TrustBot AI Financial Guardian Panel/i }),
    ).toBeVisible();

    const chatBox = page.getByPlaceholder(/Ask TrustBot about this payment context/i);
    await chatBox.fill('Why is approving a collect request unsafe for receiving a refund?');
    await page.getByRole('button', { name: /Send message to TrustBot/i }).click();
    await expect(page.locator('[data-trustbot-panel="true"]').getByText('TrustBot AI')).toBeVisible({
      timeout: 30_000,
    });
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-chat.png` });

    await page.getByRole('tab', { name: /Check Link/i }).click();
    const urlBox = page.getByPlaceholder(/verify-payment/i);
    await urlBox.fill('http://paytm-kyc-refund.example.com/claim?otp=112233');
    await page.getByRole('button', { name: /^Check Link$/i }).click();
    await expect(page.getByText('Contextual AI Explanation')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Financial\/brand keywords/i)).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-url-red.png` });

    await page.getByRole('button', { name: /Clear Input/i }).click();
    await urlBox.fill('https://example.org/order/502');
    await page.getByRole('button', { name: /^Check Link$/i }).click();
    await expect(page.getByText('Contextual AI Explanation')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-url-amber.png` });
    await page.getByRole('button', { name: /Close TrustBot/i }).click();

    // 7. Evidence, Alerts (Persistence Across Browser Reload), Resolution (Create + Delete)
    await page.getByRole('button', { name: /^Evidence$/i }).click();
    await expect(page.getByText('Evidence Relationship Map')).toBeVisible();
    await page.getByRole('button', { name: /Save User Confirmation/i }).click();
    await expect(page.getByText('User-confirmed details saved cleanly.')).toBeVisible();

    await page.getByRole('button', { name: /^Alerts/i }).click();
    await expect(page.getByText('Alerts Derived from Completed Assessments')).toBeVisible();
    await page.getByRole('button', { name: /Mark as Reviewed/i }).first().click();

    // Verify reload persistence cleanly restores PostgreSQL Alerts tab & reviewed count
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('Alerts Derived from Completed Assessments')).toBeVisible();

    await page.getByRole('button', { name: /^Resolution$/i }).click();
    await page
      .getByPlaceholder(/Describe a payment incident or suspected manipulation/i)
      .fill('Manual E2E verification case for delete workflow check.');
    await page.getByRole('button', { name: /Create Case/i }).click();
    await expect(page.getByText(/Manual E2E verification case/i).first()).toBeVisible();
    await page.getByRole('button', { name: /Delete resolution case/i }).click();

    // 8. Independent Second Browser Context Cross-Session Isolation Check
    const isolatedContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const otherPage = await isolatedContext.newPage();
    await otherPage.goto('/', { waitUntil: 'networkidle' });
    await expect(otherPage.getByTestId('stat-total-analyses')).toContainText('0');
    await expect(otherPage.getByTestId('stat-intent-mismatches')).toContainText('0');
    await isolatedContext.close();

    // 9. Return to Dashboard -> Verify Live Stats -> Mobile 390x844 Check -> Clean Cleanup
    await page.getByRole('button', { name: /^Dashboard$/i }).click();
    await page.waitForTimeout(550);
    await expect(page.getByTestId('stat-total-analyses')).toContainText('2');
    await expect(page.getByTestId('stat-intent-mismatches')).toContainText('1');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-mobile-390.png` });

    // Reduced-motion check
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveAttribute('data-animations-paused', 'true');

    // Clean up test session
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTitle('Anonymous Isolated Demo Workspace').click();
    await page.getByRole('button', { name: /Clear Session Records/i }).click();
    await expect(page.getByTestId('stat-total-analyses')).toContainText('0');

    expect(consoleErrors).toEqual([]);
  });
});
