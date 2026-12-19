import { lazy, Suspense } from 'react';
import { ChevronDown, ExternalLink, Play, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../context/motionState';
import type { AnalysisRecord, DashboardStats, NavTab } from '../types/trust';
import { StatsStrip } from './StatsStrip';

const DashboardScrollSections = lazy(() =>
  import('./DashboardScrollSections').then((m) => ({
    default: m.DashboardScrollSections,
  })),
);

interface DashboardHeroProps {
  stats: DashboardStats | null;
  analyses: AnalysisRecord[];
  loading: boolean;
  onNavigate: (tab: NavTab) => void;
  onCardNavigate?: (tab: NavTab) => void;
}

export function DashboardHero({
  stats,
  analyses,
  loading,
  onNavigate,
  onCardNavigate,
}: DashboardHeroProps) {
  const { dashboardReplayToken, effectivelyPaused } = useMotionSettings();
  const openCardTarget = onCardNavigate ?? onNavigate;

  const handleScrollExplore = () => {
    const target = document.getElementById('section-particle-shield');
    target?.scrollIntoView({ behavior: effectivelyPaused ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div key={dashboardReplayToken}>
      {/* Approved First-Screen Cinematic Hero Composition (Preserved) */}
      <div className="mx-auto flex min-h-[calc(100vh-88px)] w-full max-w-[1380px] flex-col justify-between px-4 pb-5 pt-7 sm:px-6 sm:pt-12 lg:px-8">
        <div data-tour="dashboard-hero" className="my-auto max-w-[790px] py-4 sm:py-6">
          <motion.div
            initial={effectivelyPaused ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, delay: 0.04, ease: 'easeOut' }}
            className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-[#0B152A]/75 px-3.5 py-1.5 text-xs font-medium backdrop-blur-md"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#00BAF2]" />
            <span className="text-[#F7FAFC]">AI-Powered Financial</span>
            <span className="text-[#9FB0C7]">Trust Intelligence</span>
          </motion.div>

          {/* Masked two-line typography reveal with subtle cyan illumination */}
          <h1 className="mt-6 text-[2.35rem] font-semibold leading-[1.08] tracking-[-0.03em] text-[#F7FAFC] sm:text-5xl lg:text-[3.85rem] xl:text-[4.1rem]">
            <span className="block overflow-hidden pb-1">
              <motion.span
                className="block"
                initial={effectivelyPaused ? false : { y: '105%', opacity: 0 }}
                animate={{ y: '0%', opacity: 1 }}
                transition={{ duration: 0.52, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
              >
                Protect the{' '}
                <span className="trust-cyan-glow trust-cyan-illuminate">decision</span>
                <span className="text-[#F7FAFC]">,</span>
              </motion.span>
            </span>
            <span className="block overflow-hidden">
              <motion.span
                className="block"
                initial={effectivelyPaused ? false : { y: '105%', opacity: 0 }}
                animate={{ y: '0%', opacity: 1 }}
                transition={{ duration: 0.56, delay: 0.19, ease: [0.22, 1, 0.36, 1] }}
              >
                not just the transaction.
              </motion.span>
            </span>
          </h1>

          <motion.p
            initial={effectivelyPaused ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.25, ease: 'easeOut' }}
            className="mt-5 max-w-[530px] text-base leading-relaxed text-[#B6C5DA] sm:text-[1.08rem]"
          >
            Understand payment intent, detect potential manipulation, and make informed financial
            decisions with AI.
          </motion.p>

          <motion.div
            initial={effectivelyPaused ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.31, ease: 'easeOut' }}
            className="mt-8 flex flex-wrap items-center gap-3.5"
          >
            <button
              type="button"
              data-tour="dashboard-new-analysis"
              onClick={() => openCardTarget('analyses')}
              className="group inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-6 py-3.5 text-[0.95rem] font-semibold text-[#F7FAFC] shadow-[0_12px_32px_rgba(0,186,242,0.32)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_38px_rgba(0,186,242,0.45)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <Play className="h-4 w-4 fill-current transition-transform group-hover:scale-110" />
              <span>New Analysis</span>
            </button>

            <button
              type="button"
              onClick={() => openCardTarget('intent-firewall')}
              className="inline-flex items-center gap-2.5 rounded-xl border border-white/18 bg-[#0B152A]/75 px-6 py-3.5 text-[0.95rem] font-medium text-[#F7FAFC] backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:border-[#00BAF2]/55 hover:bg-[#0E1C38]/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <span>View Live Demo</span>
              <ExternalLink className="h-4 w-4 text-[#CBD5E1]" />
            </button>
          </motion.div>
        </div>

        <div className="space-y-4 pt-4">
          <StatsStrip stats={stats} loading={loading} onNavigate={openCardTarget} />

          <div className="flex flex-col items-center justify-center gap-1.5 text-center">
            <button
              type="button"
              onClick={handleScrollExplore}
              className="group inline-flex flex-col items-center gap-1 rounded-xl px-3 py-1 text-xs text-[#9FB0C7] transition hover:text-[#F7FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <span className="inline-flex h-7 w-4 items-start justify-center rounded-full border border-white/25 p-1">
                <span
                  className={`h-1.5 w-1 rounded-full bg-[#00BAF2] ${
                    effectivelyPaused ? '' : 'animate-bounce'
                  }`}
                />
              </span>
              <span className="text-[11px] font-medium tracking-wide">
                Scroll to explore Trust OS
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-[#9FB0C7] transition-transform group-hover:translate-y-0.5" />
            </button>

            <p className="text-[11px] text-[#7E92AD]">
              Independent hackathon prototype designed for the Paytm ecosystem.
            </p>
          </div>
        </div>
      </div>

      {/* Connected Scroll Sections Below Approved Hero */}
      <Suspense fallback={null}>
        <DashboardScrollSections analyses={analyses} onNavigate={onNavigate} />
      </Suspense>
    </div>
  );
}
