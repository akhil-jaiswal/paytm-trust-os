import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AnalysesWorkspace } from '../components/workspaces/AnalysesWorkspace';
import { MotionSettingsProvider } from '../context/MotionContext';
import { ApiError, trustApi } from '../lib/api';

describe('AnalysesWorkspace', () => {
  it('displays transparent AI provider error and retry button when credentials are missing', async () => {
    const spy = vi
      .spyOn(trustApi, 'analyzeText')
      .mockRejectedValue(
        new ApiError(
          503,
          'AI_PROVIDER_NOT_CONFIGURED',
          'Live Gemini AI credentials are not configured on the backend.',
          true,
        ),
      );

    render(
      <MotionSettingsProvider>
        <AnalysesWorkspace
          analyses={[]}
          session={{
            workspace_code: 'DEMO-99AA',
            ai_configured: false,
            ai_provider: 'gemini',
            ai_model: 'gemini-3.5-flash-lite',
            prototype_label: 'Prototype • AI Key Needed',
            disclaimer: 'Independent hackathon prototype designed for the Paytm ecosystem.',
          }}
          onAnalysisCreated={vi.fn().mockResolvedValue(undefined)}
          onAnalysisDeleted={vi.fn().mockResolvedValue(undefined)}
          onSendToFirewall={vi.fn()}
          onInspectEvidence={vi.fn()}
        />
      </MotionSettingsProvider>,
    );

    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText(/Message, Conversation, or Scenario Description/i),
      'Please approve INR 2500 collect request to receive your refund.',
    );
    await user.click(screen.getByRole('button', { name: /^Check Payment$/i }));

    expect(await screen.findByText(/AI_PROVIDER_NOT_CONFIGURED/)).toBeInTheDocument();
    expect(screen.getAllByText(/We could not complete this check\./i).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText('Live Gemini AI credentials are not configured on the backend.').length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();

    spy.mockRestore();
  });

  it('distinctly labels standalone Gemini risk assessments separately from canonical deterministic verdicts', async () => {
    const spy = vi.spyOn(trustApi, 'analyzeText').mockResolvedValueOnce({
      id: 'standalone-1',
      persisted: true,
      input_mode: 'text',
      channel: 'text',
      language: 'auto',
      detected_language: 'en',
      response_language: 'auto',
      redaction_applied: false,
      redacted_fields: [],
      input_excerpt: 'Third Wave Coffee counter payment INR 340.',
      has_image: false,
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      ai_latency_ms: 190,
      extracted_intent: {
        intended_action: 'pay_merchant',
        intended_direction: 'outgoing',
        claimed_purpose: 'Pay cafe bill',
        expected_outcome: 'Pay INR 340 at cafe',
        stated_amount_inr: 340,
        stated_counterparty: 'Third Wave Coffee',
        stated_upi_id: 'thirdwave@paytm',
        urgency_pressure_detected: false,
        authority_impersonation_detected: false,
        secrecy_or_screen_share_detected: false,
        manipulation_tactics: [],
        supporting_evidence_quotes: [],
        missing_information: [],
        uncertainty_notes: [],
        risk_level: 'low',
        assessment_state: 'no_discrepancy_detected',
        verification_guidance: ['Verify merchant counter name.'],
        summary: 'No manipulation cues detected in message.',
      },
      risk_level: 'low',
      assessment_state: 'no_discrepancy_detected',
      verdict_label: null,
      assessment_authority: 'ai_assessment',
      flagged: false,
      detected_urls: [],
      reconciliation: null,
      created_at: new Date().toISOString(),
    });

    render(
      <MotionSettingsProvider>
        <AnalysesWorkspace
          analyses={[]}
          session={{
            workspace_code: 'DEMO-99AA',
            ai_configured: true,
            ai_provider: 'gemini',
            ai_model: 'gemini-3.5-flash-lite',
            prototype_label: 'Prototype • AI Ready',
            disclaimer: 'Independent hackathon prototype designed for the Paytm ecosystem.',
          }}
          onAnalysisCreated={vi.fn().mockResolvedValue(undefined)}
          onAnalysisDeleted={vi.fn().mockResolvedValue(undefined)}
          onSendToFirewall={vi.fn()}
          onInspectEvidence={vi.fn()}
        />
      </MotionSettingsProvider>,
    );

    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText(/Message, Conversation, or Scenario Description/i),
      'Paying INR 340 at Third Wave Coffee counter QR.',
    );
    await user.click(screen.getByRole('button', { name: /^Check Payment$/i }));

    expect(await screen.findByText('Standalone AI Risk Assessment')).toBeInTheDocument();
    expect(screen.getByText('AI SCREEN: NO RED FLAGS NOTED')).toBeInTheDocument();
    expect(
      screen.getByText(/not a canonical deterministic SAFE \/ CAUTION \/ HOLD verdict/i),
    ).toBeInTheDocument();

    spy.mockRestore();
  });
});
