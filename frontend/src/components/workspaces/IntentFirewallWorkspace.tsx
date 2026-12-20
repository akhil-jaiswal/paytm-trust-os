import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Loader2,
  PauseCircle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { useOptionalProductTour } from '../tour/tourState';
import { FIREWALL_SIMULATION_PRESETS } from '../../data/demoScenarios';
import { ApiError, trustApi } from '../../lib/api';
import {
  focusAndScrollToField,
  formatDirectionLabel,
  formatInrAmount,
  parsePositiveAmount,
} from '../../lib/formatters';
import {
  formatProposedFlowLabel,
  type AnalysisRecord,
  type IntendedAction,
  type IntendedDirection,
  type ProposedFlowType,
  type ReconciliationRecord,
  type SandboxDecision,
} from '../../types/trust';

interface IntentFirewallWorkspaceProps {
  linkedAnalysis: AnalysisRecord | null;
  reconciliations: ReconciliationRecord[];
  onReconciliationChanged: () => Promise<void>;
  onActiveReconciliationChange?: (rec: ReconciliationRecord | null) => void;
}

const ACTION_IMPLIED_DIRECTION: Partial<Record<IntendedAction, IntendedDirection>> = {
  receive_payment: 'incoming',
  receive_refund: 'incoming',
  receive_prize: 'incoming',
  pay_merchant: 'outgoing',
  peer_transfer: 'outgoing',
  kyc_update: 'none',
  account_verification: 'none',
};

function deriveDisplayVerdict(rec: ReconciliationRecord): 'SAFE' | 'CAUTION' | 'HOLD' {
  if (rec.verdict_label) return rec.verdict_label;
  if (rec.mismatch_detected || rec.overall_verdict === 'mismatch_detected') return 'HOLD';
  if (rec.overall_verdict === 'no_rule_conflict_detected') return 'SAFE';
  return 'CAUTION';
}

export function IntentFirewallWorkspace({
  linkedAnalysis,
  onReconciliationChanged,
  onActiveReconciliationChange,
}: IntentFirewallWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();
  const productTour = useOptionalProductTour();
  const linkedIntent = linkedAnalysis?.extracted_intent ?? null;
  const linkedProposedFlow: ProposedFlowType =
    linkedAnalysis?.reconciliation?.proposed_flow_type ?? 'unknown';
  const [intendedAction, setIntendedAction] = useState<IntendedAction>(
    linkedIntent?.intended_action ?? 'unknown',
  );
  const [intendedDirection, setIntendedDirection] = useState<IntendedDirection>(
    linkedIntent?.intended_direction ?? 'unknown',
  );
  const [intendedAmount, setIntendedAmount] = useState(
    linkedIntent?.stated_amount_inr !== null && linkedIntent?.stated_amount_inr !== undefined
      ? String(linkedIntent.stated_amount_inr)
      : '',
  );
  const [intendedRecipient, setIntendedRecipient] = useState(
    linkedIntent?.stated_counterparty ?? '',
  );
  const [proposedFlow, setProposedFlow] = useState<ProposedFlowType>(linkedProposedFlow);
  const [proposedAmount, setProposedAmount] = useState(
    linkedAnalysis?.reconciliation?.proposed_amount_inr !== null &&
      linkedAnalysis?.reconciliation?.proposed_amount_inr !== undefined
      ? String(linkedAnalysis.reconciliation.proposed_amount_inr)
      : '',
  );
  const [proposedRecipientName, setProposedRecipientName] = useState(
    linkedAnalysis?.reconciliation?.proposed_recipient_name ?? '',
  );
  const [proposedUpiId, setProposedUpiId] = useState(
    linkedAnalysis?.reconciliation?.proposed_upi_id ?? '',
  );
  const [proposedNote, setProposedNote] = useState(
    linkedAnalysis?.reconciliation?.proposed_note ?? '',
  );
  const [contextNotes, setContextNotes] = useState(linkedAnalysis?.input_excerpt ?? '');

  const [running, setRunning] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notesOpen, setNotesOpen] = useState(false);
  const [showAllReasons, setShowAllReasons] = useState(false);
  const [activeRec, setActiveRec] = useState<ReconciliationRecord | null>(
    linkedAnalysis?.reconciliation ?? null,
  );

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const invalidateActiveResult = () => {
    setErrorMsg(null);
    setShowAllReasons(false);
    if (activeRec !== null) {
      setActiveRec(null);
      onActiveReconciliationChange?.(null);
    }
  };

  const handleActionChange = (nextAction: IntendedAction) => {
    setIntendedAction(nextAction);
    const derived = ACTION_IMPLIED_DIRECTION[nextAction];
    if (derived) {
      setIntendedDirection(derived);
    } else if (nextAction === 'unknown') {
      setIntendedDirection('unknown');
    }
    invalidateActiveResult();
  };

  const handleProposedFlowChange = (nextFlow: ProposedFlowType) => {
    setProposedFlow(nextFlow);
    invalidateActiveResult();
  };

  const applyPreset = (presetId: string) => {
    const preset = FIREWALL_SIMULATION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const p = preset.payload;
    setIntendedAction(p.intended_action);
    setIntendedDirection(p.intended_direction);
    setIntendedAmount(p.intended_amount_inr !== null ? String(p.intended_amount_inr) : '');
    setIntendedRecipient(p.intended_recipient ?? '');
    setProposedFlow(p.proposed_flow_type);
    setProposedAmount(p.proposed_amount_inr !== null ? String(p.proposed_amount_inr) : '');
    setProposedRecipientName(p.proposed_recipient_name ?? '');
    setProposedUpiId(p.proposed_upi_id ?? '');
    setProposedNote(p.proposed_note ?? '');
    setContextNotes(p.context_notes ?? '');
    setFieldErrors({});
    invalidateActiveResult();
  };

  const validateFirewallForm = (): boolean => {
    const errors: Record<string, string> = {};
    const order: { key: string; elementId: string }[] = [];
    const addError = (key: string, elementId: string, msg: string) => {
      errors[key] = msg;
      order.push({ key, elementId });
    };

    if (!intendedAction || intendedAction === 'unknown') {
      addError('intendedAction', 'fw-intended-action', 'Select what you intended to do.');
    }
    if (!intendedDirection || intendedDirection === 'unknown') {
      addError('intendedDirection', 'fw-intended-direction', 'Select whether you expected money received or sent.');
    }
    if (intendedDirection !== 'none') {
      if (!intendedAmount.trim()) {
        addError('intendedAmount', 'fw-intended-amount', 'Expected amount is required.');
      } else if (parsePositiveAmount(intendedAmount) === null) {
        addError(
          'intendedAmount',
          'fw-intended-amount',
          'Enter a valid positive amount greater than ₹0.',
        );
      }
    } else if (intendedAmount.trim() && parsePositiveAmount(intendedAmount) === null) {
      addError(
        'intendedAmount',
        'fw-intended-amount',
        'Enter a valid positive amount greater than ₹0.',
      );
    }
    if (!intendedRecipient.trim()) {
      addError('intendedRecipient', 'fw-intended-recipient', 'Expected counterparty name is required.');
    }

    if (!proposedFlow || proposedFlow === 'unknown') {
      addError('proposedFlow', 'fw-proposed-flow', 'Select the payment request type.');
    }
    if (!proposedAmount.trim()) {
      addError('proposedAmount', 'fw-proposed-amount', 'Amount shown on screen is required.');
    } else if (parsePositiveAmount(proposedAmount) === null) {
      addError(
        'proposedAmount',
        'fw-proposed-amount',
        'Enter a valid positive amount greater than ₹0.',
      );
    }
    if (!proposedRecipientName.trim()) {
      addError('proposedRecipientName', 'fw-proposed-recipient', 'Recipient name shown is required.');
    }
    if (!proposedUpiId.trim()) {
      addError('proposedUpiId', 'fw-proposed-upi', 'Recipient UPI ID is required.');
    }

    setFieldErrors(errors);
    if (order.length > 0) {
      focusAndScrollToField(order[0].elementId);
      return false;
    }
    return true;
  };

  const handleRunCheck = async () => {
    setErrorMsg(null);
    if (!validateFirewallForm()) {
      return;
    }
    setRunning(true);
    try {
      const parsedIntended = parsePositiveAmount(intendedAmount);
      const parsedProposed = parsePositiveAmount(proposedAmount);
      const result = await trustApi.runReconciliation({
        analysis_id: linkedAnalysis?.id ?? null,
        intended_action: intendedAction,
        intended_direction: intendedDirection,
        intended_amount_inr:
          parsedIntended !== null && !Number.isNaN(parsedIntended) ? parsedIntended : null,
        intended_recipient: intendedRecipient.trim() || null,
        proposed_flow_type: proposedFlow,
        proposed_amount_inr:
          parsedProposed !== null && !Number.isNaN(parsedProposed) ? parsedProposed : null,
        proposed_recipient_name: proposedRecipientName.trim() || null,
        proposed_upi_id: proposedUpiId.trim() || null,
        proposed_note: proposedNote.trim() || null,
        context_notes: contextNotes.trim() || null,
      });
      setActiveRec(result);
      onActiveReconciliationChange?.(result);
      trustBot?.notifyReconciliationCompleted(result);
      await onReconciliationChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Unable to execute Intent Firewall reconciliation.',
      );
    } finally {
      setRunning(false);
    }
  };

  const handleSandboxDecision = async (decision: SandboxDecision) => {
    if (!activeRec?.id) return;
    setDecisionBusy(true);
    try {
      const updated = await trustApi.updateSandboxDecision(activeRec.id, decision);
      setActiveRec(updated);
      onActiveReconciliationChange?.(updated);
      trustBot?.notifySandboxDecision(updated);
      await onReconciliationChanged();
    } finally {
      setDecisionBusy(false);
    }
  };

  const isDebitFlow = ['pay_intent', 'collect_request', 'qr_scan', 'mandate'].includes(
    activeRec?.proposed_flow_type ?? proposedFlow,
  );

  const mismatchCats = new Set((activeRec?.mismatches ?? []).map((m) => m.category));
  const canonicalVerdict = activeRec ? deriveDisplayVerdict(activeRec) : null;
  const shieldToneClass =
    canonicalVerdict === null
      ? 'border-[#00BAF2]/45 bg-[#002970]/70 text-[#00BAF2]'
      : canonicalVerdict === 'HOLD'
        ? 'border-red-500/55 bg-red-500/20 text-red-300'
        : canonicalVerdict === 'SAFE'
          ? 'border-[#00BAF2]/50 bg-[#00BAF2]/18 text-[#00BAF2]'
          : 'border-amber-400/55 bg-amber-500/18 text-amber-200';

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.32 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-36 pt-6 sm:px-6 sm:pb-40 lg:px-8"
    >
      {/* Header + Simulation Banner */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Payment Intent Firewall
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Does this payment match what you expected?
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Compare what you wanted to do with what the payment request would actually do.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {productTour && (
            <button
              type="button"
              onClick={() => productTour.replayTour('intent-firewall')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
            >
              <Compass className="h-3.5 w-3.5 text-[#00BAF2]" />
              <span>Page Tour</span>
            </button>
          )}
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Simulation — No real money will move.
          </div>
        </div>
      </div>

      {/* Animated Security Barrier Attribute-Alignment Strip */}
      <div data-tour="firewall-comparison" className="trust-glass-card rounded-2xl p-5">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-11">
          <motion.div
            initial={effectivelyPaused ? false : { opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4 }}
            className="rounded-xl border border-[#00BAF2]/30 bg-[#060D1C]/80 p-3.5 text-xs lg:col-span-4"
          >
            <p className="font-semibold uppercase tracking-wider text-[#00BAF2]">WHAT YOU EXPECTED</p>
            <div className="mt-2.5 space-y-1.5">
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('direction_mismatch')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Money Direction</span>
                <span className="font-semibold">
                  {formatDirectionLabel(intendedDirection)}
                </span>
              </div>
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('amount_inconsistency')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Amount</span>
                <span className="font-semibold tabular-nums">
                  {formatInrAmount(intendedAmount) ?? 'Not stated'}
                </span>
              </div>
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('recipient_inconsistency')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Expected From / To</span>
                <span className="font-semibold">{intendedRecipient || 'Not stated'}</span>
              </div>
            </div>
          </motion.div>

          {/* Animated Digital Shield Barrier */}
          <div className="flex flex-col items-center justify-center gap-2 lg:col-span-3">
            <div className="flex w-full items-center justify-center gap-2">
              <motion.div
                initial={effectivelyPaused ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.45 }}
                className={`h-0.5 flex-1 origin-left ${
                  activeRec?.mismatch_detected ? 'bg-red-500/70' : 'bg-[#00BAF2]/55'
                }`}
              />
              <motion.div
                key={activeRec?.id ?? 'initial-shield'}
                initial={effectivelyPaused ? false : { scale: 0.84 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.3 }}
                className={`flex h-16 w-16 items-center justify-center rounded-2xl border shadow-lg ${shieldToneClass}`}
              >
                {activeRec?.mismatch_detected ? (
                  <ShieldAlert className="h-8 w-8" />
                ) : (
                  <ShieldCheck className="h-8 w-8" />
                )}
              </motion.div>
              <motion.div
                initial={effectivelyPaused ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.45 }}
                className={`h-0.5 flex-1 origin-right ${
                  activeRec?.mismatch_detected ? 'bg-red-500/70' : 'bg-[#00BAF2]/55'
                }`}
              />
            </div>
            <span className="text-center text-[11px] font-semibold uppercase tracking-wider text-[#F7FAFC]">
              {canonicalVerdict ?? 'Ready to Reconcile'}
            </span>
          </div>

          <motion.div
            initial={effectivelyPaused ? false : { opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4 }}
            className={`rounded-xl border p-3.5 text-xs lg:col-span-4 ${
              activeRec?.mismatch_detected
                ? 'border-red-500/40 bg-red-950/20'
                : 'border-white/15 bg-[#060D1C]/80'
            }`}
          >
            <p className="font-semibold uppercase tracking-wider text-[#CBD5E1]">
              WHAT WOULD HAPPEN
            </p>
            <div className="mt-2.5 space-y-1.5">
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('direction_mismatch')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Effect on account</span>
                <span className="font-semibold">
                  {isDebitFlow ? 'Money sent' : 'Checks details'}
                </span>
              </div>
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('amount_inconsistency')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Amount</span>
                <span className="font-semibold tabular-nums">
                  {formatInrAmount(proposedAmount) ?? 'Not stated'}
                </span>
              </div>
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('recipient_inconsistency')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Recipient shown</span>
                <span className="truncate font-semibold">
                  {proposedRecipientName || 'Not stated'} ({proposedUpiId || 'No UPI ID'})
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Simulation Presets */}
      <div className="trust-glass-card rounded-2xl p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9FB0C7]">
          Interactive Simulation Scenarios (loads into Sandbox for deterministic inspection)
        </p>
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {FIREWALL_SIMULATION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left transition hover:border-[#00BAF2]/45 hover:bg-[#002970]/35"
            >
              <p className="text-xs font-semibold text-[#F7FAFC]">{preset.label}</p>
              <p className="mt-1 line-clamp-2 text-[11px] text-[#9FB0C7]">{preset.description}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Intent vs Proposed Transaction Form */}
        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <div data-tour="firewall-expected">
            <h3 className="text-base font-semibold text-[#F7FAFC]">
              1. What did you want to do?
            </h3>
            {linkedAnalysis && (
              <p className="mt-1 text-xs text-[#00BAF2]">
                Pre-filled from your check: {linkedAnalysis.extracted_intent.claimed_purpose}
              </p>
            )}

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-intended-action" className="block font-medium">
                  What did you want to do? <span className="text-red-400">*</span>
                </label>
                <select
                  id="fw-intended-action"
                  value={intendedAction}
                  onChange={(e) => {
                    handleActionChange(e.target.value as IntendedAction);
                    clearFieldError('intendedAction');
                    clearFieldError('intendedDirection');
                  }}
                  aria-invalid={Boolean(fieldErrors.intendedAction)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.intendedAction
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                >
                  <option value="receive_payment">Receive Payment</option>
                  <option value="receive_refund">Receive Refund</option>
                  <option value="receive_prize">Prize / Cashback</option>
                  <option value="pay_merchant">Pay Merchant / Bill</option>
                  <option value="peer_transfer">Send to Contact</option>
                  <option value="kyc_update">KYC / Verification</option>
                  <option value="unknown">Unsure / Unknown</option>
                </select>
                {fieldErrors.intendedAction && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.intendedAction}
                  </p>
                )}
              </div>

              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-intended-direction" className="block font-medium">
                  Receive or send money? <span className="text-red-400">*</span>
                </label>
                <select
                  id="fw-intended-direction"
                  value={intendedDirection}
                  onChange={(e) => {
                    setIntendedDirection(e.target.value as IntendedDirection);
                    clearFieldError('intendedDirection');
                    invalidateActiveResult();
                  }}
                  aria-invalid={Boolean(fieldErrors.intendedDirection)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.intendedDirection
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                >
                  <option value="incoming">Money received (Incoming)</option>
                  <option value="outgoing">Money sent (Outgoing)</option>
                  <option value="none">No Money Moves</option>
                  <option value="unknown">Unsure / Unknown</option>
                </select>
                {fieldErrors.intendedDirection && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.intendedDirection}
                  </p>
                )}
              </div>

              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-intended-amount" className="block font-medium">
                  Expected Amount (INR){' '}
                  {intendedDirection !== 'none' ? (
                    <span className="text-red-400">*</span>
                  ) : (
                    <span className="text-[#94A3B8]">(Optional)</span>
                  )}
                </label>
                <input
                  id="fw-intended-amount"
                  type="text"
                  inputMode="decimal"
                  value={intendedAmount}
                  onChange={(e) => {
                    setIntendedAmount(e.target.value);
                    clearFieldError('intendedAmount');
                    invalidateActiveResult();
                  }}
                  placeholder="e.g. 2500"
                  aria-invalid={Boolean(fieldErrors.intendedAmount)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.intendedAmount
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                />
                {fieldErrors.intendedAmount && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.intendedAmount}
                  </p>
                )}
              </div>

              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-intended-recipient" className="block font-medium">
                  Who were you expecting? <span className="text-red-400">*</span>
                </label>
                <input
                  id="fw-intended-recipient"
                  type="text"
                  value={intendedRecipient}
                  onChange={(e) => {
                    setIntendedRecipient(e.target.value);
                    clearFieldError('intendedRecipient');
                    invalidateActiveResult();
                  }}
                  placeholder="e.g. Marketplace Buyer"
                  aria-invalid={Boolean(fieldErrors.intendedRecipient)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.intendedRecipient
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                />
                {fieldErrors.intendedRecipient && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.intendedRecipient}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div data-tour="firewall-proposed">
            <h3 className="mt-6 text-base font-semibold text-[#F7FAFC]">
              2. What does the payment screen show?
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-proposed-flow" className="block font-medium">
                  Type of payment request <span className="text-red-400">*</span>
                </label>
                <select
                  id="fw-proposed-flow"
                  value={proposedFlow}
                  onChange={(e) => {
                    handleProposedFlowChange(e.target.value as ProposedFlowType);
                    clearFieldError('proposedFlow');
                  }}
                  aria-invalid={Boolean(fieldErrors.proposedFlow)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.proposedFlow
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                >
                  <option value="unknown">Unknown / Not Selected</option>
                  <option value="qr_scan">QR Payment (Out)</option>
                  <option value="pay_intent">Payment Link (Out)</option>
                  <option value="collect_request">Outgoing Request (Legacy)</option>
                  <option value="mandate">AutoPay Mandate</option>
                </select>
                {fieldErrors.proposedFlow && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.proposedFlow}
                  </p>
                )}
              </div>

              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-proposed-amount" className="block font-medium">
                  Amount Shown (INR) <span className="text-red-400">*</span>
                </label>
                <input
                  id="fw-proposed-amount"
                  type="text"
                  inputMode="decimal"
                  value={proposedAmount}
                  onChange={(e) => {
                    setProposedAmount(e.target.value);
                    clearFieldError('proposedAmount');
                    invalidateActiveResult();
                  }}
                  placeholder="e.g. 2500"
                  aria-invalid={Boolean(fieldErrors.proposedAmount)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.proposedAmount
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                />
                {fieldErrors.proposedAmount && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.proposedAmount}
                  </p>
                )}
              </div>

              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-proposed-recipient" className="block font-medium">
                  Recipient name <span className="text-red-400">*</span>
                </label>
                <input
                  id="fw-proposed-recipient"
                  type="text"
                  value={proposedRecipientName}
                  onChange={(e) => {
                    setProposedRecipientName(e.target.value);
                    clearFieldError('proposedRecipientName');
                    invalidateActiveResult();
                  }}
                  placeholder="e.g. Rahul Verma"
                  aria-invalid={Boolean(fieldErrors.proposedRecipientName)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.proposedRecipientName
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                />
                {fieldErrors.proposedRecipientName && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.proposedRecipientName}
                  </p>
                )}
              </div>

              <div className="text-xs text-[#CBD5E1]">
                <label htmlFor="fw-proposed-upi" className="block font-medium">
                  Recipient UPI ID <span className="text-red-400">*</span>
                </label>
                <input
                  id="fw-proposed-upi"
                  type="text"
                  value={proposedUpiId}
                  onChange={(e) => {
                    setProposedUpiId(e.target.value);
                    clearFieldError('proposedUpiId');
                    invalidateActiveResult();
                  }}
                  placeholder="e.g. name@okaxis"
                  aria-invalid={Boolean(fieldErrors.proposedUpiId)}
                  className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                    fieldErrors.proposedUpiId
                      ? 'border-red-500/75 focus:border-red-400'
                      : 'border-white/12 focus:border-[#00BAF2]'
                  }`}
                />
                {fieldErrors.proposedUpiId && (
                  <p className="mt-1 text-[11px] text-red-400" role="alert">
                    {fieldErrors.proposedUpiId}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02]">
              <button
                type="button"
                onClick={() => setNotesOpen((v) => !v)}
                aria-expanded={notesOpen}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
              >
                <span>Notes &amp; call details <span className="text-[#94A3B8]">(Optional)</span></span>
                {notesOpen ? (
                  <ChevronUp className="h-4 w-4 text-[#00BAF2]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#00BAF2]" />
                )}
              </button>
              {notesOpen && (
                <div className="grid grid-cols-1 gap-3 border-t border-white/10 p-3">
                  <label className="text-xs text-[#CBD5E1]">
                    UPI Purpose Note Shown
                    <input
                      type="text"
                      value={proposedNote}
                      onChange={(e) => {
                        setProposedNote(e.target.value);
                        invalidateActiveResult();
                      }}
                      className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                    />
                  </label>
                  <label className="text-xs text-[#CBD5E1]">
                    Call / Chat Context Notes
                    <input
                      type="text"
                      value={contextNotes}
                      onChange={(e) => {
                        setContextNotes(e.target.value);
                        invalidateActiveResult();
                      }}
                      className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {errorMsg && (
            <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/15 p-2.5 text-xs text-red-200">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={running}
            onClick={handleRunCheck}
            className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-3 text-sm font-semibold text-[#F7FAFC] shadow-[0_10px_28px_rgba(0,186,242,0.28)] transition hover:brightness-110 disabled:opacity-60"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Comparing payment details...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                <span>Compare Payment Details</span>
              </>
            )}
          </button>
        </div>

        {/* Right: Paytm-Inspired Interactive Payment Sandbox */}
        <div
          data-tour="firewall-sandbox"
          className="trust-glass-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-6"
        >
          <div>
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                  Interactive UPI Decision Sandbox
                </p>
                <h3 className="text-base font-semibold text-[#F7FAFC]">
                  Simulated Payment Review Sheet
                </h3>
              </div>
              <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-amber-200">
                Simulated Only
              </span>
            </div>

            <div className="mt-4 rounded-2xl border border-white/12 bg-[#060D1C]/90 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#002970] px-2.5 py-0.5 text-[11px] font-semibold text-[#00BAF2]">
                    {isDebitFlow ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownLeft className="h-3 w-3" />
                    )}
                    {formatProposedFlowLabel(activeRec?.proposed_flow_type ?? proposedFlow)}
                  </span>
                  <p className="mt-2 text-base font-semibold text-[#F7FAFC]">
                    {activeRec?.proposed_recipient_name ?? (proposedRecipientName || 'Unnamed Recipient')}
                  </p>
                  <p className="font-mono text-xs text-[#9FB0C7]">
                    {activeRec?.proposed_upi_id ?? (proposedUpiId || 'no-upi-id@provided')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase text-[#9FB0C7]">Amount</p>
                  <p className="text-2xl font-bold tabular-nums text-[#F7FAFC]">
                    {formatInrAmount(activeRec?.proposed_amount_inr ?? proposedAmount) ?? '₹0'}
                  </p>
                  <p className="text-[11px] text-amber-300">
                    {isDebitFlow ? 'Money sent (Debits your account)' : 'Flow check'}
                  </p>
                </div>
              </div>
              <div className="mt-3 border-t border-white/10 pt-2.5 text-xs text-[#9FB0C7]">
                Note: <span className="text-[#CBD5E1]">{activeRec?.proposed_note ?? proposedNote}</span>
              </div>
            </div>

            {!activeRec ? (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-5 text-center text-xs text-[#9FB0C7]">
                Click <strong>Compare Payment Details</strong> to check for mismatches and practice
                safe decisions inside the simulation.
              </div>
            ) : (
              <div data-tour="firewall-warnings" className="mt-4 space-y-3">
                {/* Plain-Language Comparison Headline */}
                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-white/10 bg-[#060D1C]/75 p-3 text-xs">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                      You expected
                    </p>
                    <p className="mt-0.5 font-semibold text-[#F7FAFC]">
                      {formatDirectionLabel(activeRec.intended_direction)}
                      {formatInrAmount(activeRec.intended_amount_inr)
                        ? ` — ${formatInrAmount(activeRec.intended_amount_inr)}`
                        : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#CBD5E1]">
                      This request would
                    </p>
                    <p className="mt-0.5 font-semibold text-[#F7FAFC]">
                      {isDebitFlow ? 'Money sent' : 'Check details'}
                      {formatInrAmount(activeRec.proposed_amount_inr)
                        ? ` — ${formatInrAmount(activeRec.proposed_amount_inr)}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    canonicalVerdict === 'HOLD'
                      ? 'border-red-500/45 bg-red-500/14 text-red-100'
                      : canonicalVerdict === 'SAFE'
                        ? 'border-[#00BAF2]/40 bg-[#00BAF2]/12 text-[#F7FAFC]'
                        : 'border-amber-400/40 bg-amber-500/14 text-amber-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold uppercase tracking-wide">
                      {canonicalVerdict === 'HOLD' ? (
                        <ShieldAlert className="h-4 w-4 text-red-400" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-[#00BAF2]" />
                      )}
                      {activeRec.intended_direction === 'incoming' &&
                      isDebitFlow &&
                      activeRec.proposed_amount_inr !== null
                        ? `${canonicalVerdict}: You could lose ₹${activeRec.proposed_amount_inr.toLocaleString('en-IN')} instead of receiving it.`
                        : canonicalVerdict === 'HOLD'
                          ? 'HOLD — This request does not match what you expected'
                          : canonicalVerdict === 'SAFE'
                            ? 'SAFE — No rule conflict detected'
                            : 'CAUTION — Verification recommended'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed opacity-90">
                    Simulation only — no real money moves. No mismatch does not guarantee safety.
                  </p>
                  <details className="mt-1.5 text-[11px] opacity-85">
                    <summary className="cursor-pointer font-medium underline underline-offset-2">
                      Full safety disclaimer
                    </summary>
                    <p className="mt-1 leading-relaxed">{activeRec.safety_disclaimer}</p>
                  </details>
                </div>

                {activeRec.mismatches.length > 0 && (
                  <div className="space-y-2">
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F7FAFC]">
                          Main reason: {activeRec.mismatches[0].title}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            activeRec.mismatches[0].severity === 'high'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {activeRec.mismatches[0].severity}
                        </span>
                      </div>
                      <p className="mt-1 leading-relaxed text-[#9FB0C7]">
                        {activeRec.mismatches[0].explanation}
                      </p>
                    </div>

                    {activeRec.mismatches.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowAllReasons((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
                        >
                          <span>
                            {showAllReasons
                              ? 'Hide extra reasons'
                              : `See all ${activeRec.mismatches.length} reasons`}
                          </span>
                          {showAllReasons ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>

                        {showAllReasons && (
                          <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                            {activeRec.mismatches.slice(1).map((item, idx) => (
                              <motion.li
                                key={item.rule_code}
                                initial={effectivelyPaused ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: idx * 0.05 }}
                                className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#F7FAFC]">{item.title}</span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                      item.severity === 'high'
                                        ? 'bg-red-500/20 text-red-300'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {item.severity}
                                  </span>
                                </div>
                                <p className="mt-1 leading-relaxed text-[#9FB0C7]">
                                  {item.explanation}
                                </p>
                              </motion.li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {activeRec?.id && (
            <div data-tour="firewall-decisions" className="mt-5 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#CBD5E1]">Simulated User Decision</span>
                <span className="rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-0.5 text-[11px] capitalize text-[#00BAF2]">
                  {(activeRec.sandbox_user_decision ?? 'pending').replace(/_/g, ' ')}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={decisionBusy}
                  onClick={() => handleSandboxDecision('paused_to_verify')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#00BAF2]/45 bg-[#002970]/65 px-3 py-2.5 text-xs font-semibold text-[#F7FAFC] hover:bg-[#002970]"
                >
                  <PauseCircle className="h-3.5 w-3.5 text-[#00BAF2]" />
                  Pause & Verify
                </button>
                <button
                  type="button"
                  disabled={decisionBusy}
                  onClick={() => handleSandboxDecision('cancelled_payment')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-400/40 bg-red-500/15 px-3 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/25"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel Payment
                </button>
                <button
                  type="button"
                  disabled={decisionBusy}
                  onClick={() => handleSandboxDecision('proceeded_in_simulation')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2.5 text-xs font-medium text-[#CBD5E1] hover:border-white/30"
                >
                  Proceed (Simulated)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
