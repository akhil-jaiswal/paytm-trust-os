import { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Shield, ShieldAlert } from 'lucide-react';
import { useMotionSettings } from '../context/motionState';
import type { AssessmentState } from '../types/trust';

export type CorePhase = 'idle' | 'evidence_attached' | 'processing' | 'complete' | 'error';

interface IntelligenceCoreAnimationProps {
  phase: CorePhase;
  observedStage: string;
  detectedLanguage?: string;
  latencyMs?: number;
  assessmentState?: AssessmentState;
}

const OBSERVABLE_STAGES = [
  'Evidence Submitted',
  'AI Processing',
  'Validated Extraction',
  'Reconciliation',
  'Assessment',
] as const;

interface SpherePoint {
  ox: number;
  oy: number;
  oz: number;
  size: number;
}

function buildFibonacciSphere(count: number): SpherePoint[] {
  const pts: SpherePoint[] = [];
  const goldenRatio = (1 + Math.sqrt(5)) / 2;
  for (let i = 0; i < count; i++) {
    const theta = (2 * Math.PI * i) / goldenRatio;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
    pts.push({
      ox: Math.cos(theta) * Math.sin(phi),
      oy: Math.cos(phi),
      oz: Math.sin(theta) * Math.sin(phi),
      size: i % 4 === 0 ? 2.15 : 1.45,
    });
  }
  return pts;
}

const SPHERE_POINTS = buildFibonacciSphere(84);

export function IntelligenceCoreAnimation({
  phase,
  observedStage,
  detectedLanguage,
  latencyMs,
  assessmentState,
}: IntelligenceCoreAnimationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { effectivelyPaused } = useMotionSettings();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = 180 * dpr;
    canvas.height = 180 * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const draw = (tSec: number) => {
      const w = 180;
      const h = 180;
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      let rgb = '7, 159, 242';
      if (phase === 'error') rgb = '239, 68, 68';
      else if (phase === 'complete') {
        if (assessmentState === 'significant_discrepancy') rgb = '239, 68, 68';
        else if (
          assessmentState === 'verification_recommended' ||
          assessmentState === 'insufficient_information'
        )
          rgb = '245, 158, 11';
        else rgb = '0, 186, 242';
      }

      const speed =
        phase === 'processing'
          ? 2.2
          : phase === 'evidence_attached'
            ? 1.05
            : phase === 'error'
              ? 0.2
              : 0.45;
      const breathe =
        phase === 'evidence_attached'
          ? 1 + Math.sin(tSec * 2.8) * 0.06
          : phase === 'processing'
            ? 1.05 + Math.sin(tSec * 4) * 0.04
            : 1;
      const baseRadius = 56 * breathe;

      // Subtle concentric neural halo rings
      [44, 62, 78].forEach((r, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${0.1 + idx * 0.045})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Active sweep arc ONLY while genuine API inference is in flight
      if (phase === 'processing' && !effectivelyPaused) {
        ctx.beginPath();
        ctx.arc(cx, cy, 74, tSec * 3.1, tSec * 3.1 + Math.PI * 0.65);
        ctx.strokeStyle = 'rgba(0, 186, 242, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // 3D Sphere projection of intelligence core lattice
      const rotY = tSec * speed;
      const rotX = Math.sin(tSec * speed * 0.5) * 0.35 + 0.25;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      for (const p of SPHERE_POINTS) {
        const fracture = phase === 'error' ? 1.24 : 1;
        const px0 = p.ox * fracture;
        const py0 = p.oy * fracture;
        const pz0 = p.oz * fracture;

        const x1 = px0 * cosY - pz0 * sinY;
        const z1 = pz0 * cosY + px0 * sinY;
        const y2 = py0 * cosX - z1 * sinX;
        const z2 = z1 * cosX + py0 * sinX;

        const perspective = 2.6 / (2.6 - z2 * 0.85);
        const sx = cx + x1 * baseRadius * perspective;
        const sy = cy + y2 * baseRadius * perspective;
        const alpha = Math.min(0.95, Math.max(0.18, 0.35 + (z2 + 1) * 0.32));

        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.9, p.size * perspective * 0.85), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
        ctx.fill();
      }
    };

    if (effectivelyPaused) {
      draw(0.45);
      return;
    }

    let animId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      draw((now - t0) / 1000);
      animId = window.requestAnimationFrame(tick);
    };
    animId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(animId);
  }, [phase, effectivelyPaused, assessmentState]);

  const activeStageIndex =
    phase === 'idle'
      ? -1
      : phase === 'evidence_attached'
        ? 0
        : phase === 'processing'
          ? 1
          : phase === 'complete'
            ? 4
            : 1;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#060D1C]/80 p-4">
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <div className="relative flex h-[180px] w-[180px] shrink-0 items-center justify-center">
          <canvas ref={canvasRef} className="h-[180px] w-[180px]" aria-hidden="true" />
          <div
            className={`absolute flex h-12 w-12 items-center justify-center rounded-2xl border backdrop-blur-md transition-colors duration-300 ${
              phase === 'error'
                ? 'border-red-500/45 bg-red-500/20 text-red-300'
                : phase === 'complete' && assessmentState === 'significant_discrepancy'
                  ? 'border-red-500/50 bg-red-500/20 text-red-300'
                  : phase === 'complete' && assessmentState !== 'no_discrepancy_detected'
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                    : phase === 'complete'
                      ? 'border-[#00BAF2]/60 bg-[#002970]/85 text-[#00BAF2]'
                      : 'border-[#00BAF2]/35 bg-[#002970]/65 text-[#00BAF2]'
            }`}
          >
            {phase === 'processing' ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : phase === 'error' ? (
              <AlertCircle className="h-6 w-6" />
            ) : phase === 'complete' && assessmentState === 'significant_discrepancy' ? (
              <ShieldAlert className="h-6 w-6" />
            ) : phase === 'complete' ? (
              <CheckCircle2 className="h-6 w-6" />
            ) : (
              <Shield className="h-6 w-6" />
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold uppercase tracking-wider text-[#00BAF2]">
              Intelligence Region
            </span>
            <span className="text-[11px] text-[#9FB0C7]">
              {detectedLanguage ? `Language: ${detectedLanguage}` : 'Awaiting evidence'}
              {latencyMs ? ` • ${latencyMs} ms` : ''}
            </span>
          </div>
          <p className="text-sm font-medium text-[#F7FAFC]">{observedStage}</p>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {OBSERVABLE_STAGES.map((label, idx) => {
              const reached = phase === 'complete' || idx <= activeStageIndex;
              const isErrorPoint = phase === 'error' && idx === 1;
              return (
                <div
                  key={label}
                  className={`rounded-lg border px-2 py-1.5 text-[10px] font-medium transition ${
                    isErrorPoint
                      ? 'border-red-500/50 bg-red-500/15 text-red-200'
                      : reached
                        ? 'border-[#00BAF2]/45 bg-[#002970]/65 text-[#F7FAFC]'
                        : 'border-white/10 bg-white/[0.02] text-[#64748B]'
                  }`}
                >
                  {label}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
