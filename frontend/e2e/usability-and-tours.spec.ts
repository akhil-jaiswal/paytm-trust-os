import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/akhiljaiswal/.gemini/antigravity/brain/b58cb441-ab1a-48db-872d-afdbda925138/scratch';

test.describe('Paytm Trust OS — Final Targeted Polish Smoke Verification', () => {
  test('verifies TrustBot tour invitation, light TrustBot chat UI, no More Options/Check Link, simplified Voice, and Stage 4-5 payment safety flow', async ({
    page,
  }) => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('503')) consoleErrors.push(text);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);

    // 1. Page-specific TrustBot Tour Invitation above TrustBot with ONLY "Not Now | Start Tour"
    await expect(page.getByText('Welcome! Let me show you around.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Not Now' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start Tour' })).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/polish-tour-invite-1440.png` });

    // Start Tour -> Navigate Steps -> Finish / Skip
    await page.getByRole('button', { name: 'Start Tour' }).click();
    await expect(page.getByText('Step 1 of 4')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Protect the decision', exact: true })).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/polish-tour-step-1440.png` });

    await page.getByRole('button', { name: /^Next$/i }).click();
    await expect(page.getByText('Step 2 of 4')).toBeVisible();
    await page.getByRole('button', { name: /^Skip$/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // 2. Open Redesigned Light TrustBot Panel -> Verify Welcome state & zero Check Link/clutter
    await page.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i }).click();
    await expect(page.getByRole('region', { name: /TrustBot Chat Panel/i })).toBeVisible();
    await expect(page.getByText('Your Payment Safety Guide').first()).toBeVisible();
    await expect(page.getByText('How can I help you today?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Take a Tour' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check a Payment' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Understand a Warning' })).toBeVisible();
    await expect(page.getByPlaceholder('Ask TrustBot...')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Check Link/i })).toHaveCount(0);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${ARTIFACT_DIR}/polish-trustbot-panel-1440.png` });
    await page.getByRole('button', { name: /Minimize TrustBot/i }).click();

    // 3. Navigate to Analyses -> Automatic Analyses invitation appears; verify More Options removed & Voice simplified
    await page
      .getByRole('navigation', { name: /Primary Trust OS Navigation/i })
      .getByRole('button', { name: 'Analyses' })
      .click();
    await expect(
      page.getByText('Let me show you how to check a suspicious payment.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Not Now' }).click();

    await expect(page.getByText(/More options/i)).toHaveCount(0);
    await expect(page.getByLabel(/Context Channel/i)).toHaveCount(0);
    await expect(page.getByLabel(/Input Language/i)).toHaveCount(0);
    await expect(page.getByLabel(/Response Language/i)).toHaveCount(0);

    await page.getByRole('button', { name: /^Voice$/i }).click();
    await expect(page.getByRole('button', { name: /Speak/i })).toBeVisible();
    await expect(page.getByText(/Browser Speech Capture/i)).toHaveCount(0);
    await expect(page.getByText(/I confirm this transcribed context/i)).toHaveCount(0);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${ARTIFACT_DIR}/polish-voice-simplified-1440.png` });

    // 4. Mocked Check Payment -> HOLD — HIGH RISK
    await page.route('**/api/v1/analyses', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'polish-ana-1',
            persisted: true,
            input_mode: 'voice_transcript',
            channel: 'conversation',
            language: 'auto',
            detected_language: 'en',
            response_language: 'auto',
            redaction_applied: false,
            redacted_fields: [],
            input_excerpt: 'Buyer sent QR to receive 2500 INR refund.',
            has_image: false,
            ai_provider: 'gemini',
            ai_model: 'gemini-3.5-flash-lite',
            ai_latency_ms: 350,
            extracted_intent: {
              intended_action: 'receive_refund',
              intended_direction: 'incoming',
              claimed_purpose: 'Receive ₹2,500 refund via QR code',
              expected_outcome: 'Receive ₹2,500 refund',
              stated_amount_inr: 2500,
              stated_counterparty: 'Marketplace Buyer',
              stated_upi_id: null,
              detected_language: 'en',
              urgency_pressure_detected: true,
              authority_impersonation_detected: false,
              secrecy_or_screen_share_detected: false,
              observed_facts: ['Asked to scan QR code to receive refund.'],
              ai_interpretations: ['Pay-to-receive pattern detected.'],
              manipulation_tactics: ['Pay-to-receive QR prompt'],
              supporting_evidence_quotes: ['scan QR code to receive ₹2,500'],
              missing_information: [],
              uncertainty_notes: [],
              uncertainty_status: 'clear',
              risk_level: 'high',
              assessment_state: 'significant_discrepancy',
              verification_guidance: ['Never scan a QR code or enter PIN to receive money.'],
              summary: 'Scanning an outgoing QR code to receive money is unsafe.',
            },
            risk_level: 'high',
            assessment_state: 'significant_discrepancy',
            flagged: true,
            detected_urls: [],
            reconciliation: null,
            created_at: new Date().toISOString(),
          }),
        });
        return;
      }
      await route.continue();
    });

    await page
      .getByLabel(/Spoken Payment Transcript/i)
      .fill('Buyer sent QR code claiming scan and enter PIN to receive ₹2,500 refund.');
    await page.getByRole('button', { name: /^Check Payment$/i }).click();
    await expect(page.getByText('HOLD — HIGH RISK')).toBeVisible();

    // 5. Intent Firewall deterministic comparison & clean labels
    await page.getByRole('button', { name: /^Intent Firewall$/i }).click();
    await expect(
      page.getByText("Let's compare what you expect with what the payment would do."),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Not Now' }).click();
    await page.getByRole('button', { name: /^Compare Payment Details$/i }).click();
    await expect(page.getByText(/You could lose ₹2,500 instead of receiving it\./i)).toBeVisible();

    // Mobile 390px sanity check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);

    // Clear session records cleanly
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTitle('Anonymous Isolated Demo Workspace').click();
    await page.getByRole('button', { name: /Clear Session Records/i }).click();

    expect(consoleErrors).toEqual([]);
  });
});
