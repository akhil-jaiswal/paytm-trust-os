import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TourInvitation } from '../components/tour/TourInvitation';
import { TourOverlay } from '../components/tour/TourOverlay';
import { TourProvider } from '../components/tour/TourProvider';
import { useProductTour } from '../components/tour/tourState';
import { MotionSettingsProvider } from '../context/MotionContext';
import type { NavTab } from '../types/trust';

function TourHarness({ tab }: { tab: NavTab }) {
  const { notifyAppReady, handleDashboardCardNavigation, replayTour } = useProductTour();

  return (
    <div>
      <button type="button" onClick={() => notifyAppReady(tab)}>
        Trigger App Ready
      </button>
      <button type="button" onClick={() => handleDashboardCardNavigation('analyses')}>
        Card to Analyses
      </button>
      <button type="button" onClick={() => replayTour('evidence')}>
        Replay Evidence Tour
      </button>

      {tab === 'dashboard' && (
        <div>
          <div data-tour="dashboard-hero">Hero Overview</div>
          <button type="button" data-tour="dashboard-new-analysis">
            New Analysis
          </button>
          <div data-tour="dashboard-stats">Stats Strip</div>
          <div data-tour="dashboard-scroll-firewall">Scroll Demo</div>
          <button type="button" data-tour="trustbot-launcher">
            TrustBot
          </button>
        </div>
      )}

      {tab === 'analyses' && (
        <div>
          <div data-tour="analyses-modes">Modes</div>
          <div data-tour="analyses-input">Input</div>
          <div data-tour="analyses-consent">Consent</div>
          <button type="button" data-tour="analyses-submit">
            Check Payment
          </button>
          <div data-tour="analyses-result">Result</div>
        </div>
      )}

      {tab === 'evidence' && <div data-tour="evidence-empty">Empty Evidence</div>}

      <TourInvitation />
      <TourOverlay />
    </div>
  );
}

describe('Interactive Guided Product Tour System', () => {
  it('shows initial welcome invitation once, supports Next/Back/Finish/Escape, and continues across card navigation', async () => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const user = userEvent.setup();

    function AppUnderTest() {
      const [tab, setTab] = useState<NavTab>('dashboard');
      return (
        <TourProvider activeTab={tab} onNavigate={setTab}>
          <TourHarness tab={tab} />
        </TourProvider>
      );
    }

    render(
      <MotionSettingsProvider>
        <AppUnderTest />
      </MotionSettingsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Trigger App Ready' }));
    expect(await screen.findByText('Welcome! Let me show you around.')).toBeInTheDocument();

    // Start tour and walk through steps
    await user.click(screen.getByRole('button', { name: 'Start Tour' }));
    expect(await screen.findByText('Step 1 of 4')).toBeInTheDocument();
    expect(screen.getByText('Protect the decision')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Back/i }));
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();

    // Guided card navigation automatically transitions into Analyses tour
    await user.click(screen.getByRole('button', { name: 'Card to Analyses' }));
    expect(await screen.findByText('Choose how to share details')).toBeInTheDocument();

    // Escape closes spotlight tour cleanly
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Empty workspace fallback works safely without crashing
    await user.click(screen.getByRole('button', { name: 'Replay Evidence Tour' }));
    expect(await screen.findByText('Step 1 of 3')).toBeInTheDocument();
    expect(screen.getByText('Pick a saved check')).toBeInTheDocument();
  });

  it('allows Not Now to dismiss and shows contextual invitation when navigating to another page', async () => {
    const user = userEvent.setup();
    function NavTest() {
      const [tab, setTab] = useState<NavTab>('dashboard');
      return (
        <TourProvider activeTab={tab} onNavigate={setTab}>
          <TourHarness tab={tab} />
        </TourProvider>
      );
    }
    render(
      <MotionSettingsProvider>
        <NavTest />
      </MotionSettingsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Trigger App Ready' }));
    expect(await screen.findByText('Welcome! Let me show you around.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Not Now' }));
    await waitFor(() => {
      expect(screen.queryByText('Welcome! Let me show you around.')).not.toBeInTheDocument();
    });

    // Clicking a dashboard card shows contextual invitation for that workspace
    await user.click(screen.getByRole('button', { name: 'Card to Analyses' }));
    expect(
      await screen.findByText('Let me show you how to check a suspicious payment.'),
    ).toBeInTheDocument();
  });

  it('auto-dismisses after 8 seconds without reappearing on current page, and cancels timer when Start Tour is clicked', async () => {
    vi.useFakeTimers();
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      window.HTMLElement.prototype.scrollIntoView = vi.fn();

      function AutoDismissTest() {
        const [tab, setTab] = useState<NavTab>('dashboard');
        return (
          <TourProvider activeTab={tab} onNavigate={setTab}>
            <TourHarness tab={tab} />
          </TourProvider>
        );
      }

      render(
        <MotionSettingsProvider>
          <AutoDismissTest />
        </MotionSettingsProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Trigger App Ready' }));
      expect(screen.getByText('Welcome! Let me show you around.')).toBeInTheDocument();

      // Still visible before 8s, then auto-dismisses at 8s
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7900);
      });
      expect(screen.getByText('Welcome! Let me show you around.')).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });
      expect(screen.queryByText('Welcome! Let me show you around.')).not.toBeInTheDocument();

      // Navigating to another page shows fresh contextual invitation; Start Tour cancels 8s timer
      fireEvent.click(screen.getByRole('button', { name: 'Card to Analyses' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(
        screen.getByText('Let me show you how to check a suspicious payment.'),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Start Tour' }));
      expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();

      // Active tour is never auto-dismissed after 8+ seconds
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
    } finally {
      window.matchMedia = origMatchMedia;
      vi.useRealTimers();
    }
  });
});
