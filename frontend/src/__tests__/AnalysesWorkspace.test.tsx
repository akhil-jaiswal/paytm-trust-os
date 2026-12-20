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
});
