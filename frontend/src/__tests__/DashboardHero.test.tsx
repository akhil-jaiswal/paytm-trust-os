import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DashboardHero } from '../components/DashboardHero';
import { MotionSettingsProvider } from '../context/MotionContext';

describe('DashboardHero', () => {
  it('renders exact approved hero headline, supporting copy, CTAs, and honest zero stats', async () => {
    const onNavigate = vi.fn();
    render(
      <MotionSettingsProvider>
        <DashboardHero
          loading={false}
          analyses={[]}
          onNavigate={onNavigate}
          stats={{
            workspace_code: 'DEMO-1A2B',
            total_analyses: 0,
            flagged_cases: 0,
            intent_mismatches: 0,
            total_reconciliations: 0,
            resolved_cases: 0,
            resolvable_cases: 0,
            resolution_rate: null,
            unreviewed_alerts: 0,
          }}
        />
      </MotionSettingsProvider>,
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Protect the decision,not just the transaction.',
    );
    expect(
      screen.getByText(
        'Understand payment intent, detect potential manipulation, and make informed financial decisions with AI.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Independent hackathon prototype designed for the Paytm ecosystem.'),
    ).toBeInTheDocument();

    // Never copy fabricated reference metrics (e.g. 2,847 / 94.2%)
    expect(screen.queryByText('2,847')).not.toBeInTheDocument();
    expect(screen.queryByText('94.2%')).not.toBeInTheDocument();
    expect(screen.getByTestId('stat-resolution-rate')).toHaveTextContent('—');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^New Analysis$/i }));
    expect(onNavigate).toHaveBeenCalledWith('analyses');

    await user.click(screen.getByRole('button', { name: /^View Live Demo$/i }));
    expect(onNavigate).toHaveBeenCalledWith('intent-firewall');
  });
});
