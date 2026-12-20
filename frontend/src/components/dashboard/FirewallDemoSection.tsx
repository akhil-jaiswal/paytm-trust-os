import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { FIREWALL_SIMULATION_PRESETS } from '../../data/demoScenarios';
import { useViewportReplay } from '../../hooks/useViewportReplay';
import { useOptionalProductTour } from '../tour/tourState';
import { trustApi } from '../../lib/api';
import { formatProposedFlowLabel, type NavTab, type ReconciliationRecord } from '../../types/trust';

export function FirewallDemoSection({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { ref, inView, visitKey } = useViewportReplay<HTMLElement>(0.16);
  const { effectivelyPaused } = useMotionSettings();
  const productTour = useOptionalProductTour();
  const [selectedPresetId, setSelectedPresetId] = useState(FIREWALL_SIMULATION_PRESETS[0].id);
  const [result, setResult] = useState<ReconciliationRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [showAllReasons, setShowAllReasons] = useState(false);

  const navigateCard = (tab: NavTab) =>
    productTour ? productTour.handleDashboardCardNavigation(tab) : onNavigate(tab);

  const selectedPreset =
    FIREWALL_SIMULATION_PRESETS.find((p) => p.id === selectedPresetId) ?? FIREWALL_SIMULATION_PRESETS[0];

  useEffect(() => {
    let active = true;
    const preset = FIREWALL_SIMULATION_PRESETS.find((p) => p.id === selectedPresetId);
    if (!preset) return;

    trustApi
      .evaluateReconciliationStateless(preset.payload)
      .then((res) => {
        if (active) setResult(res);
      })
      .catch(() => {
        if (active) setResult(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPresetId]);

  const handleSelectPreset = (id: string) => {
    setLoading(true);
    setShowAllReasons(false);
    setSelectedPresetId(id);
  };

  const hasMismatch = result?.mismatch_detected ?? false;
  const mismatchCodes = new Set(result?.mismatches.map((m) => m.category) ?? []);
  const directionConflict = mismatchCodes.has('direction_mismatch');
  const amountConflict = mismatchCodes.has('amount_inconsistency');
  const recipientConflict = mismatchCodes.has('recipient_inconsistency');

  const shieldTone =
    result === null
      ? 'border-[#00BAF2]/40 bg-[#002970]/60 text-[#00BAF2]'
      : hasMismatch
        ? 'border-red-500/50 bg-red-500/18 text-red-300'
        : 'border-amber-400/45 bg-amber-500/15 text-amber-200';

  return (
    <section
      ref={ref}
      data-tour="dashboard-scroll-firewall"
      className="relative mx-auto w-full max-w-[1380px] px-4 py-14 sm:px-6 sm:py-20 lg:px-8"
    >
      <div className="trust-glass-card rounded-[28px] p-6 sm:p-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
              Section 03 — Payment Intent Firewall
            </span>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-4xl">
              Does this payment match what you expected?
            </h2>
            <p className="mt-1 text-xs text-amber-200">
              Interactive Simulated Scenario — Check whether a request receives or sends money (no real money moves).
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateCard('intent-firewall')}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[#00BAF2]/45 bg-[#002970]/65 px-5 py-3 text-sm font-semibold text-[#F7FAFC] transition hover:bg-[#002970]"
          >
            <span>Launch Intent Firewall</span>
            <ArrowRight className="h-4 w-4 text-[#00BAF2]" />
          </button>
        </div>

        {/* Interactive Scenario Pills */}
        <div className="mt-5 flex flex-wrap gap-2">
          {FIREWALL_SIMULATION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset.id)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                selectedPresetId === preset.id
                  ? 'border-[#00BAF2]/60 bg-[#002970]/80 text-[#F7FAFC]'
                  : 'border-white/12 bg-white/[0.03] text-[#9FB0C7] hover:text-[#F7FAFC]'
              }`}
            >
              {preset.label} (Simulated)
            </button>
          ))}
        </div>

        {/* Converging Split-Screen Comparison */}
        <div className="mt-6 grid grid-cols-1 items-center gap-4 lg:grid-cols-11">
          {/* Left: What Customer Intends */}
          <motion.div
            key={`left-${selectedPresetId}-${visitKey}`}
            initial={effectivelyPaused ? false : { opacity: 0, x: -24 }}
            animate={inView ? { opacity: 1, x: 0 } : { opacity: 0, x: -24 }}
            transition={{ duration: 0.45 }}
            className="rounded-2xl border border-[#00BAF2]/30 bg-[#060D1C]/85 p-5 lg:col-span-4"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
              What you expected
            </p>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2 rounded-lg bg-white/[0.02] px-2.5 py-1.5">
                <dt className="text-[#9FB0C7]">Expected Action</dt>
                <dd className="font-semibold capitalize text-[#F7FAFC]">
                  {selectedPreset.payload.intended_action.replace(/_/g, ' ')}
                </dd>
              </div>
              <div
                className={`flex justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                  directionConflict
                    ? 'border-red-500/45 bg-red-500/10'
                    : 'border-transparent bg-white/[0.02]'
                }`}
              >
                <dt className="text-[#9FB0C7]">Expected Direction</dt>
                <dd className="font-semibold capitalize text-[#F7FAFC]">
                  {selectedPreset.payload.intended_direction}
                </dd>
              </div>
              <div
                className={`flex justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                  amountConflict
                    ? 'border-red-500/45 bg-red-500/10'
                    : 'border-transparent bg-white/[0.02]'
                }`}
              >
                <dt className="text-[#9FB0C7]">Expected Amount</dt>
                <dd className="font-semibold tabular-nums text-[#F7FAFC]">
                  INR {(selectedPreset.payload.intended_amount_inr ?? 0).toLocaleString('en-IN')}
                </dd>
              </div>
              <div
                className={`flex justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                  recipientConflict
                    ? 'border-red-500/45 bg-red-500/10'
                    : 'border-transparent bg-white/[0.02]'
                }`}
              >
                <dt className="text-[#9FB0C7]">Expected Party</dt>
                <dd className="font-semibold text-[#F7FAFC]">
                  {selectedPreset.payload.intended_recipient ?? 'Unspecified'}
                </dd>
              </div>
            </dl>
          </motion.div>

          {/* Center: Alignment Conduit & Shield Barrier */}
          <div className="flex flex-col items-center justify-center gap-2 py-2 lg:col-span-3">
            <div className="hidden w-full items-center gap-2 lg:flex" aria-hidden="true">
              <div className="h-[2px] flex-1 bg-gradient-to-r from-[#00BAF2]/70 to-transparent" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9FB0C7]">
                Rules Engine
              </span>
              <div
                className={`h-[2px] flex-1 bg-gradient-to-l ${
                  hasMismatch ? 'from-red-500/70' : 'from-amber-400/60'
                } to-transparent`}
              />
            </div>

            <motion.div
              key={`shield-${selectedPresetId}-${result?.overall_verdict ?? 'loading'}`}
              initial={effectivelyPaused ? false : { scale: 0.85, opacity: 0.5 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35 }}
              className={`flex h-20 w-20 items-center justify-center rounded-2xl border ${shieldTone} shadow-xl`}
            >
              {loading ? (
                <Loader2 className="h-8 w-8 animate-spin" />
              ) : hasMismatch ? (
                <ShieldAlert className="h-9 w-9" />
              ) : (
                <ShieldCheck className="h-9 w-9" />
              )}
            </motion.div>
            <span className="text-center text-xs font-semibold uppercase tracking-wider text-[#F7FAFC]">
              {result ? result.overall_verdict.replace(/_/g, ' ') : 'Evaluating rules'}
            </span>
          </div>

          {/* Right: What Transaction Actually Does */}
          <motion.div
            key={`right-${selectedPresetId}-${visitKey}`}
            initial={effectivelyPaused ? false : { opacity: 0, x: 24 }}
            animate={inView ? { opacity: 1, x: 0 } : { opacity: 0, x: 24 }}
            transition={{ duration: 0.45 }}
            className={`rounded-2xl border p-5 lg:col-span-4 ${
              hasMismatch ? 'border-red-500/40 bg-red-950/20' : 'border-white/15 bg-[#060D1C]/85'
            }`}
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-[#CBD5E1]">
              What this payment would do
            </p>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div
                className={`flex justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                  directionConflict
                    ? 'border-red-500/45 bg-red-500/10'
                    : 'border-transparent bg-white/[0.02]'
                }`}
              >
                <dt className="text-[#9FB0C7]">Simulated Flow</dt>
                <dd className="font-semibold text-[#F7FAFC]">
                  {formatProposedFlowLabel(selectedPreset.payload.proposed_flow_type)}
                </dd>
              </div>
              <div
                className={`flex justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                  amountConflict
                    ? 'border-red-500/45 bg-red-500/10'
                    : 'border-transparent bg-white/[0.02]'
                }`}
              >
                <dt className="text-[#9FB0C7]">Actual Debit</dt>
                <dd className="font-semibold tabular-nums text-[#F7FAFC]">
                  INR {(selectedPreset.payload.proposed_amount_inr ?? 0).toLocaleString('en-IN')}
                </dd>
              </div>
              <div
                className={`flex justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                  recipientConflict
                    ? 'border-red-500/45 bg-red-500/10'
                    : 'border-transparent bg-white/[0.02]'
                }`}
              >
                <dt className="text-[#9FB0C7]">UPI Handle</dt>
                <dd className="font-mono text-[#F7FAFC]">
                  {selectedPreset.payload.proposed_upi_id ?? 'N/A'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 rounded-lg bg-white/[0.02] px-2.5 py-1.5">
                <dt className="text-[#9FB0C7]">Simulated Status</dt>
                <dd className="text-amber-200">Simulated Only</dd>
              </div>
            </dl>
          </motion.div>
        </div>

        {/* Genuine Discrepancy Output */}
        {result && (
          <div className="mt-5 rounded-2xl border border-white/10 bg-[#060D1C]/75 p-4 text-xs">
            {result.mismatches.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-red-300">
                    Key warning ({result.mismatches.length}{' '}
                    {result.mismatches.length === 1 ? 'reason' : 'reasons'} found):
                  </p>
                  {result.mismatches.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowAllReasons((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
                    >
                      <span>
                        {showAllReasons
                          ? 'Hide extra reasons'
                          : `See all ${result.mismatches.length} reasons`}
                      </span>
                      {showAllReasons ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {(showAllReasons ? result.mismatches : result.mismatches.slice(0, 1)).map((m) => (
                    <div
                      key={m.rule_code}
                      className={`rounded-xl border border-red-500/25 bg-red-500/10 p-3 ${
                        !showAllReasons ? 'md:col-span-2' : ''
                      }`}
                    >
                      <p className="font-semibold text-[#F7FAFC]">{m.title}</p>
                      <p className="mt-1 text-[#CBD5E1]">{m.explanation}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[#CBD5E1]">
                No obvious mismatch found for these simulated details. {result.safety_disclaimer}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
