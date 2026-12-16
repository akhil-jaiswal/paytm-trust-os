import { expect, test } from '@playwright/test';

const ARTIFACT_DIR =
  '/Users/akhiljaiswal/.gemini/antigravity/brain/b58cb441-ab1a-48db-872d-afdbda925138/scratch';

test.describe('TrustBot Zero-Quota UI Layout & Stacking Regression', () => {
  test('verifies TrustBot drawer fits cleanly within panel bounds without horizontal clipping or bleed-through', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Route TrustBot AI endpoints to deterministic local fixtures so 0 live Gemini quota is spent
    await page.route('**/api/v1/trustbot/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reply:
            'A UPI Collect request pulls money from your account when you enter your PIN. Legitimate refunds credit automatically without PIN approval.',
          safety_state: 'red',
          status_label: 'Potential danger detected',
          suggested_workspace: 'intent-firewall',
          verification_steps: [
            'Check the debit vs credit flow inside Intent Firewall.',
            'Do not enter your UPI PIN to receive funds.',
          ],
          uncertainty_note: 'Based on synthetic scenario context.',
          provider: 'gemini',
          model: 'gemini-3.5-flash-lite',
          latency_ms: 42,
        }),
      });
    });

    await page.route('**/api/v1/trustbot/url-check', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          redacted_url: 'http://paytm-kyc-refund.example.com/claim?otp=REDACTED',
          domain: 'paytm-kyc-refund.example.com',
          scheme: 'http',
          safety_state: 'red',
          status_label: 'Potential danger detected',
          reputation_provider: 'none',
          reputation_status: 'unavailable',
          reputation_message: 'Reputation verification unavailable (no external reputation key configured).',
          indicators: [
            {
              code: 'INSECURE_HTTP_SCHEME',
              severity: 'high',
              title: 'Unencrypted HTTP link',
              explanation: 'Sensitive financial flows should not rely on plain HTTP.',
            },
            {
              code: 'POTENTIAL_BRAND_IMPERSONATION',
              severity: 'high',
              title: 'Financial/brand keywords in unverified domain',
              explanation: 'Domain uses payment/KYC keywords without verified authority.',
            },
          ],
          ai_explanation:
            'This unencrypted HTTP domain pairs financial and KYC keywords with an OTP parameter. Treat as potentially dangerous and never enter credentials.',
          missing_information: ['Verified external threat feed reputation unavailable.'],
          verification_guidance: ['Verify requests only inside the official app dispute section.'],
          safety_caveat: 'No discrepancy or clean lexical scan is a guarantee of safety.',
          provider: 'gemini',
          model: 'gemini-3.5-flash-lite',
          latency_ms: 38,
        }),
      });
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await page
      .getByRole('navigation', { name: /Primary Trust OS Navigation/i })
      .getByRole('button', { name: 'Intent Firewall' })
      .click();
    await page.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i }).click();

    const drawer = page.getByRole('region', { name: /TrustBot AI Financial Guardian Panel/i });
    await expect(drawer).toBeVisible();

    await page
      .getByPlaceholder(/Ask TrustBot about this payment context/i)
      .fill('Why is approving a collect request unsafe for receiving a refund?');
    await page.getByRole('button', { name: /Send message to TrustBot/i }).click();
    await expect(drawer.getByText('TrustBot AI')).toBeVisible();

    // Verify zero horizontal clipping inside drawer container
    const chatBoxOk = await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 2);
    expect(chatBoxOk).toBe(true);
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-chat.png` });

    await page.getByRole('tab', { name: /Check Link/i }).click();
    await page
      .getByPlaceholder(/verify-payment/i)
      .fill('http://paytm-kyc-refund.example.com/claim?otp=112233');
    await page.getByRole('button', { name: /^Check Link$/i }).click();
    await expect(page.getByText('Contextual AI Explanation')).toBeVisible();

    const urlBoxOk = await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 2);
    expect(urlBoxOk).toBe(true);
    await page.screenshot({ path: `${ARTIFACT_DIR}/masterfinal-trustbot-url-red.png` });
  });
});
