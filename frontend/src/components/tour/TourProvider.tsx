import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { NavTab } from '../../types/trust';
import { TOUR_DEFINITIONS } from './tourDefinitions';
import {
  ProductTourContext,
  type TourId,
  type TourInvitationState,
} from './tourState';

const TOUR_INTRO_MESSAGES: Record<NavTab, string> = {
  dashboard: 'Welcome! Let me show you around.',
  analyses: 'Let me show you how to check a suspicious payment.',
  'intent-firewall': "Let's compare what you expect with what the payment would do.",
  evidence: 'Let me explain why this warning appeared.',
  alerts: 'Let me show you what needs your attention.',
  resolution: 'Let me help you prepare and review your report.',
};

export function TourProvider({
  children,
  activeTab,
  onNavigate,
}: {
  children: ReactNode;
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
}) {
  const [invitation, setInvitation] = useState<TourInvitationState | null>(null);
  const [activeTourId, setActiveTourId] = useState<TourId | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [guidedModeActive, setGuidedModeActive] = useState(false);

  const readyRef = useRef(false);
  const lastInvitedTabRef = useRef<NavTab | null>(null);
  const openerElementRef = useRef<HTMLElement | null>(null);
  const autoDismissTimerRef = useRef<number | null>(null);
  const navTimerRef = useRef<number | null>(null);

  const clearAutoDismissTimer = useCallback(() => {
    if (autoDismissTimerRef.current !== null) {
      window.clearTimeout(autoDismissTimerRef.current);
      autoDismissTimerRef.current = null;
    }
  }, []);

  // Auto-dismiss pending invitation after 8 seconds of inactivity; never affects active tours
  useEffect(() => {
    clearAutoDismissTimer();
    if (!invitation || activeTourId !== null) return;
    autoDismissTimerRef.current = window.setTimeout(() => {
      autoDismissTimerRef.current = null;
      setInvitation(null);
    }, 8000);
    return clearAutoDismissTimer;
  }, [invitation, activeTourId, clearAutoDismissTimer]);

  // Clean up navigation timer on unmount
  useEffect(() => {
    return () => {
      clearAutoDismissTimer();
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
    };
  }, [clearAutoDismissTimer]);

  const restoreFocus = useCallback(() => {
    const opener = openerElementRef.current;
    openerElementRef.current = null;
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
      window.requestAnimationFrame(() => opener.focus());
    }
  }, []);

  const showInvitationForTab = useCallback((tab: NavTab, kind: 'welcome' | 'workspace') => {
    lastInvitedTabRef.current = tab;
    setInvitation({
      tourId: tab,
      kind,
      title: 'TrustBot Guide',
      description: TOUR_INTRO_MESSAGES[tab] ?? TOUR_INTRO_MESSAGES.dashboard,
    });
  }, []);

  const notifyAppReady = useCallback(
    (currentTab: NavTab) => {
      if (readyRef.current) return;
      readyRef.current = true;
      showInvitationForTab(currentTab, 'welcome');
    },
    [showInvitationForTab],
  );

  // Show contextual invitation once upon genuine route/page transitions (not ordinary rerenders)
  useEffect(() => {
    if (!readyRef.current || activeTourId !== null) return;
    if (lastInvitedTabRef.current === activeTab) return;
    const t = window.setTimeout(() => {
      showInvitationForTab(activeTab, 'workspace');
    }, 120);
    return () => window.clearTimeout(t);
  }, [activeTab, activeTourId, showInvitationForTab]);

  const startTour = useCallback(
    (tourId: TourId, index = 0) => {
      clearAutoDismissTimer();
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        openerElementRef.current = document.activeElement;
      }
      const def = TOUR_DEFINITIONS[tourId];
      const boundedIdx = Math.max(0, Math.min(index, def.steps.length - 1));
      setInvitation(null);
      setGuidedModeActive(true);
      setActiveTourId(tourId);
      setStepIndex(boundedIdx);
    },
    [clearAutoDismissTimer],
  );

  const replayTour = useCallback(
    (tourId?: TourId) => {
      const target = tourId ?? activeTab;
      startTour(target, 0);
    },
    [activeTab, startTour],
  );

  const closeTour = useCallback(() => {
    clearAutoDismissTimer();
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    setActiveTourId(null);
    setStepIndex(0);
    setGuidedModeActive(false);
    restoreFocus();
  }, [clearAutoDismissTimer, restoreFocus]);

  const nextStep = useCallback(() => {
    if (!activeTourId) return;
    const steps = TOUR_DEFINITIONS[activeTourId].steps;
    if (stepIndex < steps.length - 1) {
      setStepIndex((prev) => prev + 1);
    } else {
      setActiveTourId(null);
      setStepIndex(0);
      setGuidedModeActive(false);
      restoreFocus();
    }
  }, [activeTourId, restoreFocus, stepIndex]);

  const prevStep = useCallback(() => {
    if (!activeTourId) return;
    if (stepIndex > 0) {
      setStepIndex((prev) => prev - 1);
    }
  }, [activeTourId, stepIndex]);

  const dismissInvitation = useCallback(() => {
    clearAutoDismissTimer();
    setInvitation(null);
    setGuidedModeActive(false);
    restoreFocus();
  }, [clearAutoDismissTimer, restoreFocus]);

  const handleDashboardCardNavigation = useCallback(
    (tab: NavTab) => {
      clearAutoDismissTimer();
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
      const wasGuided = guidedModeActive || activeTourId !== null;
      lastInvitedTabRef.current = tab;
      onNavigate(tab);
      if (wasGuided) {
        navTimerRef.current = window.setTimeout(() => {
          navTimerRef.current = null;
          setActiveTourId(tab);
          setStepIndex(0);
          setInvitation(null);
        }, 160);
      } else {
        navTimerRef.current = window.setTimeout(() => {
          navTimerRef.current = null;
          showInvitationForTab(tab, 'workspace');
        }, 160);
      }
    },
    [activeTourId, clearAutoDismissTimer, guidedModeActive, onNavigate, showInvitationForTab],
  );

  const openTrustBotTour = useCallback(() => {
    startTour('trustbot', 0);
  }, [startTour]);

  const currentDef = activeTourId ? TOUR_DEFINITIONS[activeTourId] : null;
  const currentStep = currentDef ? (currentDef.steps[stepIndex] ?? null) : null;

  return (
    <ProductTourContext.Provider
      value={{
        invitation,
        activeTourId,
        stepIndex,
        currentStep,
        totalSteps: currentDef?.steps.length ?? 0,
        tourLabel: currentDef?.label ?? '',
        guidedModeActive,
        hasSkippedGlobalTour: false,
        startTour,
        replayTour,
        nextStep,
        prevStep,
        closeTour,
        dismissInvitation,
        notifyAppReady,
        handleDashboardCardNavigation,
        openTrustBotTour,
      }}
    >
      {children}
    </ProductTourContext.Provider>
  );
}
