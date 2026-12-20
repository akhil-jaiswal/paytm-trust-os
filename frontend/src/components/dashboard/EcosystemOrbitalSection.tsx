import { useState } from 'react';
import {
  Bell,
  FileCheck2,
  GitBranch,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useViewportReplay } from '../../hooks/useViewportReplay';
import { useOptionalProductTour } from '../tour/tourState';
import type { NavTab } from '../../types/trust';

const ECOSYSTEM_MODULES: {
  id: NavTab;
  title: string;
  subtitle: string;
  detail: string;
  icon: typeof Sparkles;
  angleDeg: number;
}[] = [
  {
    id: 'analyses',
    title: 'AI Analysis',
    subtitle: 'Multimodal Intent Engine',
    detail: 'Understands messages, synthetic screenshots, voice transcripts, and mixed Indian languages.',
    icon: Sparkles,
    angleDeg: -90,
  },
  {
    id: 'intent-firewall',
    title: 'Intent Firewall',
    subtitle: 'Deterministic Reconciliation',
    detail: 'Catches payment direction, decimal amount, and recipient discrepancies independently.',
    icon: ShieldCheck,
    angleDeg: -18,
  },
  {
    id: 'evidence',
    title: 'Evidence Intelligence',
    subtitle: 'Interactive Graph & Audit',
    detail: 'Connects observed evidence, missing info, user confirmations, and verification guidance.',
    icon: GitBranch,
    angleDeg: 54,
  },
  {
    id: 'alerts',
    title: 'Alerts',
    subtitle: 'Session Risk Signals',
    detail: 'Raises reviewable alerts solely from actual completed analyses and mismatches.',
    icon: Bell,
    angleDeg: 126,
  },
  {
    id: 'resolution',
    title: 'Resolution',
    subtitle: 'Case Journey & Drafts',
    detail: 'Tracks local resolution state, editable drafts, redacted exports, and 1930 guidance.',
    icon: FileCheck2,
    angleDeg: 198,
  },
];

export function EcosystemOrbitalSection({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { ref, inView, visitKey } = useViewportReplay<HTMLElement>(0.16);
  const { effectivelyPaused } = useMotionSettings();
  const productTour = useOptionalProductTour();
  const [focusedId, setFocusedId] = useState<NavTab>('analyses');
  const navigateCard = (tab: NavTab) =>
    productTour ? productTour.handleDashboardCardNavigation(tab) : onNavigate(tab);

  const focusedModule =
    ECOSYSTEM_MODULES.find((m) => m.id === focusedId) ?? ECOSYSTEM_MODULES[0];

  return (
    <section
      ref={ref}
      className="relative mx-auto w-full max-w-[1380px] px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20 lg:px-8"
    >
      <div className="trust-glass-card rounded-[28px] p-6 sm:p-10 lg:p-12">
        <div className="text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3.5 py-1 text-xs font-semibold text-[#00BAF2]">
            Section 05 — Trust Across Every Decision
          </span>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#F7FAFC] sm:text-4xl">
            Five connected layers in one unified decision shell
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          {/* Interactive Orbital Ecosystem */}
          <div className="relative mx-auto flex h-[320px] w-full max-w-[440px] items-center justify-center sm:h-[370px] lg:col-span-6">
            <motion.div
              key={`ring-${visitKey}`}
              initial={effectivelyPaused ? false : { scale: 0.78, opacity: 0 }}
              animate={inView ? { scale: 1, opacity: 1 } : { scale: 0.78, opacity: 0 }}
              transition={{ duration: 0.6 }}
              className="relative flex h-[260px] w-[260px] items-center justify-center rounded-full border border-[#00BAF2]/25 bg-[#060D1C]/60 sm:h-[300px] sm:w-[300px]"
            >
              {/* Animated SVG Radial Intelligence Spokes */}
              <svg
                viewBox="0 0 300 300"
                className="pointer-events-none absolute inset-0 h-full w-full"
                aria-hidden="true"
              >
                {ECOSYSTEM_MODULES.map((mod) => {
                  const rad = (mod.angleDeg * Math.PI) / 180;
                  const x2 = 150 + Math.cos(rad) * 124;
                  const y2 = 150 + Math.sin(rad) * 124;
                  const isFocused = focusedId === mod.id;
                  const linePath = `M 150 150 L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
                  return (
                    <g key={`spoke-${mod.id}`}>
                      <path
                        d={linePath}
                        stroke={isFocused ? '#00BAF2' : 'rgba(0,186,242,0.22)'}
                        strokeWidth={isFocused ? 2 : 1.1}
                        fill="none"
                      />
                      {!effectivelyPaused && inView && (
                        <circle r={isFocused ? 3.2 : 2.1} fill="#00BAF2" opacity={isFocused ? 0.95 : 0.45}>
                          <animateMotion dur="2.3s" repeatCount="indefinite" path={linePath} />
                        </circle>
                      )}
                    </g>
                  );
                })}
              </svg>

              <div className="relative z-10 flex h-24 w-24 flex-col items-center justify-center rounded-full border border-[#00BAF2]/45 bg-[#002970]/85 text-center shadow-[0_0_40px_rgba(0,186,242,0.28)]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                  Trust OS
                </span>
                <span className="text-xs font-semibold text-[#F7FAFC]">Core</span>
              </div>

              {ECOSYSTEM_MODULES.map((mod, idx) => {
                const Icon = mod.icon;
                const rad = (mod.angleDeg * Math.PI) / 180;
                const radiusPct = 49;
                const left = 50 + Math.cos(rad) * radiusPct;
                const top = 50 + Math.sin(rad) * radiusPct;
                const isFocused = focusedId === mod.id;

                return (
                  <div
                    key={`${mod.id}-${visitKey}`}
                    style={{ left: `${left}%`, top: `${top}%` }}
                    className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
                  >
                    <motion.button
                      type="button"
                      onMouseEnter={() => setFocusedId(mod.id)}
                      onFocus={() => setFocusedId(mod.id)}
                      onClick={() => navigateCard(mod.id)}
                      initial={effectivelyPaused ? false : { scale: 0, opacity: 0 }}
                      animate={inView ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
                      transition={{ duration: 0.35, delay: 0.15 + idx * 0.08 }}
                      className={`flex flex-col items-center gap-1 rounded-2xl border px-3 py-2 text-center transition ${
                        isFocused
                          ? 'border-[#00BAF2] bg-[#002970] text-[#F7FAFC] shadow-[0_0_24px_rgba(0,186,242,0.35)]'
                          : 'border-white/15 bg-[#0B152A]/95 text-[#CBD5E1] hover:border-[#00BAF2]/55'
                      }`}
                    >
                      <Icon className="h-4 w-4 text-[#00BAF2]" />
                      <span className="whitespace-nowrap text-[11px] font-semibold">{mod.title}</span>
                    </motion.button>
                  </div>
                );
              })}
            </motion.div>
          </div>

          {/* Focused Ecosystem Detail + Closing CTA */}
          <div className="space-y-6 lg:col-span-6">
            <div className="rounded-2xl border border-white/12 bg-[#060D1C]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
                {focusedModule.subtitle}
              </p>
              <h3 className="mt-1 text-xl font-semibold text-[#F7FAFC]">{focusedModule.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#CBD5E1]">{focusedModule.detail}</p>
              <button
                type="button"
                onClick={() => navigateCard(focusedModule.id)}
                className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[#00BAF2]/40 bg-[#002970]/60 px-4 py-2 text-xs font-semibold text-[#00BAF2] hover:bg-[#002970]"
              >
                Open {focusedModule.title}
              </button>
              {productTour && (
                <button
                  type="button"
                  onClick={() => productTour.openTrustBotTour()}
                  className="ml-2.5 mt-4 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
                >
                  Tour TrustBot
                </button>
              )}
            </div>

            <div className="space-y-4 border-t border-white/10 pt-5">
              <h3 className="text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
                Understand before you pay.
              </h3>
              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onNavigate('analyses')}
                  className="inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-6 py-3.5 text-sm font-semibold text-[#F7FAFC] shadow-[0_12px_32px_rgba(0,186,242,0.3)] transition hover:brightness-110"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Start New Analysis</span>
                </button>
              </div>
              <p className="text-xs text-[#9FB0C7]">
                Independent hackathon prototype designed for the Paytm ecosystem. No real money moves
                and no live Paytm or banking accounts are connected.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
