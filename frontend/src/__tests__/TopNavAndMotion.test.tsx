import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TopNav } from '../components/TopNav';
import { MotionSettingsProvider } from '../context/MotionContext';

describe('TopNav and Global Motion Control', () => {
  it('renders required nav links, prototype status, anonymous indicator, and pause toggle', async () => {
    const onSelectTab = vi.fn();
    render(
      <MotionSettingsProvider>
        <TopNav
          activeTab="dashboard"
          onSelectTab={onSelectTab}
          session={{
            workspace_code: 'DEMO-42F9',
            ai_configured: false,
            ai_provider: 'gemini',
            ai_model: 'gemini-3.5-flash-lite',
            prototype_label: 'Prototype • AI Key Needed',
            disclaimer: 'Independent hackathon prototype designed for the Paytm ecosystem.',
          }}
          stats={null}
          alerts={[]}
          onResetSession={vi.fn().mockResolvedValue(undefined)}
          onClearSessionData={vi.fn().mockResolvedValue(undefined)}
        />
      </MotionSettingsProvider>,
    );

    for (const label of [
      'Dashboard',
      'Analyses',
      'Intent Firewall',
      'Evidence',
      'Alerts',
      'Resolution',
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    expect(screen.getByText('Prototype • AI Key Needed')).toBeInTheDocument();
    expect(screen.getByText('DEMO-42F9')).toBeInTheDocument();

    const pauseBtn = screen.getByRole('button', { name: /Pause animations/i });
    expect(pauseBtn).toHaveAttribute('aria-pressed', 'false');

    const user = userEvent.setup();
    await user.click(pauseBtn);

    const resumeBtn = screen.getByRole('button', { name: /Resume animations/i });
    expect(resumeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.getAttribute('data-animations-paused')).toBe('true');

    // Resume and verify background-tab visibilitychange pauses motion automatically
    await user.click(resumeBtn);
    expect(document.documentElement.getAttribute('data-animations-paused')).toBe('false');
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(document.documentElement.getAttribute('data-animations-paused')).toBe('true');
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(document.documentElement.getAttribute('data-animations-paused')).toBe('false');
  });
});
