import { expect, test } from '@playwright/test';

test.describe('TrustBot Zero-Quota Chat Layout Regression', () => {
  test('verifies light TrustBot chat drawer fits cleanly without clipping or Check Link', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route('**/api/v1/trustbot/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reply: 'Never authorize an outgoing QR or payment link when expecting money IN.',
          safety_state: 'red',
          status_label: 'Hold — risk detected',
          suggested_workspace: 'intent-firewall',
          verification_steps: ['Compare expected vs outgoing payment in Intent Firewall.'],
          uncertainty_note: 'Based on scenario context.',
          ai_provider: 'gemini',
          ai_model: 'gemini-3.5-flash-lite',
          ai_latency_ms: 42,
        }),
      });
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i }).click();

    const drawer = page.getByRole('region', { name: /TrustBot Chat Panel/i });
    await expect(drawer).toBeVisible();
    await expect(page.getByRole('tab', { name: /Check Link/i })).toHaveCount(0);

    await page.getByLabel(/Allow TrustBot to review questions with AI/i).check();
    await page.getByPlaceholder('Ask TrustBot...').fill('Is paying to receive a refund safe?');
    await page.getByRole('button', { name: /Send message to TrustBot/i }).click();
    await expect(
      drawer.getByText('Never authorize an outgoing QR or payment link when expecting money IN.'),
    ).toBeVisible();

    const chatBoxOk = await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 2);
    expect(chatBoxOk).toBe(true);
  });
});
