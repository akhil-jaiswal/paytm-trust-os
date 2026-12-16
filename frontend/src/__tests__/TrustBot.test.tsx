import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TrustBotWidget } from '../components/trustbot/TrustBotWidget';
import { MotionSettingsProvider } from '../context/MotionContext';
import { TrustBotProvider } from '../context/TrustBotContext';
import { useTrustBot } from '../context/trustBotState';
import { trustApi } from '../lib/api';

function Harness({ activeTab = 'dashboard' }: { activeTab?: 'dashboard' | 'intent-firewall' }) {
  const bot = useTrustBot();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          bot.notifyReconciliationCompleted({
            id: 'r-1',
            analysis_id: 'a-1',
            intended_action: 'receive_refund',
            intended_direction: 'incoming',
            intended_amount_inr: 2500,
            intended_recipient: 'Buyer',
            proposed_flow_type: 'collect_request',
            proposed_amount_inr: 2500,
            proposed_recipient_name: 'Vikram',
            proposed_upi_id: 'vikram@okaxis',
            proposed_note: 'Refund',
            mismatch_detected: true,
            mismatches: [
              {
                rule_code: 'DIRECTION_MISMATCH',
                category: 'direction_mismatch',
                severity: 'high',
                title: 'Payment direction conflict',
                explanation: 'Incoming refund cannot use collect request.',
              },
            ],
            overall_verdict: 'mismatch_detected',
            assessment_state: 'significant_discrepancy',
            safety_disclaimer: 'Simulated only.',
            sandbox_user_decision: 'pending',
            created_at: new Date().toISOString(),
          })
        }
      >
        Trigger Mismatch Event
      </button>
      <TrustBotWidget
        activeTab={activeTab}
        onNavigate={vi.fn()}
        onStartDetailedAnalysis={vi.fn()}
      />
    </div>
  );
}

describe('TrustBot AI Financial Guardian & URL Assessment', () => {
  it('renders SwapBot-inspired floating card, tracks eyes safely, handles controls, and reacts to safety states', async () => {
    const statusSpy = vi.spyOn(trustApi, 'getTrustBotStatus').mockResolvedValue({
      ai_configured: true,
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      reputation_configured: false,
      reputation_provider: 'unconfigured',
      workspace_code: 'DEMO-TB01',
    });

    const chatSpy = vi.spyOn(trustApi, 'trustBotChat').mockResolvedValue({
      reply: 'A refund should never ask for a UPI PIN or Collect approval.',
      safety_state: 'amber',
      status_label: 'Verification recommended',
      suggested_workspace: 'intent-firewall',
      verification_steps: ['Check official app directly.'],
      uncertainty_note: 'Merchant identity not independently verified.',
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      ai_latency_ms: 185,
    });

    const urlSpy = vi
      .spyOn(trustApi, 'checkUrlSafety')
      .mockResolvedValueOnce({
        submitted_url_redacted: 'http://paytm-kyc.example.com',
        domain: 'paytm-kyc.example.com',
        scheme: 'http',
        ssrf_blocked: false,
        safety_state: 'red',
        status_label: 'Potential danger detected',
        reputation_status: 'unavailable',
        reputation_provider: 'unconfigured',
        reputation_message: 'Reputation verification unavailable.',
        indicators: [
          {
            code: 'POTENTIAL_BRAND_IMPERSONATION',
            severity: 'high',
            title: 'Financial/brand keywords on unofficial domain',
            explanation: 'Uses paytm/kyc outside official domain.',
          },
        ],
        ai_explanation: 'Strong phishing indicators detected on unofficial domain.',
        missing_information: ['Reputation verification unavailable.'],
        verification_guidance: ['Do not open link.'],
        safety_caveat: 'No known risk detected does not guarantee safety.',
        ai_provider: 'gemini',
        ai_model: 'gemini-3.5-flash-lite',
        ai_latency_ms: 140,
      })
      .mockResolvedValueOnce({
        submitted_url_redacted: 'https://verified-merchant.example',
        domain: 'verified-merchant.example',
        scheme: 'https',
        ssrf_blocked: false,
        safety_state: 'green',
        status_label: 'No known risk detected',
        reputation_status: 'clean',
        reputation_provider: 'google_web_risk',
        reputation_message: 'Mocked clean threat lookup.',
        indicators: [],
        ai_explanation: 'No threat entries reported; still confirm merchant independently.',
        missing_information: [],
        verification_guidance: ['Confirm payee before approving payment.'],
        safety_caveat: 'No known risk detected does not guarantee safety.',
        ai_provider: 'gemini',
        ai_model: 'gemini-3.5-flash-lite',
        ai_latency_ms: 110,
      });

    render(
      <MotionSettingsProvider>
        <TrustBotProvider>
          <Harness />
        </TrustBotProvider>
      </MotionSettingsProvider>,
    );

    expect(screen.getByText('TrustBot')).toBeInTheDocument();
    expect(screen.getByText('Your AI Financial Guardian')).toBeInTheDocument();
    expect(screen.getByText('Ready to assist')).toBeInTheDocument();

    // Pointer tracking inside SVG avatar without error
    act(() => {
      fireEvent.pointerMove(window, { clientX: 600, clientY: 200 });
    });

    const user = userEvent.setup();

    // Real-time event reaction -> Red state + proactive bubble (deduplicated on quick second click)
    await user.click(screen.getByRole('button', { name: /Trigger Mismatch Event/i }));
    expect(screen.getByText('Potential danger detected')).toBeInTheDocument();
    expect(screen.getByText('Payment intent mismatch')).toBeInTheDocument();

    // Open TrustBot panel
    await user.click(screen.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i }));
    expect(
      screen.getByRole('region', { name: /TrustBot AI Financial Guardian Panel/i }),
    ).toBeInTheDocument();

    // Global motion pause toggle works directly inside TrustBot header
    await user.click(screen.getByRole('button', { name: /Pause motion from TrustBot/i }));
    expect(document.documentElement.getAttribute('data-animations-paused')).toBe('true');
    await user.click(screen.getByRole('button', { name: /Resume motion from TrustBot/i }));

    // Send AI chat prompt
    const input = screen.getByPlaceholderText(/Ask TrustBot about this payment context/i);
    await user.type(input, 'Is approving a collect prompt safe for refunds?');
    await user.click(screen.getByRole('button', { name: /Send message to TrustBot/i }));
    expect(
      await screen.findByText('A refund should never ask for a UPI PIN or Collect approval.'),
    ).toBeInTheDocument();

    // Switch to Check Link tab and test Red state + unconfigured reputation + Green verified state
    await user.click(screen.getByRole('tab', { name: /Check Link/i }));
    const linkInput = screen.getByPlaceholderText(/verify-payment/i);
    await user.type(linkInput, 'http://paytm-kyc.example.com');
    await user.click(screen.getByRole('button', { name: /^Check Link$/i }));
    expect(
      await screen.findByText('Financial/brand keywords on unofficial domain'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Reputation verification unavailable.').length).toBeGreaterThanOrEqual(
      1,
    );

    // Clear input then test green state
    await user.click(screen.getByRole('button', { name: /Clear Input/i }));
    await user.type(linkInput, 'https://verified-merchant.example');
    await user.click(screen.getByRole('button', { name: /^Check Link$/i }));
    expect(
      await screen.findByText('No threat entries reported; still confirm merchant independently.'),
    ).toBeInTheDocument();

    // Close drawer cleanly
    await user.click(screen.getByRole('button', { name: /Close TrustBot/i }));

    statusSpy.mockRestore();
    chatSpy.mockRestore();
    urlSpy.mockRestore();
  });
});
