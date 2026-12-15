import { useEffect, useRef, useState } from 'react';
import { useMotionSettings } from '../context/motionState';

interface AnimatedNumberProps {
  value: number | null;
  suffix?: string;
  emptyText?: string;
  decimals?: number;
}

export function AnimatedNumber({
  value,
  suffix = '',
  emptyText = '—',
  decimals = 0,
}: AnimatedNumberProps) {
  const { effectivelyPaused, dashboardReplayToken } = useMotionSettings();
  const [displayValue, setDisplayValue] = useState<number>(value ?? 0);
  const prevRef = useRef<number>(0);

  useEffect(() => {
    if (value === null || effectivelyPaused) {
      if (value !== null) prevRef.current = value;
      return;
    }

    const startVal = prevRef.current === value ? 0 : prevRef.current;
    const endVal = value;
    const duration = 550;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(startVal + (endVal - startVal) * eased);
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [value, effectivelyPaused, dashboardReplayToken]);

  if (value === null) {
    return <span className="tabular-nums">{emptyText}</span>;
  }

  const shownValue = effectivelyPaused ? value : displayValue;
  const formatted =
    decimals > 0 ? shownValue.toFixed(decimals) : Math.round(shownValue).toLocaleString('en-IN');

  return (
    <span className="tabular-nums">
      {formatted}
      {suffix}
    </span>
  );
}
