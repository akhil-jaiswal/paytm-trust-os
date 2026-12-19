import { ArrowRight, CheckCircle2, Shield } from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useViewportReplay } from '../../hooks/useViewportReplay';
import { useOptionalProductTour } from '../tour/tourState';
import type { NavTab } from '../../types/trust';
import { ParticleShield3D } from './ParticleShield3D';

export function ParticleShieldSection({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { ref, inView, visitKey } = useViewportReplay<HTMLElement>(0.18);
  const { effectivelyPaused } = useMotionSettings();
  const productTour = useOptionalProductTour();
  const navigateCard = (tab: NavTab) =>
    productTour ? productTour.handleDashboardCardNavigation(tab) : onNavigate(tab);

  return (
    <section
      id="section-particle-shield"
      data-tour="dashboard-scroll-start"
      ref={ref}
      className="relative mx-auto w-full max-w-[1380px] px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
    >
      <div className="trust-glass-card overflow-hidden rounded-[28px] p-6 sm:p-10 lg:p-12">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <motion.div
            key={`shield-copy-${visitKey}`}
            initial={effectivelyPaused ? false : { opacity: 0, x: -22 }}
            animate={inView ? { opacity: 1, x: 0 } : { opacity: 0, x: -22 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
            className="space-y-5 lg:col-span-6"
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3.5 py-1 text-xs font-semibold text-[#00BAF2]">
              <Shield className="h-3.5 w-3.5" />
              Section 01 — The Intelligence Behind Trust
            </span>

            <h2 className="text-3xl font-semibold tracking-tight text-[#F7FAFC] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.12]">
              Intelligence that understands <span className="text-[#00BAF2]">intent.</span>
            </h2>

            <p className="max-w-xl text-sm leading-relaxed text-[#CBD5E1] sm:text-base">
              Before a single rupee moves, social-engineering attacks persuade people that a debit
              request is a refund, a KYC update, or a prize. Trust OS transforms unstructured context
              into an explicit, inspectable decision shield.
            </p>

            <ul className="space-y-2.5 text-xs text-[#9FB0C7] sm:text-sm">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00BAF2]" />
                <span>Separates probabilistic AI context reading from deterministic safety rules.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00BAF2]" />
                <span>Exposes uncertainty and missing verification details instead of guessing.</span>
              </li>
            </ul>

            <button
              type="button"
              onClick={() => navigateCard('analyses')}
              className="inline-flex items-center gap-2 rounded-xl border border-[#00BAF2]/40 bg-[#002970]/60 px-5 py-2.5 text-sm font-semibold text-[#F7FAFC] transition hover:bg-[#002970]"
            >
              <span>Inspect Decision Pipeline</span>
              <ArrowRight className="h-4 w-4 text-[#00BAF2]" />
            </button>
          </motion.div>

          <div className="lg:col-span-6">
            <ParticleShield3D inView={inView} visitKey={visitKey} />
          </div>
        </div>
      </div>
    </section>
  );
}
