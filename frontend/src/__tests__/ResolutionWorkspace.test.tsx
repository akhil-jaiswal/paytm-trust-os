import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResolutionWorkspace } from '../components/workspaces/ResolutionWorkspace';
import { MotionSettingsProvider } from '../context/MotionContext';
import { trustApi } from '../lib/api';
import type { ResolutionCase } from '../types/trust';

function makeCase(overrides: Partial<ResolutionCase> = {}): ResolutionCase {
  return {
    id: 'case-1',
    analysis_id: null,
    reconciliation_id: null,
    incident_description: 'Urgent KYC alert requested INR 1999 payment to unblock wallet.',
    complaint_draft: 'PERSONAL REPORT DRAFT: Urgent KYC alert for INR 1999.',
    status: 'open',
    workflow_stage: 2,
    draft_reviewed_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('ResolutionWorkspace 3-Step Report Fraud Flow', () => {
  it('supports urgent money-lost notice, AI email generation, draft editing, reporting guidance, and local status updates', async () => {
    const user = userEvent.setup();
    const updateSpy = vi
      .spyOn(trustApi, 'updateResolution')
      .mockResolvedValue(
        makeCase({
          workflow_stage: 4,
          complaint_draft: 'Subject: Suspected UPI Fraud\n\nEdited draft.',
        }),
      );
    const prepareSpy = vi.spyOn(trustApi, 'prepareReportEmail').mockResolvedValueOnce({
      detected_language: 'English',
      extracted_facts: ['Caller asked for INR 1999 to unblock wallet.'],
      missing_information: ['Transaction UTR / reference number'],
      email_subject: 'Suspected UPI Payment Fraud Report — INR 1999',
      email_body:
        'Dear Sir/Madam,\n\nI am reporting a suspected KYC scam involving INR 1999.\nTransaction Reference: [INSERT UTR]\n\nPlease investigate.',
      official_recipient_guidance:
        'Send only to a verified fraud desk email from your bank or official Paytm help section.',
      firewall_verdict_preserved: null,
      ai_provider: 'gemini',
      ai_model: 'gemini-3.5-flash-lite',
      ai_latency_ms: 140,
    });

    const onChanged = vi.fn().mockResolvedValue(undefined);
    render(
      <MotionSettingsProvider>
        <ResolutionWorkspace
          resolutions={[makeCase()]}
          onResolutionsChanged={onChanged}
        />
      </MotionSettingsProvider>,
    );

    // 3 essential steps are visible without clutter
    expect(screen.getByText(/1\. Select a checked transaction or enter details/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Can you tell us how the fraud happened\?/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Your complaint email & official reporting steps/i)).toBeInTheDocument();

    // Urgent money-lost toggle shows 1930 priority alert immediately
    await user.click(screen.getByLabelText(/Money has already left my account/i));
    expect(screen.getByRole('alert')).toHaveTextContent(/1930/);

    // AI consent is strictly opt-in by default
    const consentCheckbox = screen.getByLabelText(/Allow AI to prepare a complaint email/i);
    expect(consentCheckbox).not.toBeChecked();
    await user.click(consentCheckbox);

    // Generate complaint email via AI
    await user.click(screen.getByRole('button', { name: /Generate Complaint Email/i }));
    expect(prepareSpy).toHaveBeenCalledTimes(1);
    const textarea = await screen.findByLabelText(/Editable Complaint Email/i);
    expect((textarea as HTMLTextAreaElement).value).toContain(
      'Subject: Suspected UPI Payment Fraud Report — INR 1999',
    );

    // Edit draft & save
    await user.clear(textarea);
    await user.type(textarea, 'Updated complaint email draft.');
    await user.click(screen.getByRole('button', { name: /Save Draft/i }));
    expect(updateSpy).toHaveBeenCalledWith('case-1', {
      complaint_draft: 'Updated complaint email draft.',
      confirm_review: true,
    });

    // Reporting guidance & local status
    expect(screen.getByText(/How to report officially/i)).toBeInTheDocument();
    expect(screen.getAllByText(/https:\/\/cybercrime\.gov\.in\//i).length).toBeGreaterThanOrEqual(1);

    await user.selectOptions(screen.getByLabelText(/Final case status/i), 'reported_by_user');
    await user.click(screen.getByRole('button', { name: /Save Status/i }));
    expect(updateSpy).toHaveBeenCalledWith('case-1', { status: 'reported_by_user' });

    prepareSpy.mockRestore();
    updateSpy.mockRestore();
  });

  it('saves a TrustBot complaint handoff as a new draft without overwriting existing cases or calling AI', async () => {
    const user = userEvent.setup();
    const prepareSpy = vi.spyOn(trustApi, 'prepareReportEmail');
    const createSpy = vi.spyOn(trustApi, 'createResolution').mockResolvedValue(
      makeCase({
        id: 'case-handoff',
        analysis_id: 'an-99',
        reconciliation_id: 'rc-99',
        complaint_draft: 'EDITABLE COMPLAINT DRAFT\n- Reported Circumstances: Account freeze call',
      }),
    );
    const onConsume = vi.fn();

    render(
      <MotionSettingsProvider>
        <ResolutionWorkspace
          resolutions={[makeCase({ id: 'existing-case' })]}
          onResolutionsChanged={vi.fn().mockResolvedValue(undefined)}
          pendingComplaintHandoff={{
            id: 'handoff-1',
            draft: 'EDITABLE COMPLAINT DRAFT\n- Reported Circumstances: Account freeze call',
            analysis_id: 'an-99',
            reconciliation_id: 'rc-99',
            created_at: new Date().toISOString(),
          }}
          onConsumeComplaintHandoff={onConsume}
        />
      </MotionSettingsProvider>,
    );

    expect(screen.getByRole('region', { name: /TrustBot Complaint Draft Handoff/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Save as New Editable Draft/i }));

    expect(prepareSpy).not.toHaveBeenCalled();
    expect(createSpy).toHaveBeenCalledWith({
      analysis_id: 'an-99',
      reconciliation_id: 'rc-99',
      incident_description: 'Account freeze call',
      complaint_draft: 'EDITABLE COMPLAINT DRAFT\n- Reported Circumstances: Account freeze call',
    });
    expect(onConsume).toHaveBeenCalledTimes(1);

    prepareSpy.mockRestore();
    createSpy.mockRestore();
  });
});
