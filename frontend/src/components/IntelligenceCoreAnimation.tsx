import { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Shield } from 'lucide-react';
import { useMotionSettings } from '../context/motionState';

export type CorePhase = 'idle' | 'evidence_attached' | 'processing' | 'complete' | 'error';

interface IntelligenceCoreAnimationProps {
  phase: CorePhase;
  observedStage: string;
  detectedLanguage?: string;
  latencyMs?: number;
}

const OBSERVABLE_STAGES = [
  'Evidence Submitted',
  'AI Processing',
  'Validated Extraction',
  'Reconciliation',
  'Assessment',
] as const;

export function IntelligenceCoreAnimation({
  phase,
  observedStage,
  detectedLanguage,
  latencyMs,
}: IntelligenceCoreAnimationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { effectivelyPaused } = useMotionSettings();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const nodes = Array.from({ length: 24 }, (_, idx) => ({
      angle: (idx / 24) * Math.PI * 2,
      radius: idx % 2 === 0 ? 52 : 70,
      speed: (idx % 2 === 0 ? 1 : -0.75) * 0.65,
      size: idx % 3 === 0 ? 2.5 : 1.7,
    }));

    const draw = (tSec: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      const speedMult = phase === 'processing' ? 2.8 : phase === 'evidence_attached' ? 1.5 : 1.0;
      const primaryColor =
        phase === 'error'
          ? '239, 68, 68'
          : phase === 'complete'
            ? '0, 186, 242'
            : '7, 159, 242';

      // Concentric neural orbit rings
      [42, 60, 76].forEach((r, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${primaryColor}, ${0.14 + idx * 0.05})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Neural nodes & connecting chords
      const coords: { x: number; y: number }[] = [];
      for (const n of nodes) {
        const a = n.angle + tSec * n.speed * speedMult;
        const x = cx + Math.cos(a) * n.radius;
        const y = cy + Math.sin(a) * n.radius;
        coords.push({ x, y });
      }

      ctx.strokeStyle = `rgba(${primaryColor}, 0.16)`;
      ctx.lineWidth = 0.8;
      for (let i = 0; i < coords.length; i += 3) {
        const a = coords[i];
        const b = coords[(i + 7) % coords.length];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      for (let i = 0; i < coords.length; i++) {
        const pt = coords[i];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, nodes[i].size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${primaryColor}, 0.85)`;
        ctx.fill();
      }
    };

    if (effectivelyPaused) {
      draw(0.4);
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
  }, [phase, effectivelyPaused]);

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
        <div className="relative flex h-[170px] w-[170px] shrink-0 items-center justify-center">
          <canvas ref={canvasRef} width={170} height={170} className="h-[170px] w-[170px]" />
          <div
            className={`absolute flex h-12 w-12 items-center justify-center rounded-2xl border backdrop-blur-md ${
              phase === 'error'
                ? 'border-red-500/45 bg-red-500/20 text-red-300'
                : phase === 'complete'
                  ? 'border-[#00BAF2]/60 bg-[#002970]/85 text-[#00BAF2]'
                  : 'border-[#00BAF2]/35 bg-[#002970]/65 text-[#00BAF2]'
            }`}
          >
            {phase === 'processing' ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : phase === 'error' ? (
              <AlertCircle className="h-6 w-6" />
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
