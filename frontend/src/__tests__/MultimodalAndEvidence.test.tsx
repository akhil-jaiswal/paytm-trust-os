import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AnalysesWorkspace } from '../components/workspaces/AnalysesWorkspace';
import { EvidenceGraph } from '../components/dashboard/EvidenceGraph';
import { MotionSettingsProvider } from '../context/MotionContext';

describe('MASTER 02 Multimodal & Evidence Graph', () => {
  it('supports switching between Message, Screenshot, Voice, and Manual Context modes', async () => {
    render(
      <MotionSettingsProvider>
        <AnalysesWorkspace
          analyses={[]}
          session={{
            workspace_code: 'DEMO-M201',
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

    await user.click(screen.getByRole('button', { name: /^Screenshot$/i }));
    expect(
      await screen.findByText(/Drop synthetic\/redacted screenshot \(PNG, JPEG, WebP up to 4 MB\)/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Voice$/i }));
    expect(await screen.findByText(/Speech input unavailable here/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Manual Context$/i }));
    expect(await screen.findByLabelText(/Expected Amount \(INR\)/i)).toBeInTheDocument();
  });

  it('renders interactive EvidenceGraph nodes and updates detail panel on selection', async () => {
    render(
      <MotionSettingsProvider>
        <EvidenceGraph
          assessmentState="significant_discrepancy"
          nodes={[
            {
              id: 'evidence',
              label: 'Evidence',
              subtitle: 'Minimized Text',
              detail: 'Buyer asked to enter UPI PIN.',
              items: ['Quote 1'],
              tone: 'ice',
            },
            {
              id: 'intent',
              label: 'Customer Intent',
              subtitle: 'Receive Refund',
              detail: 'Customer expects incoming refund.',
              items: ['Incoming'],
              tone: 'cyan',
            },
            {
              id: 'transaction',
              label: 'Transaction Details',
              subtitle: 'Collect Request',
              detail: 'Debits INR 2,500.',
              items: ['Debit'],
              tone: 'amber',
            },
            {
              id: 'discrepancy',
              label: 'Discrepancy',
              subtitle: 'Direction Conflict',
              detail: 'Incoming vs outgoing conflict.',
              items: ['DIRECTION_MISMATCH'],
              tone: 'red',
            },
            {
              id: 'guidance',
              label: 'Guidance',
              subtitle: 'Safe Steps',
              detail: 'Never enter UPI PIN to receive funds.',
              items: ['Pause'],
              tone: 'cyan',
            },
          ]}
        />
      </MotionSettingsProvider>,
    );

    expect(screen.getByText('Incoming vs outgoing conflict.')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByText('Guidance'));
    expect(screen.getByText('Never enter UPI PIN to receive funds.')).toBeInTheDocument();

    // Accessible List View alternative
    await user.click(screen.getByRole('button', { name: /List View/i }));
    expect(
      screen.getByRole('list', { name: /Evidence relationship accessible hierarchy list/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Graph$/i }));
  });
});
