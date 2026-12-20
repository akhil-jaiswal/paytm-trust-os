import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { useProductTour } from './tourState';

export function TourInvitation() {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();
  const { invitation, activeTourId, startTour, dismissInvitation } = useProductTour();

  // Keep attached visually above TrustBot; never overlap open chat drawer or active spotlight tour
  const isVisible = Boolean(invitation && activeTourId === null && !trustBot?.isOpen);

  return (
    <AnimatePresence mode="wait">
      {isVisible && invitation && (
        <motion.aside
          key={`${invitation.kind}-${invitation.tourId}`}
          role="dialog"
          aria-label="TrustBot Tour Invitation"
          data-tour-invitation="true"
          initial={effectivelyPaused ? false : { opacity: 0, y: 18, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            effectivelyPaused
              ? { opacity: 0, transition: { duration: 0 } }
              : {
                  opacity: 0,
                  scale: 0.92,
                  y: 8,
                  transition: { duration: 0.2, ease: 'easeOut' },
                }
          }
          transition={
            effectivelyPaused
              ? { duration: 0 }
              : { type: 'spring', stiffness: 380, damping: 26, mass: 0.85 }
          }
          className="fixed bottom-[120px] right-4 z-[45] w-[min(90vw,318px)] rounded-2xl border border-[#E2E8F0] bg-white p-4 text-[#172B4D] shadow-[0_18px_46px_rgba(15,23,42,0.22)] sm:bottom-[132px] sm:right-5 lg:bottom-[148px]"
        >
          <p className="text-[13px] font-medium leading-relaxed text-[#172B4D]">
            {invitation.description}
          </p>

          <div className="mt-3.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => dismissInvitation(true)}
              className="inline-flex min-h-[36px] flex-1 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] px-3 py-1.5 text-xs font-semibold text-[#64748B] transition hover:bg-[#E2E8F0]/70 hover:text-[#172B4D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              Not Now
            </button>
            <button
              type="button"
              onClick={() => startTour(invitation.tourId, 0)}
              className="inline-flex min-h-[36px] flex-1 items-center justify-center rounded-xl bg-[#002970] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#00348C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              Start Tour
            </button>
          </div>

          {/* Subtle downward pointer anchored over TrustBot avatar */}
          <span
            aria-hidden="true"
            className="absolute -bottom-1.5 right-9 h-3 w-3 rotate-45 border-b border-r border-[#E2E8F0] bg-white sm:right-10 lg:right-12"
          />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
