import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useMotionSettings } from '../context/motionState';

export function TrustShieldLogo({ size = 30 }: { size?: number }) {
  const ringRef = useRef<SVGCircleElement | null>(null);
  const shieldRef = useRef<SVGPathElement | null>(null);
  const coreRef = useRef<SVGPathElement | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const { effectivelyPaused, dashboardReplayToken } = useMotionSettings();

  useEffect(() => {
    const ctx = gsap.context(() => {
      if (!ringRef.current || !coreRef.current || !shieldRef.current) return;
      const perimeterLen = 84;
      if (!effectivelyPaused) {
        gsap.fromTo(
          shieldRef.current,
          { strokeDasharray: perimeterLen, strokeDashoffset: perimeterLen },
          { strokeDashoffset: 0, duration: 0.75, ease: 'power2.out' },
        );
      } else {
        gsap.set(shieldRef.current, { strokeDasharray: 'none', strokeDashoffset: 0 });
      }

      const tl = gsap.timeline({ repeat: -1, yoyo: true, paused: true });
      tl.to(ringRef.current, {
        opacity: 0.72,
        scale: 1.08,
        transformOrigin: '50% 50%',
        duration: 2.1,
        ease: 'sine.inOut',
      }).to(
        coreRef.current,
        {
          opacity: 1,
          duration: 2.1,
          ease: 'sine.inOut',
        },
        0,
      );
      timelineRef.current = tl;
    });

    return () => {
      timelineRef.current = null;
      ctx.revert();
    };
  }, [dashboardReplayToken, effectivelyPaused]);

  useEffect(() => {
    if (!timelineRef.current) return;
    if (effectivelyPaused) {
      timelineRef.current.pause();
    } else {
      timelineRef.current.play();
    }
  }, [effectivelyPaused]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="trustShieldStroke" x1="6" y1="4" x2="30" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00BAF2" />
          <stop offset="100%" stopColor="#079FF2" />
        </linearGradient>
        <linearGradient id="trustShieldFill" x1="8" y1="6" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#002970" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#060D1C" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <circle
        ref={ringRef}
        cx="18"
        cy="18"
        r="16"
        stroke="#00BAF2"
        strokeOpacity="0.24"
        strokeWidth="1"
        opacity="0.35"
      />
      <path
        ref={shieldRef}
        d="M18 4.25L28.5 8.5V16.8C28.5 23.45 24.04 28.94 18 31.5C11.96 28.94 7.5 23.45 7.5 16.8V8.5L18 4.25Z"
        fill="url(#trustShieldFill)"
        stroke="url(#trustShieldStroke)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        ref={coreRef}
        d="M14.2 17.8L16.95 20.55L22.4 14.9"
        stroke="#00BAF2"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.88"
      />
    </svg>
  );
}
