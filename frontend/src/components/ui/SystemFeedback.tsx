import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';

export interface ToastMessage {
  id: number;
  tone: 'info' | 'success' | 'warning';
  message: string;
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  const { effectivelyPaused } = useMotionSettings();

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-5 z-50 flex max-w-sm flex-col items-start gap-2"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={effectivelyPaused ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={effectivelyPaused ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.22 }}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs shadow-2xl backdrop-blur-xl ${
              toast.tone === 'warning'
                ? 'border-amber-400/40 bg-[#1B1608]/90 text-amber-100'
                : toast.tone === 'success'
                  ? 'border-[#00BAF2]/45 bg-[#061830]/92 text-[#F7FAFC]'
                  : 'border-white/15 bg-[#0B152A]/92 text-[#CBD5E1]'
            }`}
          >
            {toast.tone === 'warning' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            ) : toast.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00BAF2]" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00BAF2]" />
            )}
            <span className="leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="rounded-md p-0.5 text-[#9FB0C7] hover:text-[#F7FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading Trust OS workspace"
      className="mx-auto w-full max-w-[1380px] space-y-5 px-4 py-10 sm:px-6 lg:px-8"
    >
      <div className="h-8 w-64 rounded-xl bg-white/[0.06]" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-72 rounded-2xl border border-white/10 bg-[#0B152A]/65 p-5 lg:col-span-5" />
        <div className="h-72 rounded-2xl border border-white/10 bg-[#0B152A]/65 p-5 lg:col-span-7" />
      </div>
    </div>
  );
}
