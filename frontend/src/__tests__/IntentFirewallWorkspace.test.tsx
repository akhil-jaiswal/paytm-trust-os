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

  it('starts clean without demo contamination when no analysis is linked, and populates demo data only via preset click', async () => {
    render(
      <MotionSettingsProvider>
        <IntentFirewallWorkspace
          linkedAnalysis={null}
          reconciliations={[]}
          onReconciliationChanged={vi.fn().mockResolvedValue(undefined)}
        />
      </MotionSettingsProvider>,
    );

    expect((screen.getByLabelText(/Expected Amount \(INR\)/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Who were you expecting\?/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Recipient name/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Recipient UPI ID/i) as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(/COLLECT REQUEST/i)).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Pay-to-Receive QR \/ Link/i }));
    expect((screen.getByLabelText(/Expected Amount \(INR\)/i) as HTMLInputElement).value).toBe('2500');
    expect((screen.getByLabelText(/Who were you expecting\?/i) as HTMLInputElement).value).toBe(
      'Classifieds Buyer',
    );
  });

  it('preserves AI-extracted and user-entered data when changing payment type and invalidates stale verdict', async () => {
    const spy = vi.spyOn(trustApi, 'runReconciliation').mockResolvedValue({
      id: 'rec-olx',
      analysis_id: 'olx-analysis-1',
      intended_action: 'receive_payment',
      intended_direction: 'incoming',
      intended_amount_inr: 25000,
      intended_recipient: 'OLX Buyer',
      proposed_flow_type: 'pay_intent',
      proposed_amount_inr: 25000,
      proposed_recipient_name: 'Rahul Demo',
      proposed_upi_id: 'rahul.demo@paytm',
      proposed_note: 'Laptop payment',
      mismatch_detected: true,
      mismatches: [
        {
          rule_code: 'DIRECTION_MISMATCH',
          category: 'direction_mismatch',
          severity: 'high',
          title: 'Payment direction conflict',
          explanation: 'Expecting incoming money vs outgoing payment.',
        },
      ],
      overall_verdict: 'mismatch_detected',
      assessment_state: 'significant_discrepancy',
      verdict_label: 'HOLD',
      safety_disclaimer: 'Full simulation and safety limitation details.',
      sandbox_user_decision: 'pending',
      created_at: new Date().toISOString(),
    });

    const onActiveChange = vi.fn();
    render(
      <MotionSettingsProvider>
        <IntentFirewallWorkspace
          linkedAnalysis={{
            id: 'olx-analysis-1',
            persisted: true,
            channel: 'conversation',
            language: 'hinglish',
            redaction_applied: false,
            redacted_fields: [],
            input_excerpt: 'Maine OLX par apna laptop ₹25,000 mein becha hai.',
            ai_provider: 'gemini',
            ai_model: 'gemini-3.5-flash-lite',
            ai_latency_ms: 120,
            extracted_intent: {
              intended_action: 'receive_payment',
              intended_direction: 'incoming',
              claimed_purpose: 'Laptop sale on OLX',
              stated_amount_inr: 25000,
              stated_counterparty: 'OLX Buyer',
              stated_upi_id: 'buyer@okaxis',
              urgency_pressure_detected: false,
              authority_impersonation_detected: false,
              secrecy_or_screen_share_detected: false,
              manipulation_tactics: [],
              supporting_evidence_quotes: [],
              uncertainty_notes: [],
              risk_level: 'high',
              assessment_state: 'significant_discrepancy',
              verification_guidance: [],
              summary: 'OLX laptop sale',
            },
            risk_level: 'high',
            assessment_state: 'significant_discrepancy',
            flagged: true,
            reconciliation: null,
            created_at: new Date().toISOString(),
          }}
          reconciliations={[]}
          onReconciliationChanged={vi.fn().mockResolvedValue(undefined)}
          onActiveReconciliationChange={onActiveChange}
        />
      </MotionSettingsProvider>,
    );

    const user = userEvent.setup();
    // Initial AI-extracted values preserved with zero copying into proposed fields
    expect((screen.getByLabelText(/Expected Amount \(INR\)/i) as HTMLInputElement).value).toBe('25000');
    expect((screen.getByLabelText(/Who were you expecting\?/i) as HTMLInputElement).value).toBe(
      'OLX Buyer',
    );
    expect((screen.getByLabelText(/Type of payment request/i) as HTMLSelectElement).value).toBe(
      'unknown',
    );
    expect((screen.getByLabelText(/Amount Shown \(INR\)/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Recipient name/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Recipient UPI ID/i) as HTMLInputElement).value).toBe('');

    // User enters proposed amount, recipient & note
    await user.type(screen.getByLabelText(/Amount Shown \(INR\)/i), '25000');
    await user.type(screen.getByLabelText(/Recipient name/i), 'Rahul Demo');
    await user.type(screen.getByLabelText(/Recipient UPI ID/i), 'rahul.demo@paytm');
    await user.click(screen.getByRole('button', { name: /Optional notes & call details/i }));
    await user.type(screen.getByLabelText(/UPI Purpose Note Shown/i), 'Laptop payment');

    // Run comparison -> shows HOLD + shortened disclaimer with expandable full disclaimer
    await user.click(screen.getByRole('button', { name: /Compare Payment Details/i }));
    expect(await screen.findByText('HOLD')).toBeInTheDocument();
    expect(screen.getByText(/Full safety disclaimer/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Simulation only — no real money moves\. No mismatch does not guarantee safety\./i),
    ).toBeInTheDocument();

    // Change payment type to QR Payment -> MUST preserve ALL fields AND invalidate stale HOLD result!
    await user.selectOptions(screen.getByLabelText(/Type of payment request/i), 'qr_scan');
    expect((screen.getByLabelText(/Expected Amount \(INR\)/i) as HTMLInputElement).value).toBe('25000');
    expect((screen.getByLabelText(/Amount Shown \(INR\)/i) as HTMLInputElement).value).toBe('25000');
    expect((screen.getByLabelText(/Who were you expecting\?/i) as HTMLInputElement).value).toBe(
      'OLX Buyer',
    );
    expect((screen.getByLabelText(/Recipient name/i) as HTMLInputElement).value).toBe('Rahul Demo');
    expect((screen.getByLabelText(/Recipient UPI ID/i) as HTMLInputElement).value).toBe(
      'rahul.demo@paytm',
    );
    expect((screen.getByLabelText(/UPI Purpose Note Shown/i) as HTMLInputElement).value).toBe(
      'Laptop payment',
    );
    expect((screen.getByLabelText(/Call \/ Chat Context Notes/i) as HTMLInputElement).value).toBe(
      'Maine OLX par apna laptop ₹25,000 mein becha hai.',
    );
    expect(screen.getByText('Ready to Reconcile')).toBeInTheDocument();
    expect(onActiveChange).toHaveBeenLastCalledWith(null);

    // Re-running keeps linked analysis_id and updated flow_type
    await user.click(screen.getByRole('button', { name: /Compare Payment Details/i }));
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        analysis_id: 'olx-analysis-1',
        intended_action: 'receive_payment',
        intended_direction: 'incoming',
        intended_amount_inr: 25000,
        intended_recipient: 'OLX Buyer',
        proposed_flow_type: 'qr_scan',
        proposed_amount_inr: 25000,
        proposed_recipient_name: 'Rahul Demo',
        proposed_upi_id: 'rahul.demo@paytm',
        proposed_note: 'Laptop payment',
        context_notes: 'Maine OLX par apna laptop ₹25,000 mein becha hai.',
      }),
    );

    spy.mockRestore();
  });
});
