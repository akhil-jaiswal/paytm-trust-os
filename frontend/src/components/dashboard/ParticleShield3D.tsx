import { useEffect, useRef } from 'react';
import { useMotionSettings } from '../../context/motionState';

interface ShieldParticle {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  size: number;
  hue: 'cyan' | 'electric' | 'ice';
  phase: number;
}

function buildShieldTargets(count: number): ShieldParticle[] {
  const particles: ShieldParticle[] = [];

  // Deterministic pseudo-random generator for stable symmetric shield geometry
  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // Helper: point inside normalized shield silhouette [-1, 1] x [-1.15, 1.15]
  const sampleShieldPerimeter = (u: number): [number, number] => {
    // 4 segments around shield contour
    if (u < 0.25) {
      const t = u / 0.25;
      return [t * 0.92, -0.95 + t * 0.22];
    }
    if (u < 0.5) {
      const t = (u - 0.25) / 0.25;
      const x = 0.92 * (1 - t * 0.08 * t);
      const y = -0.73 + t * 0.78;
      return [x, y];
    }
    if (u < 0.75) {
      const t = (u - 0.5) / 0.25;
      const x = 0.85 * (1 - t);
      const y = 0.05 + Math.pow(t, 0.85) * 1.05;
      return [x, y];
    }
    const t = (u - 0.75) / 0.25;
    return [0, 1.1 - t * 2.05];
  };

  const checkSegments: [[number, number], [number, number]][] = [
    [
      [-0.32, 0.02],
      [-0.08, 0.28],
    ],
    [
      [-0.08, 0.28],
      [0.36, -0.22],
    ],
  ];

  for (let i = 0; i < count; i++) {
    const r = i / count;
    let tx: number;
    let ty: number;
    let tz: number;
    let hue: ShieldParticle['hue'];
    let size: number;

    if (r < 0.42) {
      // Crisp outer & double-bevel shield perimeter
      const side = i % 2 === 0 ? 1 : -1;
      const u = (i / (count * 0.42)) * 0.75;
      const [px, py] = sampleShieldPerimeter(u);
      const scale = r < 0.25 ? 1.0 : 0.86;
      tx = px * side * scale + (rand() - 0.5) * 0.025;
      ty = py * scale + (rand() - 0.5) * 0.025;
      tz = (rand() - 0.5) * 0.14 + (r < 0.25 ? 0.08 : -0.04);
      hue = r < 0.25 ? 'cyan' : 'electric';
      size = r < 0.25 ? 2.1 : 1.6;
    } else if (r < 0.56) {
      // Center glowing verification checkmark
      const seg = checkSegments[i % 2];
      const t = rand();
      tx = seg[0][0] + (seg[1][0] - seg[0][0]) * t + (rand() - 0.5) * 0.045;
      ty = seg[0][1] + (seg[1][1] - seg[0][1]) * t + (rand() - 0.5) * 0.045;
      tz = 0.22 + (rand() - 0.5) * 0.05;
      hue = 'ice';
      size = 2.25;
    } else {
      // Volumetric interior lattice fill
      const side = rand() > 0.5 ? 1 : -1;
      const u = rand() * 0.75;
      const [px, py] = sampleShieldPerimeter(u);
      const radial = 0.25 + rand() * 0.65;
      tx = px * side * radial + (rand() - 0.5) * 0.06;
      ty = py * radial + (rand() - 0.5) * 0.06;
      tz = (1 - radial) * 0.24 * (rand() > 0.5 ? 1 : -1);
      hue = rand() > 0.45 ? 'electric' : 'cyan';
      size = 1.2 + rand() * 0.9;
    }

    // Scattered 3D starting coordinates
    const angle = rand() * Math.PI * 2;
    const elev = (rand() - 0.5) * Math.PI;
    const dist = 1.6 + rand() * 1.9;
    const sx = Math.cos(angle) * Math.cos(elev) * dist;
    const sy = Math.sin(elev) * dist;
    const sz = Math.sin(angle) * Math.cos(elev) * dist;

    particles.push({
      sx,
      sy,
      sz,
      tx,
      ty,
      tz,
      x: sx,
      y: sy,
      z: sz,
      size,
      hue,
      phase: rand() * Math.PI * 2,
    });
  }

  return particles;
}

interface ParticleShield3DProps {
  inView: boolean;
  visitKey: number;
}

export function ParticleShield3D({ inView, visitKey }: ParticleShield3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const { effectivelyPaused } = useMotionSettings();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isCompact = window.innerWidth < 768;
    const count = isCompact ? 780 : 1650;
    const particles = buildShieldTargets(count);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const handlePointer = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerRef.current.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerRef.current.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', handlePointer, { passive: true });

    const renderScene = (assembly: number, rotY: number, rotX: number, timeSec: number) => {
      const width = canvas.clientWidth || 500;
      const height = canvas.clientHeight || 420;
      ctx.clearRect(0, 0, width, height);

      const scale = Math.min(width, height) * 0.34;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const fov = 3.6;

      for (const p of particles) {
        const drift = assembly > 0.92 && !effectivelyPaused ? Math.sin(timeSec * 1.7 + p.phase) * 0.015 : 0;
        const bx = p.sx + (p.tx - p.sx) * assembly + drift;
        const by = p.sy + (p.ty - p.sy) * assembly + drift * 0.6;
        const bz = p.sz + (p.tz - p.sz) * assembly;

        // 3D rotation (Y then X)
        const x1 = bx * cosY - bz * sinY;
        const z1 = bz * cosY + bx * sinY;
        const y2 = by * cosX - z1 * sinX;
        const z2 = z1 * cosX + by * sinX;

        const depth = fov / (fov - z2 * 0.85);
        const px = cx + x1 * scale * depth;
        const py = cy + y2 * scale * depth;
        const radius = Math.max(0.7, p.size * depth * (0.65 + assembly * 0.4));
        const alpha = Math.min(0.95, Math.max(0.12, (0.28 + assembly * 0.62) * (0.6 + z2 * 0.35)));

        if (p.hue === 'ice') {
          ctx.fillStyle = `rgba(247, 250, 252, ${alpha})`;
        } else if (p.hue === 'cyan') {
          ctx.fillStyle = `rgba(0, 186, 242, ${alpha})`;
        } else {
          ctx.fillStyle = `rgba(7, 159, 242, ${alpha * 0.88})`;
        }

        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (effectivelyPaused) {
      // Static assembled shield when animations are paused or reduced motion is active
      renderScene(1, 0.16, 0.04, 0);
      return () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', handlePointer);
      };
    }

    if (!inView) {
      // Scatter reset while off-screen so re-entering replays assembly cleanly
      renderScene(0, 0, 0, 0);
      return () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', handlePointer);
      };
    }

    let animId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsedSec = (now - startTime) / 1000;
      const rawT = Math.min(1, elapsedSec / 1.45);
      // Cubic ease-out convergence from scattered cloud to 3D Trust OS shield
      const assembly = 1 - Math.pow(1 - rawT, 3);
      const autoRotY = Math.sin(elapsedSec * 0.55) * 0.26;
      const rotY = autoRotY + pointerRef.current.x * 0.24;
      const rotX = -pointerRef.current.y * 0.14;

      renderScene(assembly, rotY, rotX, elapsedSec);
      animId = window.requestAnimationFrame(tick);
    };

    animId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointer);
    };
  }, [inView, visitKey, effectivelyPaused]);

  return (
    <div className="relative h-[340px] w-full sm:h-[420px]">
      <div className="pointer-events-none absolute inset-0 rounded-full bg-[#00BAF2]/10 blur-[90px]" />
      <canvas
        ref={canvasRef}
        aria-label="Interactive 3D particle Trust OS shield"
        className="relative h-full w-full"
      />
    </div>
  );
}
