import { useState } from 'react';
import { ArrowRight, Cpu, FileText, Image as ImageIcon, MessageSquare, Mic } from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useViewportReplay } from '../../hooks/useViewportReplay';
import type { NavTab } from '../../types/trust';

const MODALITIES = [
  {
    id: 'messages',
    title: 'Messages',
    desc: 'SMS, WhatsApp alerts, and chat threads in English, Hindi, Hinglish, and Kannada.',
    sample: 'Example: "Click Approve on INR 2,500 collect prompt to receive refund"',
    output: 'Extracted: expected incoming credit vs PIN-debit collect cue',
    icon: MessageSquare,
  },
  {
    id: 'screenshots',
    title: 'Screenshots',
    desc: 'Synthetic or redacted PNG, JPEG, and WebP payment prompts decoded and EXIF-stripped.',
    sample: 'Example: Redacted payment sheet image validated up to 4 MiB via Pillow',
    output: 'Extracted: visual amount, UPI handle, and note hierarchy',
    icon: ImageIcon,
  },
  {
    id: 'voice',
    title: 'Voice',
    desc: 'Browser SpeechRecognition capture (where supported) with editable transcript confirmation.',
    sample: 'Honest scope: client-side mic transcript or manual fallback fed to text AI',
    output: 'Extracted: speaker urgency, secrecy pressure & intended payee',
    icon: Mic,
  },
  {
    id: 'context',
    title: 'Financial Context',
    desc: 'Simulated INR amount, expected direction (incoming/outgoing), and counterparty.',
    sample: 'Example: Intended outgoing bill pay INR 450 vs INR 4,500 personal VPA',
    output: 'Extracted: structured decimal paise comparison baseline',
    icon: FileText,
  },
];

export function MultimodalShowcaseSection({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { ref, inView, visitKey } = useViewportReplay<HTMLElement>(0.16);
  const { effectivelyPaused } = useMotionSettings();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const activeMod = MODALITIES[selectedIdx];

  return (
    <section
      ref={ref}
      className="relative mx-auto w-full max-w-[1380px] px-4 py-14 sm:px-6 sm:py-20 lg:px-8"
    >
      <div className="trust-glass-card rounded-[28px] p-6 sm:p-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
              Section 02 — Multimodal Intelligence
            </span>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-4xl">
              From unstructured evidence to structured payment intent
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('analyses')}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-3 text-sm font-semibold text-[#F7FAFC] shadow-[0_10px_28px_rgba(0,186,242,0.28)] transition hover:brightness-110"
          >
            <span>Try AI Analysis</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
          {/* Interactive Modality Selector Cards */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:col-span-5">
            {MODALITIES.map((mod, idx) => {
              const Icon = mod.icon;
              const active = idx === selectedIdx;
              return (
                <motion.button
                  key={`${mod.id}-${visitKey}`}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  initial={effectivelyPaused ? false : { opacity: 0, y: 18 }}
                  animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
                  transition={{ duration: 0.4, delay: idx * 0.08 }}
                  className={`rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-[#00BAF2]/65 bg-[#002970]/65 shadow-[0_0_24px_rgba(0,186,242,0.16)]'
                      : 'border-white/10 bg-[#060D1C]/80 hover:border-white/25'
                  }`}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00BAF2]/30 bg-[#00BAF2]/12 text-[#00BAF2]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-[#F7FAFC]">{mod.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#9FB0C7]">{mod.desc}</p>
                </motion.button>
              );
            })}
          </div>

          {/* Animated Convergence Paths Highlighting Selected Stream */}
          <div className="hidden lg:col-span-2 lg:flex lg:items-center lg:justify-center">
            <svg key={visitKey} viewBox="0 0 180 220" className="h-52 w-full" aria-hidden="true">
              {[35, 85, 135, 185].map((y, idx) => {
                const pathD = `M 8 ${y} C 85 ${y}, 95 110, 172 110`;
                const isSelectedPath = idx === selectedIdx;
                return (
                  <g key={y}>
                    <motion.path
                      d={pathD}
                      fill="none"
                      stroke={isSelectedPath ? '#00BAF2' : 'rgba(0,186,242,0.28)'}
                      strokeWidth={isSelectedPath ? 2.8 : 1.5}
                      initial={effectivelyPaused ? false : { pathLength: 0 }}
                      animate={inView ? { pathLength: 1 } : { pathLength: 0 }}
                      transition={{ duration: 0.7, delay: idx * 0.1 }}
                    />
                    {!effectivelyPaused && inView && (
                      <circle
                        r={isSelectedPath ? 4.2 : 2.6}
                        fill="#00BAF2"
                        opacity={isSelectedPath ? 1 : 0.45}
                      >
                        <animateMotion dur={`${1.4 + idx * 0.18}s`} repeatCount="indefinite" path={pathD} />
                      </circle>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Central AI Core + Live Selected Trace Preview */}
          <motion.div
            key={`core-${visitKey}`}
            initial={effectivelyPaused ? false : { opacity: 0, scale: 0.94 }}
            animate={inView ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="rounded-2xl border border-[#00BAF2]/35 bg-[#060D1C]/90 p-5 lg:col-span-5"
          >
            <div className="flex items-center gap-3 border-b border-white/10 pb-3.5">
              <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-[#002970] text-[#00BAF2]">
                <Cpu className="h-5 w-5" />
                {!effectivelyPaused && (
                  <span className="ambient-animated absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#00BAF2] animate-ping" />
                )}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
                  Structured Intent Contract
                </p>
                <p className="text-sm font-medium text-[#F7FAFC]">
                  Schema-validated extraction (zero fabricated facts)
                </p>
              </div>
            </div>

            <div className="mt-3.5 rounded-xl border border-[#00BAF2]/25 bg-[#002970]/25 p-3 text-xs">
              <p className="font-semibold text-[#00BAF2]">{activeMod.title} Stream Transformation</p>
              <p className="mt-1 text-[#CBD5E1]">{activeMod.sample}</p>
              <p className="mt-1.5 font-medium text-[#F7FAFC]">{activeMod.output}</p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
              {[
                ['Observed Facts', 'Exact text & visual cues'],
                ['Expected Direction', 'Incoming vs Outgoing'],
                ['Missing Context', 'Explicitly surfaced gaps'],
                ['Language Aware', 'EN / HI / Hinglish / KN'],
              ].map(([title, sub]) => (
                <div key={title} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <p className="font-semibold text-[#F7FAFC]">{title}</p>
                  <p className="mt-0.5 text-[11px] text-[#9FB0C7]">{sub}</p>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
