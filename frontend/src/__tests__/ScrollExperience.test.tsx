import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DashboardScrollSections } from '../components/DashboardScrollSections';
import { MotionSettingsProvider } from '../context/MotionContext';
import { trustApi } from '../lib/api';

describe('DashboardScrollSections', () => {
  it('renders all 5 connected Trust OS scroll sections and functional navigation CTAs', async () => {
    const evalSpy = vi.spyOn(trustApi, 'evaluateReconciliationStateless').mockResolvedValue({
      id: null,
      analysis_id: null,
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
          explanation: 'Refund cannot require a debit prompt.',
        },
      ],
      overall_verdict: 'mismatch_detected',
      assessment_state: 'significant_discrepancy',
      safety_disclaimer: 'No discrepancy detected does not mean safe.',
      sandbox_user_decision: null,
      created_at: null,
    });

    const onNavigate = vi.fn();
    render(
      <MotionSettingsProvider>
        <DashboardScrollSections analyses={[]} onNavigate={onNavigate} />
      </MotionSettingsProvider>,
    );

    expect(screen.getByText(/Intelligence that understands/i)).toBeInTheDocument();
    expect(
      screen.getByText(/From unstructured evidence to structured payment intent/i),
    ).toBeInTheDocument();
    expect(screen.getByText('What the customer intends.')).toBeInTheDocument();
    expect(screen.getByText('What the transaction actually does.')).toBeInTheDocument();
    expect(screen.getByText('Understand before you pay.')).toBeInTheDocument();

    const user = userEvent.setup();
    // Interactive modality switching in Scene B
    await user.click(screen.getByRole('button', { name: /Screenshots/i }));
    expect(screen.getByText(/Screenshots Stream Transformation/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Try AI Analysis/i }));
    expect(onNavigate).toHaveBeenCalledWith('analyses');

    await user.click(screen.getByRole('button', { name: /Launch Intent Firewall/i }));
    expect(onNavigate).toHaveBeenCalledWith('intent-firewall');

    evalSpy.mockRestore();
  });
});
