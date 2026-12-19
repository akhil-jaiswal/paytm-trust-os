import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import { useMotionSettings } from '../../context/motionState';
import { useProductTour } from './tourState';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

const TOOLTIP_WIDTH = 344;
const VIEWPORT_PAD = 12;

export function TourOverlay() {
  const { effectivelyPaused } = useMotionSettings();
  const {
    activeTourId,
    stepIndex,
    currentStep,
    totalSteps,
    tourLabel,
    nextStep,
    prevStep,
    closeTour,
  } = useProductTour();

  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const [tooltipHeight, setTooltipHeight] = useState(215);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const nextBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastStepKeyRef = useRef<string>('');

  const measureTarget = useCallback(
    (scrollIntoView: boolean) => {
      if (!currentStep || typeof window === 'undefined') {
        setTargetRect(null);
        return;
      }
      const primary = document.querySelector(currentStep.targetSelector) as HTMLElement | null;
      const fallback =
        !primary && currentStep.fallbackSelector
          ? (document.querySelector(currentStep.fallbackSelector) as HTMLElement | null)
          : null;
      const target = primary ?? fallback;
      setUsingFallback(!primary && Boolean(fallback));

      if (!target) {
        setTargetRect(null);
        return;
      }

      if (scrollIntoView && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({
          behavior: effectivelyPaused ? 'auto' : 'smooth',
          block: 'nearest',
          inline: 'nearest',
        });
      }

      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setTargetRect(null);
        return;
      }
      setTargetRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      });
    },
    [currentStep, effectivelyPaused],
  );

  useLayoutEffect(() => {
    if (!activeTourId || !currentStep) {
      lastStepKeyRef.current = '';
      return;
    }

    const stepKey = `${activeTourId}:${currentStep.id}`;
    const isNewStep = lastStepKeyRef.current !== stepKey;
    lastStepKeyRef.current = stepKey;

    measureTarget(isNewStep);
    const rafId = window.requestAnimationFrame(() => measureTarget(false));
    const timerId = window.setTimeout(() => measureTarget(false), 180);

    const onReposition = () => measureTarget(false);
    window.addEventListener('resize', onReposition, { passive: true });
    window.addEventListener('scroll', onReposition, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition);
    };
  }, [activeTourId, currentStep, measureTarget]);

  useEffect(() => {
    if (!activeTourId || !currentStep) return;
    if (dialogRef.current) {
      const h = dialogRef.current.getBoundingClientRect().height;
      if (h > 60) setTooltipHeight(h);
    }
    const focusTimer = window.setTimeout(() => {
      nextBtnRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(focusTimer);
  }, [activeTourId, currentStep, stepIndex]);

  useEffect(() => {
    if (!activeTourId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeTour();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nextStep();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevStep();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTourId, closeTour, nextStep, prevStep]);

  if (!activeTourId || !currentStep) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cardWidth = Math.min(TOOLTIP_WIDTH, vw - VIEWPORT_PAD * 2);
  const gap = 14;

  // Compute non-overlapping floating position relative to targetRect
  let cardTop = Math.max(VIEWPORT_PAD, Math.round((vh - tooltipHeight) / 2));
  let cardLeft = Math.max(VIEWPORT_PAD, Math.round((vw - cardWidth) / 2));

  if (targetRect && vw >= 640) {
    const spaceBelow = vh - (targetRect.top + targetRect.height) - VIEWPORT_PAD;
    const spaceAbove = targetRect.top - VIEWPORT_PAD;
    const spaceRight = vw - (targetRect.left + targetRect.width) - VIEWPORT_PAD;
    const spaceLeft = targetRect.left - VIEWPORT_PAD;

    const preferred = currentStep.placement ?? 'auto';
    if (
      (preferred === 'right' || (preferred === 'auto' && spaceRight >= cardWidth + gap)) &&
      spaceRight >= cardWidth + gap
    ) {
      cardLeft = Math.min(vw - cardWidth - VIEWPORT_PAD, targetRect.left + targetRect.width + gap);
      cardTop = Math.max(
        VIEWPORT_PAD,
        Math.min(vh - tooltipHeight - VIEWPORT_PAD, targetRect.top),
      );
    } else if (
      (preferred === 'left' || (preferred === 'auto' && spaceLeft >= cardWidth + gap)) &&
      spaceLeft >= cardWidth + gap
    ) {
      cardLeft = Math.max(VIEWPORT_PAD, targetRect.left - cardWidth - gap);
      cardTop = Math.max(
        VIEWPORT_PAD,
        Math.min(vh - tooltipHeight - VIEWPORT_PAD, targetRect.top),
      );
    } else if (
      (preferred === 'top' && spaceAbove >= tooltipHeight + gap) ||
      (spaceBelow < tooltipHeight + gap && spaceAbove >= tooltipHeight + gap)
    ) {
      cardTop = Math.max(VIEWPORT_PAD, targetRect.top - tooltipHeight - gap);
      cardLeft = Math.max(
        VIEWPORT_PAD,
        Math.min(vw - cardWidth - VIEWPORT_PAD, targetRect.left),
      );
    } else if (spaceBelow >= tooltipHeight + gap) {
      cardTop = Math.min(vh - tooltipHeight - VIEWPORT_PAD, targetRect.top + targetRect.height + gap);
      cardLeft = Math.max(
        VIEWPORT_PAD,
        Math.min(vw - cardWidth - VIEWPORT_PAD, targetRect.left),
      );
    } else {
      // Fallback safely pinned to bottom-left corner without covering central hero actions
      cardTop = Math.max(VIEWPORT_PAD, vh - tooltipHeight - VIEWPORT_PAD - 8);
      cardLeft = VIEWPORT_PAD;
    }
  } else if (targetRect) {
    // Mobile (<640px): place either above or below target cleanly inside viewport
    const spaceBelow = vh - (targetRect.top + targetRect.height) - VIEWPORT_PAD;
    const spaceAbove = targetRect.top - VIEWPORT_PAD;
    cardLeft = VIEWPORT_PAD;
    if (spaceBelow >= tooltipHeight + gap) {
      cardTop = Math.min(vh - tooltipHeight - VIEWPORT_PAD, targetRect.top + targetRect.height + gap);
    } else if (spaceAbove >= tooltipHeight + gap) {
      cardTop = Math.max(VIEWPORT_PAD, targetRect.top - tooltipHeight - gap);
    } else {
      cardTop = vh - tooltipHeight - VIEWPORT_PAD;
    }
  }

  const descriptionText =
    usingFallback && currentStep.emptyStateDescription
      ? `${currentStep.description} ${currentStep.emptyStateDescription}`
      : currentStep.description;

  const isLastStep = stepIndex >= totalSteps - 1;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[55]"
      data-tour-overlay="true"
      aria-live="polite"
    >
      {/* Dimmed backdrop with glowing cyan spotlight cutout over real element */}
      {targetRect ? (
        <div
          aria-hidden="true"
          style={{
            top: Math.max(0, targetRect.top - 6),
            left: Math.max(0, targetRect.left - 6),
            width: Math.min(vw, targetRect.width + 12),
            height: Math.min(vh, targetRect.height + 12),
            boxShadow:
              '0 0 0 9999px rgba(4, 10, 22, 0.72), 0 0 0 2px rgba(0, 186, 242, 0.9), 0 0 28px rgba(0, 186, 242, 0.35)',
          }}
          className="pointer-events-none fixed rounded-2xl"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-[#040A16]/72 transition-opacity duration-200"
        />
      )}

      {/* Light Paytm-Inspired Floating Tour Dialog Card */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="false"
        aria-label={`${tourLabel}: ${currentStep.title}`}
        style={{
          top: `${cardTop}px`,
          left: `${cardLeft}px`,
          width: `${cardWidth}px`,
        }}
        className="pointer-events-auto fixed z-[56] rounded-2xl border border-[#E2E8F0] bg-white p-4 text-[#172B4D] shadow-[0_22px_54px_rgba(15,23,42,0.28)] transition-opacity duration-150"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#002970]">
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider">
            <Compass className="h-3.5 w-3.5 text-[#00BAF2]" />
            Step {stepIndex + 1} of {totalSteps}
          </span>
          <button
            type="button"
            onClick={closeTour}
            aria-label="Close guided tour"
            className="rounded-lg p-1 text-[#64748B] transition hover:bg-[#F5F7FA] hover:text-[#172B4D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="mt-2 text-[15px] font-semibold tracking-tight text-[#172B4D]">
          {currentStep.title}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">{descriptionText}</p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
          <button
            type="button"
            onClick={closeTour}
            className="text-xs font-medium text-[#64748B] transition hover:text-[#172B4D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
          >
            Skip
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={prevStep}
              disabled={stepIndex === 0}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] px-3 py-1.5 text-xs font-medium text-[#172B4D] transition hover:bg-[#E2E8F0]/70 disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <button
              ref={nextBtnRef}
              type="button"
              onClick={nextStep}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#002970] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#00348C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <span>{isLastStep ? 'Finish' : 'Next'}</span>
              {!isLastStep && <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
