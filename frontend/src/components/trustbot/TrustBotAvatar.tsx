import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import type { TrustBotActivity, TrustBotSafetyState } from '../../types/trust';

interface TrustBotAvatarProps {
  safetyState: TrustBotSafetyState;
  activity: TrustBotActivity;
  size?: number | 'fill';
  welcoming?: boolean;
}

const STATE_PALETTE: Record<
  TrustBotSafetyState,
  { stroke: string; glow: string; eyeCore: string; eyeEdge: string; brow: string; metal: string }
> = {
  cyan: {
    stroke: '#38BDF8',
    glow: 'rgba(0, 186, 242, 0.5)',
    eyeCore: '#BAE6FD',
    eyeEdge: '#00BAF2',
    brow: '#38BDF8',
    metal: '#94A3B8',
  },
  blue: {
    stroke: '#00BAF2',
    glow: 'rgba(0, 186, 242, 0.65)',
    eyeCore: '#E0F2FE',
    eyeEdge: '#0284C7',
    brow: '#7DD3FC',
    metal: '#94A3B8',
  },
  green: {
    stroke: '#34D399',
    glow: 'rgba(16, 185, 129, 0.48)',
    eyeCore: '#A7F3D0',
    eyeEdge: '#10B981',
    brow: '#6EE7B7',
    metal: '#94A3B8',
  },
  amber: {
    stroke: '#FBBF24',
    glow: 'rgba(245, 158, 11, 0.48)',
    eyeCore: '#FDE68A',
    eyeEdge: '#F59E0B',
    brow: '#FCD34D',
    metal: '#94A3B8',
  },
  red: {
    stroke: '#F87171',
    glow: 'rgba(239, 68, 68, 0.55)',
    eyeCore: '#FECACA',
    eyeEdge: '#EF4444',
    brow: '#FCA5A5',
    metal: '#94A3B8',
  },
  grey: {
    stroke: '#94A3B8',
    glow: 'rgba(148, 163, 184, 0.3)',
    eyeCore: '#E2E8F0',
    eyeEdge: '#64748B',
    brow: '#CBD5E1',
    metal: '#94A3B8',
  },
};

export function TrustBotAvatar({
  safetyState,
  activity,
  size = 60,
  welcoming = false,
}: TrustBotAvatarProps) {
  const { effectivelyPaused } = useMotionSettings();
  const rootRef = useRef<SVGSVGElement | null>(null);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [blinking, setBlinking] = useState(false);

  const colors = STATE_PALETTE[safetyState];

  // Bounded cursor-following eye gaze (resets cleanly on mouse leave / pause)
  useEffect(() => {
    if (effectivelyPaused) return;

    const handleMove = (e: PointerEvent) => {
      const svg = rootRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / Math.max(window.innerWidth * 0.35, 180);
      const dy = (e.clientY - cy) / Math.max(window.innerHeight * 0.35, 180);
      const maxOffset = 3.5;
      const mag = Math.hypot(dx, dy);
      const clampedScale = mag > 1 ? 1 / mag : 1;
      setGaze({
        x: Number((dx * clampedScale * maxOffset).toFixed(2)),
        y: Number((dy * clampedScale * maxOffset).toFixed(2)),
      });
    };

    const handleLeave = () => setGaze({ x: 0, y: 0 });

    window.addEventListener('pointermove', handleMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);
    window.addEventListener('blur', handleLeave);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
      window.removeEventListener('blur', handleLeave);
    };
  }, [effectivelyPaused]);

  // Subtle natural blink cycle halted completely when motion is paused
  useEffect(() => {
    if (effectivelyPaused || activity === 'processing') return;
    let resetTimer = 0;
    const interval = window.setInterval(() => {
      setBlinking(true);
      resetTimer = window.setTimeout(() => setBlinking(false), 130);
    }, 4200);
    return () => {
      window.clearInterval(interval);
      if (resetTimer) window.clearTimeout(resetTimer);
    };
  }, [effectivelyPaused, activity]);

  const effectiveGaze = effectivelyPaused ? { x: 0, y: 0 } : gaze;
  const eyeScaleY = blinking && !effectivelyPaused ? 0.14 : 1;

  // Eyebrow expressions by state
  const brows =
    safetyState === 'red'
      ? { left: 'M 63 63 L 78 67', right: 'M 102 67 L 117 63' }
      : safetyState === 'amber'
        ? { left: 'M 63 64 Q 71 60 79 64', right: 'M 101 66 Q 109 63 117 65' }
        : safetyState === 'blue' || activity === 'processing'
          ? { left: 'M 63 64 Q 71 61 79 64', right: 'M 101 64 Q 109 61 117 64' }
          : safetyState === 'grey'
            ? { left: 'M 64 65 L 78 65', right: 'M 102 65 L 116 65' }
            : { left: 'M 63 65 Q 71 59 79 65', right: 'M 101 65 Q 109 59 117 65' };

  return (
    <motion.div
      animate={
        effectivelyPaused
          ? { y: 0, rotate: 0 }
          : welcoming
            ? { y: [0, -4, 0], rotate: [0, -3, 3, 0] }
            : { y: [0, -2.2, 0], rotate: 0 }
      }
      transition={
        effectivelyPaused
          ? { duration: 0 }
          : welcoming
            ? { duration: 1.1, repeat: 1, ease: 'easeInOut' }
            : { duration: 3.4, repeat: Infinity, ease: 'easeInOut' }
      }
      className={
        size === 'fill'
          ? 'relative flex h-[96%] w-[96%] shrink-0 items-center justify-center'
          : 'relative flex shrink-0 items-center justify-center'
      }
      style={size === 'fill' ? undefined : { width: size, height: size }}
    >
      <svg
        ref={rootRef}
        viewBox="22 8 136 164"
        width={size === 'fill' ? undefined : size}
        height={size === 'fill' ? undefined : size}
        role="img"
        aria-label={`TrustBot avatar indicator (${safetyState})`}
        className={size === 'fill' ? 'h-full w-full overflow-visible select-none' : 'overflow-visible select-none'}
      >
        <defs>
          <linearGradient id={`tb-chassis-${safetyState}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#16294D" />
            <stop offset="52%" stopColor="#0A1730" />
            <stop offset="100%" stopColor="#050C1B" />
          </linearGradient>
          <radialGradient id={`tb-eye-${safetyState}`} cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor={colors.eyeCore} />
            <stop offset="68%" stopColor={colors.eyeEdge} />
            <stop offset="100%" stopColor="#082F49" />
          </radialGradient>
          <radialGradient id={`tb-antenna-${safetyState}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={colors.eyeCore} stopOpacity="0.95" />
            <stop offset="55%" stopColor={colors.stroke} stopOpacity="0.45" />
            <stop offset="100%" stopColor={colors.stroke} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle Ground Shadow */}
        <ellipse cx="90" cy="166" rx="34" ry="4.5" fill="rgba(2, 6, 18, 0.65)" />

        {/* Translucent Antenna Halo (matches SwapBot aura) */}
        <circle
          cx="90"
          cy="17"
          r={activity === 'listening' || activity === 'processing' ? 16 : 12.5}
          fill={`url(#tb-antenna-${safetyState})`}
          className={effectivelyPaused ? '' : 'ambient-animated animate-pulse'}
        />
        <line x1="90" y1="42" x2="90" y2="26" stroke={colors.stroke} strokeWidth="2.8" strokeLinecap="round" />
        <circle cx="90" cy="23" r="5" fill={colors.eyeCore} stroke={colors.stroke} strokeWidth="1.5" />

        {/* Left & Right Ear Pods */}
        <rect
          x="30"
          y="67"
          width="11"
          height="28"
          rx="5.5"
          fill="#0B1932"
          stroke={colors.stroke}
          strokeWidth="2.2"
        />
        <rect
          x="139"
          y="67"
          width="11"
          height="28"
          rx="5.5"
          fill="#0B1932"
          stroke={colors.stroke}
          strokeWidth="2.2"
        />

        {/* Rounded Rectangular Head Frame (Dark Metallic Navy) */}
        <rect
          x="40"
          y="42"
          width="100"
          height="74"
          rx="22"
          fill={`url(#tb-chassis-${safetyState})`}
          stroke={colors.stroke}
          strokeWidth="2.6"
          style={{ filter: `drop-shadow(0 0 8px ${colors.glow})` }}
        />
        <rect
          x="43"
          y="45"
          width="94"
          height="68"
          rx="19"
          fill="none"
          stroke={colors.metal}
          strokeOpacity="0.28"
          strokeWidth="1"
        />

        {/* Top Sleek Metallic Visor Bar Trim */}
        <rect x="64" y="45" width="52" height="3.6" rx="1.8" fill={colors.metal} opacity="0.72" />

        {/* Dark Digital Face Screen */}
        <rect x="49" y="51" width="82" height="56" rx="16" fill="#050C1B" stroke="#1E3A5F" strokeWidth="1.2" />

        {/* Animated Eyebrows */}
        <path
          d={brows.left}
          fill="none"
          stroke={colors.brow}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d={brows.right}
          fill="none"
          stroke={colors.brow}
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* Expressive Glowing Cursor-Tracking Eyes */}
        <g transform={`translate(${effectiveGaze.x}, ${effectiveGaze.y})`}>
          <g transform={`translate(71, 79) scale(1, ${eyeScaleY}) translate(-71, -79)`}>
            <circle cx="71" cy="79" r="11.5" fill={`url(#tb-eye-${safetyState})`} />
            <circle cx="71" cy="79" r="4.8" fill="#041527" />
            <circle cx="74.5" cy="75.2" r="2.2" fill="#F8FAFC" />
          </g>
          <g transform={`translate(109, 79) scale(1, ${eyeScaleY}) translate(-109, -79)`}>
            <circle cx="109" cy="79" r="11.5" fill={`url(#tb-eye-${safetyState})`} />
            <circle cx="109" cy="79" r="4.8" fill="#041527" />
            <circle cx="112.5" cy="75.2" r="2.2" fill="#F8FAFC" />
          </g>
        </g>

        {/* Expressive Mouth (State + Speaking synced) */}
        {activity === 'speaking' && !effectivelyPaused ? (
          <motion.ellipse
            cx="90"
            cy="96"
            rx="5.5"
            fill="none"
            stroke={colors.stroke}
            strokeWidth="2.3"
            animate={{ ry: [1.5, 4.4, 2, 4.1, 1.5] }}
            transition={{ duration: 0.55, repeat: Infinity, ease: 'easeInOut' }}
          />
        ) : activity === 'listening' ? (
          <circle cx="90" cy="96" r="3.2" fill="none" stroke={colors.stroke} strokeWidth="2.2" />
        ) : safetyState === 'red' ? (
          <path
            d="M 82 99 Q 90 93 98 99"
            fill="none"
            stroke={colors.stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ) : safetyState === 'amber' || safetyState === 'grey' ? (
          <path
            d="M 83 96 L 97 95"
            fill="none"
            stroke={colors.stroke}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M 82 94.5 Q 90 100.5 98 94.5"
            fill="none"
            stroke={colors.stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}

        {/* Compact Rounded Capsule Body */}
        <rect
          x="59"
          y="124"
          width="62"
          height="35"
          rx="17"
          fill={`url(#tb-chassis-${safetyState})`}
          stroke={colors.stroke}
          strokeWidth="2.5"
        />

        {/* Circular Illuminated Chest Indicator */}
        <circle cx="90" cy="141.5" r="10" fill="#050C1B" stroke={colors.stroke} strokeWidth="1.9" />
        <circle
          cx="90"
          cy="141.5"
          r={activity === 'processing' ? 5.2 : 4.2}
          fill={colors.eyeCore}
          className={
            (activity === 'processing' || safetyState === 'red') && !effectivelyPaused
              ? 'ambient-animated animate-pulse'
              : ''
          }
        />

        {/* Two Floating Small Metallic Capsule Arms */}
        <rect
          x="41"
          y="126"
          width="12"
          height="30"
          rx="6"
          fill={`url(#tb-chassis-${safetyState})`}
          stroke={colors.stroke}
          strokeWidth="2.2"
        />
        <rect
          x="127"
          y="126"
          width="12"
          height="30"
          rx="6"
          fill={`url(#tb-chassis-${safetyState})`}
          stroke={colors.stroke}
          strokeWidth="2.2"
        />
      </svg>
    </motion.div>
  );
}
