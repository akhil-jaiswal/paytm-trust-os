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

describe('ResolutionWorkspace Stage 1-5 Workflow', () => {
  it('enforces Stage 2 -> Stage 3 -> Stage 4 -> Stage 5 cleanly and keeps Stage 5 locked until review confirmation', async () => {
    const user = userEvent.setup();
    const updateSpy = vi
      .spyOn(trustApi, 'updateResolution')
      .mockResolvedValueOnce(makeCase({ workflow_stage: 3 }))
      .mockResolvedValueOnce(makeCase({ workflow_stage: 4, complaint_draft: 'Updated report draft content.' }))
      .mockResolvedValueOnce(makeCase({ workflow_stage: 4, complaint_draft: 'Updated report draft content.' }))
      .mockResolvedValueOnce(
        makeCase({
          workflow_stage: 5,
          complaint_draft: 'Updated report draft content.',
          draft_reviewed_at: new Date().toISOString(),
          status: 'open',
        }),
      );

    const onChanged = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <MotionSettingsProvider>
        <ResolutionWorkspace
          resolutions={[makeCase()]}
          onResolutionsChanged={onChanged}
        />
      </MotionSettingsProvider>,
    );

    expect(screen.getByText(/This is a personal report draft\. It has not been submitted to Paytm/i)).toBeInTheDocument();

    // Clicking locked Stage 5 does NOT unlock Stage 5 prematurely
    await user.click(screen.getByRole('button', { name: /Stage 05/i }));
    expect(screen.getByText(/Click Confirm Review & Save in Stage 4/i)).toBeInTheDocument();

    // Stage 2 -> Continue to Draft
    await user.click(screen.getByRole('button', { name: /Continue to Draft/i }));
    expect(updateSpy).toHaveBeenNthCalledWith(1, 'case-1', { workflow_stage: 3 });

    // Edit draft & advance Stage 3 -> Stage 4
    const textarea = await screen.findByLabelText(/Personal Incident Report Draft/i);
    await user.clear(textarea);
    await user.type(textarea, 'Updated report draft content.');
    await user.click(screen.getByRole('button', { name: /Review My Report/i }));
    expect(updateSpy).toHaveBeenNthCalledWith(2, 'case-1', {
      complaint_draft: 'Updated report draft content.',
      workflow_stage: 4,
    });

    // Stage 4 -> Edit Report preserves edits back in Stage 3
    await user.click(await screen.findByRole('button', { name: /Edit Report/i }));
    expect(await screen.findByLabelText(/Personal Incident Report Draft/i)).toHaveValue(
      'Updated report draft content.',
    );

    // Return to Stage 4 and Confirm Review & Save
    await user.click(screen.getByRole('button', { name: /Review My Report/i }));
    await user.click(await screen.findByRole('button', { name: /Confirm Review & Save/i }));

    rerender(
      <MotionSettingsProvider>
        <ResolutionWorkspace
          resolutions={[
            makeCase({
              workflow_stage: 5,
              complaint_draft: 'Updated report draft content.',
              draft_reviewed_at: new Date().toISOString(),
              status: 'open',
            }),
          ]}
          onResolutionsChanged={onChanged}
        />
      </MotionSettingsProvider>,
    );

    // Stage 5: changing status dropdown shows unsaved notice without mutating saved status
    const select = screen.getByLabelText(/Final Case Status/i);
    await user.selectOptions(select, 'avoided_unsafe_payment');
    expect(screen.getByText(/Status not saved yet/i)).toBeInTheDocument();

    updateSpy.mockRestore();
  });
});
