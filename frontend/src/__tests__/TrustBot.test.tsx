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

describe('TrustBot Light UI & Conversational Flow', () => {
  it('renders light TrustBot launcher and redesigned chat panel without Check Link, enforces explicit consent, and tracks states', async () => {
    const statusSpy = vi.spyOn(trustApi, 'getTrustBotStatus').mockResolvedValue({
      ai_configured: true,
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      reputation_configured: false,
      reputation_provider: 'unconfigured',
      workspace_code: 'DEMO-TB01',
    });

    const chatSpy = vi.spyOn(trustApi, 'trustBotChat').mockResolvedValue({
      reply: 'A refund should never require authorizing an outgoing QR code or payment link.',
      safety_state: 'amber',
      status_label: 'Caution',
      suggested_workspace: 'intent-firewall',
      verification_steps: ['Check official app directly.'],
      uncertainty_note: 'Recipient identity not independently verified.',
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      ai_latency_ms: 185,
    });

    render(
      <MotionSettingsProvider>
        <TrustBotProvider>
          <Harness />
        </TrustBotProvider>
      </MotionSettingsProvider>,
    );

    // Closed launcher is text-free and circular
    const launcher = screen.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i });
    expect(launcher).toBeInTheDocument();
    expect(launcher.textContent?.trim()).toBe('');

    // Pointer tracking inside SVG avatar without error
    act(() => {
      fireEvent.pointerMove(window, { clientX: 600, clientY: 200 });
    });

    const user = userEvent.setup();

    // Real-time event reaction -> Red Hold state + proactive bubble
    await user.click(screen.getByRole('button', { name: /Trigger Mismatch Event/i }));
    expect(screen.getByRole('img', { name: /TrustBot avatar indicator \(red\)/i })).toBeInTheDocument();
    expect(screen.getByText('Hold — payment mismatch')).toBeInTheDocument();

    // Open redesigned TrustBot panel -> Header shows TrustBot + Your Payment Safety Guide
    await user.click(launcher);
    expect(screen.getByRole('region', { name: /TrustBot Chat Panel/i })).toBeInTheDocument();
    expect(screen.getAllByText('TrustBot').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Your Payment Safety Guide')).toBeInTheDocument();

    // Welcome screen shows centered greeting + 3 quick actions, and NO Check Link / AI Guardian tabs
    expect(screen.getByText('How can I help you today?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take a Tour' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check a Payment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Understand a Warning' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Check Link/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /AI Guardian/i })).not.toBeInTheDocument();

    // Consent is never granted silently; sending without checking asks user first
    const input = screen.getByPlaceholderText('Ask TrustBot...');
    await user.type(input, 'Is paying to receive a refund safe?');
    await user.click(screen.getByRole('button', { name: /Send message to TrustBot/i }));
    expect(
      await screen.findByText(/Please allow TrustBot to check your question with AI first\./i),
    ).toBeInTheDocument();
    expect(chatSpy).not.toHaveBeenCalled();

    // Opt in cleanly and send message
    await user.click(
      screen.getByLabelText(/Allow TrustBot to review questions with AI/i),
    );
    await user.click(screen.getByRole('button', { name: /Send message to TrustBot/i }));
    expect(
      await screen.findByText('A refund should never require authorizing an outgoing QR code or payment link.'),
    ).toBeInTheDocument();

    // Minimize drawer via single minimize button
    await user.click(screen.getByRole('button', { name: /Minimize TrustBot/i }));

    statusSpy.mockRestore();
    chatSpy.mockRestore();
  });

  it('forwards 8-turn history, selected incident IDs, and hands off complaint draft to Resolution without extra AI call', async () => {
    const statusSpy = vi.spyOn(trustApi, 'getTrustBotStatus').mockResolvedValue({
      ai_configured: true,
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      reputation_configured: false,
      reputation_provider: 'unconfigured',
      workspace_code: 'DEMO-TB02',
    });

    const draftText =
      'EDITABLE COMPLAINT DRAFT (FOR USER REVIEW — NOT AUTOMATICALLY SUBMITTED):\n- Amount: ₹18,000';
    const chatSpy = vi.spyOn(trustApi, 'trustBotChat').mockResolvedValue({
      reply: draftText,
      safety_state: 'red',
      status_label: 'Hold — risk detected',
      suggested_workspace: 'resolution',
      verification_steps: ['Dial 1930'],
      uncertainty_note: 'Draft only.',
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      ai_latency_ms: 95,
    });

    const onOpenComplaint = vi.fn();
    const onNavigate = vi.fn();

    function SeededHarness() {
      const bot = useTrustBot();
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              bot.appendMessages(
                Array.from({ length: 10 }, (_, idx) => ({
                  id: `seed-${idx}`,
                  role: idx % 2 === 0 ? 'user' : 'assistant',
                  content: `Turn ${idx}`,
                  created_at: new Date().toISOString(),
                })),
              )
            }
          >
            Seed History
          </button>
          <TrustBotWidget
            activeTab="intent-firewall"
            selectedAnalysisId="an-99"
            selectedReconciliationId="rc-99"
            onNavigate={onNavigate}
            onStartDetailedAnalysis={vi.fn()}
            onOpenComplaintInResolution={onOpenComplaint}
          />
        </div>
      );
    }

    render(
      <MotionSettingsProvider>
        <TrustBotProvider>
          <SeededHarness />
        </TrustBotProvider>
      </MotionSettingsProvider>,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Seed History' }));
    await user.click(screen.getByRole('button', { name: /Toggle TrustBot AI Financial Guardian/i }));
    await user.click(screen.getByLabelText(/Allow TrustBot to review questions with AI/i));
    await user.type(screen.getByPlaceholderText('Ask TrustBot...'), 'Generate a complaint');
    await user.click(screen.getByRole('button', { name: /Send message to TrustBot/i }));

    expect(chatSpy).toHaveBeenCalledTimes(1);
    const callArg = chatSpy.mock.calls[0][0];
    expect(callArg.history).toHaveLength(8);
    expect(callArg.analysis_id).toBe('an-99');
    expect(callArg.reconciliation_id).toBe('rc-99');

    const openBtn = await screen.findByRole('button', { name: /Open in Resolution/i });
    await user.click(openBtn);
    expect(onOpenComplaint).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: draftText,
        analysis_id: 'an-99',
        reconciliation_id: 'rc-99',
      }),
    );
    expect(onNavigate).toHaveBeenCalledWith('resolution');
    expect(chatSpy).toHaveBeenCalledTimes(1); // no duplicate Gemini request!

    statusSpy.mockRestore();
    chatSpy.mockRestore();
  });
});
