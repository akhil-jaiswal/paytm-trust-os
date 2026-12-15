import { createContext, useContext } from 'react';

export interface MotionSettingsContextValue {
  userPaused: boolean;
  prefersReducedMotion: boolean;
  documentHidden: boolean;
  effectivelyPaused: boolean;
  togglePaused: () => void;
  dashboardReplayToken: number;
  triggerDashboardReplay: () => void;
}

export const MotionSettingsContext = createContext<MotionSettingsContextValue | null>(null);

export function useMotionSettings() {
  const ctx = useContext(MotionSettingsContext);
  if (!ctx) throw new Error('useMotionSettings must be used inside MotionSettingsProvider');
  return ctx;
}
