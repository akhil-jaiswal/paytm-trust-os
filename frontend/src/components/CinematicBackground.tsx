import { useEffect, useRef, useState } from 'react';
import { useMotionSettings } from '../context/motionState';

const FALLBACK_SCENES = [
  '/media/scene-1-fintech.jpg',
  '/media/scene-2-merchant.jpg',
  '/media/scene-4-consumer.jpg',
  '/media/scene-3-intelligence.jpg',
];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
}

export function CinematicBackground({ dimmed }: { dimmed: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [fallbackIndex, setFallbackIndex] = useState(0);
  const { effectivelyPaused } = useMotionSettings();

  // Pause/resume HTML5 video strictly alongside global motion state
  useEffect(() => {
    const video = videoRef.current;
    if (!video || videoFailed) return;
    if (effectivelyPaused) {
      video.pause();
    } else {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Autoplay may be deferred on restricted headless clients; poster/fallback remains visible
        });
      }
    }
  }, [effectivelyPaused, videoFailed]);

  // Honest animated-image fallback slideshow when video cannot play
  useEffect(() => {
    if (!videoFailed || effectivelyPaused) return;
    const timer = window.setInterval(() => {
      setFallbackIndex((prev) => (prev + 1) % FALLBACK_SCENES.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [videoFailed, effectivelyPaused]);

  // Depth-based pointer + subtle scroll parallax on atmospheric background layer
  useEffect(() => {
    const target = parallaxRef.current;
    if (!target) return;
    if (effectivelyPaused) {
      target.style.transform = 'translate3d(0px, 0px, 0) scale(1.03)';
      return;
    }

    let rafId = 0;
    let nextX = 0;
    let nextY = 0;

    const scheduleTransform = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        const scrollShift = Math.min(window.scrollY * 0.025, 22);
        if (parallaxRef.current) {
          parallaxRef.current.style.transform = `translate3d(${nextX.toFixed(1)}px, ${(nextY - scrollShift).toFixed(1)}px, 0) scale(1.045)`;
        }
        rafId = 0;
      });
    };

    const handleMove = (event: PointerEvent) => {
      const nx = event.clientX / Math.max(window.innerWidth, 1) - 0.5;
      const ny = event.clientY / Math.max(window.innerHeight, 1) - 0.5;
      nextX = -nx * 18;
      nextY = -ny * 11;
      scheduleTransform();
    };

    const handleScroll = () => {
      scheduleTransform();
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [effectivelyPaused]);

  // Subtle ambient cyan particle field on right-center atmospheric space
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const particleCount = viewW < 768 ? 16 : 32;
    const particles: Particle[] = Array.from({ length: particleCount }, (_, idx) => ({
      x: (0.35 + ((idx * 17) % 62) / 100) * viewW,
      y: (((idx * 29) % 88) / 100) * viewH,
      vx: ((idx % 5) - 2) * 0.08,
      vy: -0.14 - (idx % 4) * 0.045,
      radius: 1.0 + (idx % 3) * 0.55,
      alpha: 0.14 + (idx % 5) * 0.05,
    }));

    const drawFrame = (step: boolean) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      for (const p of particles) {
        if (step) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -12) p.y = h + 12;
          if (p.x < w * 0.25) p.x = w - 10;
          if (p.x > w + 12) p.x = w * 0.3;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0, 186, 242, ${p.alpha})`;
        ctx.fill();
      }
    };

    if (effectivelyPaused) {
      drawFrame(false);
      return () => window.removeEventListener('resize', resize);
    }

    let animId = 0;
    const tick = () => {
      drawFrame(true);
      animId = window.requestAnimationFrame(tick);
    };
    animId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [effectivelyPaused]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#060D1C]" aria-hidden="true">
      <div
        ref={parallaxRef}
        className="absolute inset-0 transition-transform duration-500 ease-out"
        style={{ transform: 'translate3d(0px, 0px, 0) scale(1.03)' }}
      >
        {!videoFailed ? (
          <video
            ref={videoRef}
            className="h-full w-full object-cover object-[65%_center]"
            src="/media/trust-os-cinematic.mp4"
            poster="/media/trust-os-poster.jpg"
            autoPlay={!effectivelyPaused}
            muted
            loop
            playsInline
            preload="auto"
            onError={() => setVideoFailed(true)}
          />
        ) : (
          <div className="relative h-full w-full">
            {FALLBACK_SCENES.map((src, index) => (
              <img
                key={src}
                src={src}
                alt=""
                className={`absolute inset-0 h-full w-full object-cover object-[65%_center] transition-opacity duration-[1600ms] ${
                  index === fallbackIndex ? 'opacity-100' : 'opacity-0'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Directional dark-navy vignette matching approved reference legibility */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(6,13,28,0.95) 0%, rgba(6,13,28,0.82) 32%, rgba(6,13,28,0.22) 60%, rgba(6,13,28,0.38) 100%)',
        }}
      />
      {/* Extra mobile portrait readability scrim so centered subjects stay subtle under mobile text */}
      <div className="absolute inset-0 bg-[#060D1C]/42 md:hidden" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(6,13,28,0.65) 0%, rgba(6,13,28,0.04) 26%, rgba(6,13,28,0.14) 72%, rgba(6,13,28,0.86) 100%)',
        }}
      />

      {/* Ambient cyan and deep-blue atmospheric lighting */}
      <div
        className={`ambient-animated absolute -left-24 top-1/4 h-[420px] w-[420px] rounded-full bg-[#002970]/25 blur-[130px] transition-opacity duration-700 ${
          effectivelyPaused ? 'opacity-40' : 'animate-pulse opacity-65'
        }`}
      />
      <div
        className={`ambient-animated absolute right-[12%] top-[18%] h-[360px] w-[360px] rounded-full bg-[#00BAF2]/12 blur-[140px] transition-opacity duration-700 ${
          effectivelyPaused ? 'opacity-30' : 'animate-pulse opacity-55'
        }`}
      />

      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full opacity-70" />

      {/* Workspace readability scrim on non-dashboard views */}
      <div
        className={`absolute inset-0 bg-[#060D1C] transition-opacity duration-500 ${
          dimmed ? 'opacity-72' : 'opacity-0'
        }`}
      />
    </div>
  );
}
