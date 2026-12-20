import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IntentFirewallWorkspace } from '../components/workspaces/IntentFirewallWorkspace';
import { MotionSettingsProvider } from '../context/MotionContext';
import { trustApi } from '../lib/api';

describe('IntentFirewallWorkspace', () => {
  it('displays simulation notice and runs deterministic reconciliation through API', async () => {
    const spy = vi.spyOn(trustApi, 'runReconciliation').mockResolvedValue({
      id: 'rec-1',
      analysis_id: null,
      intended_action: 'receive_refund',
      intended_direction: 'incoming',
      intended_amount_inr: 2500,
      intended_recipient: 'Classifieds Buyer Refund',
      proposed_flow_type: 'collect_request',
      proposed_amount_inr: 2500,
      proposed_recipient_name: 'Vikram S.',
      proposed_upi_id: 'vikram.pay91@okaxis',
      proposed_note: 'Approve to receive refund',
      mismatch_detected: true,
      mismatches: [
        {
          rule_code: 'DIRECTION_MISMATCH',
          category: 'direction_mismatch',
          severity: 'high',
          title: 'Payment direction conflict (Expecting credit vs debit flow)',
          explanation: 'Refund claims never require approving a debit collect request.',
        },
      ],
      overall_verdict: 'mismatch_detected',
      safety_disclaimer:
        'Simulation & deterministic check only. Absence of detected rule conflicts does not prove safety.',
      sandbox_user_decision: 'pending',
      created_at: new Date().toISOString(),
    });

    const onChanged = vi.fn().mockResolvedValue(undefined);
    render(
      <MotionSettingsProvider>
        <IntentFirewallWorkspace
          linkedAnalysis={null}
          reconciliations={[]}
          onReconciliationChanged={onChanged}
        />
      </MotionSettingsProvider>,
    );

    expect(screen.getByText('Simulation — No real money will move.')).toBeInTheDocument();
    expect(screen.getByText('WHAT YOU EXPECTED')).toBeInTheDocument();
    expect(screen.getByText('WHAT WOULD HAPPEN')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Compare Payment Details/i }));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/Main reason: Payment direction conflict \(Expecting credit vs debit flow\)/i),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/HOLD: You could lose ₹2,500 instead of receiving it\./i),
    ).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();

    spy.mockRestore();
  });

  it('supports receive_payment action mapped to incoming and renders backend canonical verdict_label', async () => {
    const spy = vi.spyOn(trustApi, 'runReconciliation').mockResolvedValue({
      id: 'rec-2',
      analysis_id: 'an-2',
      intended_action: 'receive_payment',
      intended_direction: 'incoming',
      intended_amount_inr: 25000,
      intended_recipient: 'Marketplace Buyer',
      proposed_flow_type: 'qr_scan',
      proposed_amount_inr: 25000,
      proposed_recipient_name: 'Vikram Demo',
      proposed_upi_id: 'vikram@paytm',
      proposed_note: 'Laptop sale',
      mismatch_detected: false,
      mismatches: [],
      overall_verdict: 'caution_incomplete',
      assessment_state: 'verification_recommended',
      verdict_label: 'CAUTION',
      safety_disclaimer: 'Simulated only.',
      sandbox_user_decision: 'pending',
      created_at: new Date().toISOString(),
    });

    render(
      <MotionSettingsProvider>
        <IntentFirewallWorkspace
          linkedAnalysis={null}
          reconciliations={[]}
          onReconciliationChanged={vi.fn().mockResolvedValue(undefined)}
        />
      </MotionSettingsProvider>,
    );

    const user = userEvent.setup();
    await user.selectOptions(
      screen.getByLabelText(/What did you want to do\?/i),
      'receive_payment',
    );
    expect(
      (screen.getByLabelText(/Receive or send money\?/i) as HTMLSelectElement).value,
    ).toBe('incoming');

    await user.click(screen.getByRole('button', { name: /Compare Payment Details/i }));
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        intended_action: 'receive_payment',
        intended_direction: 'incoming',
      }),
    );
    // Uses backend canonical verdict_label directly (CAUTION)
    expect(await screen.findByText('CAUTION')).toBeInTheDocument();

    spy.mockRestore();
  });
});
