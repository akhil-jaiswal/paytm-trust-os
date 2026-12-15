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

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Run Intent Firewall Check/i }));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText('Payment direction conflict (Expecting credit vs debit flow)'),
    ).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();

    spy.mockRestore();
  });
});
