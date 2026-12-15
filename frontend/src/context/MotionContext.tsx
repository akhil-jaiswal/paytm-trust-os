import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { MotionSettingsContext } from './motionState';

export function MotionSettingsProvider({ children }: { children: ReactNode }) {
  const [userPaused, setUserPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [documentHidden, setDocumentHidden] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.hidden) : false,
  );
  const [dashboardReplayToken, setDashboardReplayToken] = useState(1);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const listener = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  // Pause background rendering loops cleanly whenever browser tab is hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisChange = () => setDocumentHidden(Boolean(document.hidden));
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const effectivelyPaused = userPaused || prefersReducedMotion || documentHidden;

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-animations-paused',
      effectivelyPaused ? 'true' : 'false',
    );
  }, [effectivelyPaused]);

  const togglePaused = useCallback(() => {
    setUserPaused((prev) => !prev);
  }, []);

  const triggerDashboardReplay = useCallback(() => {
    setDashboardReplayToken((prev) => prev + 1);
  }, []);

  return (
    <MotionSettingsContext.Provider
      value={{
        userPaused,
        prefersReducedMotion,
        documentHidden,
        effectivelyPaused,
        togglePaused,
        dashboardReplayToken,
        triggerDashboardReplay,
      }}
    >
      <MotionConfig reducedMotion={userPaused ? 'always' : 'user'}>{children}</MotionConfig>
    </MotionSettingsContext.Provider>
  );
}
