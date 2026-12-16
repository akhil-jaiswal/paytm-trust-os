import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  PauseCircle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { FIREWALL_SIMULATION_PRESETS } from '../../data/demoScenarios';
import { ApiError, trustApi } from '../../lib/api';
import type {
  AnalysisRecord,
  IntendedAction,
  IntendedDirection,
  ProposedFlowType,
  ReconciliationRecord,
  SandboxDecision,
} from '../../types/trust';

interface IntentFirewallWorkspaceProps {
  linkedAnalysis: AnalysisRecord | null;
  reconciliations: ReconciliationRecord[];
  onReconciliationChanged: () => Promise<void>;
}

export function IntentFirewallWorkspace({
  linkedAnalysis,
  reconciliations,
  onReconciliationChanged,
}: IntentFirewallWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();
  const linkedIntent = linkedAnalysis?.extracted_intent ?? null;
  const [intendedAction, setIntendedAction] = useState<IntendedAction>(
    linkedIntent?.intended_action ?? 'receive_refund',
  );
  const [intendedDirection, setIntendedDirection] = useState<IntendedDirection>(
    linkedIntent?.intended_direction ?? 'incoming',
  );
  const [intendedAmount, setIntendedAmount] = useState(
    linkedIntent?.stated_amount_inr !== null && linkedIntent?.stated_amount_inr !== undefined
      ? String(linkedIntent.stated_amount_inr)
      : '2500',
  );
  const [intendedRecipient, setIntendedRecipient] = useState(
    linkedIntent?.stated_counterparty ?? 'Classifieds Buyer Refund',
  );
  const [proposedFlow, setProposedFlow] = useState<ProposedFlowType>('collect_request');
  const [proposedAmount, setProposedAmount] = useState(
    linkedIntent?.stated_amount_inr !== null && linkedIntent?.stated_amount_inr !== undefined
      ? String(linkedIntent.stated_amount_inr)
      : '2500',
  );
  const [proposedRecipientName, setProposedRecipientName] = useState('Vikram S.');
  const [proposedUpiId, setProposedUpiId] = useState(
    linkedIntent?.stated_upi_id ?? 'vikram.pay91@okaxis',
  );
  const [proposedNote, setProposedNote] = useState('Approve to receive refund');
  const [contextNotes, setContextNotes] = useState(
    linkedAnalysis?.input_excerpt ?? 'Urgent 3 minute expiry claimed on phone call.',
  );

  const [running, setRunning] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeRec, setActiveRec] = useState<ReconciliationRecord | null>(
    reconciliations[0] ?? null,
  );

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
    setErrorMsg(null);
  };

  const handleRunCheck = async () => {
    setErrorMsg(null);
    setRunning(true);
    try {
      const parsedIntended = intendedAmount.trim() ? Number(intendedAmount) : null;
      const parsedProposed = proposedAmount.trim() ? Number(proposedAmount) : null;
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
  const shieldToneClass =
    activeRec === null
      ? 'border-[#00BAF2]/45 bg-[#002970]/70 text-[#00BAF2]'
      : activeRec.mismatch_detected
        ? 'border-red-500/55 bg-red-500/20 text-red-300'
        : activeRec.overall_verdict === 'no_rule_conflict_detected'
          ? 'border-[#00BAF2]/50 bg-[#00BAF2]/18 text-[#00BAF2]'
          : 'border-amber-400/55 bg-amber-500/18 text-amber-200';

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.32 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      {/* Header + Simulation Banner */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Payment Intent Firewall & UPI Sandbox
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Reconcile Intent Before Approving Payment
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Deterministic rules compare customer intent against proposed UPI execution using exact
            decimal arithmetic.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          Simulation — No real money will move.
        </div>
      </div>

      {/* Animated Security Barrier Attribute-Alignment Strip */}
      <div className="trust-glass-card rounded-2xl p-5">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-11">
          <motion.div
            initial={effectivelyPaused ? false : { opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4 }}
            className="rounded-xl border border-[#00BAF2]/30 bg-[#060D1C]/80 p-3.5 text-xs lg:col-span-4"
          >
            <p className="font-semibold uppercase tracking-wider text-[#00BAF2]">Customer Intent</p>
            <div className="mt-2.5 space-y-1.5">
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('direction_mismatch')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Direction</span>
                <span className="font-semibold capitalize">
                  {intendedDirection} ({intendedAction.replace(/_/g, ' ')})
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
                <span className="font-semibold tabular-nums">INR {intendedAmount || 'Unstated'}</span>
              </div>
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('recipient_inconsistency')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Counterparty</span>
                <span className="font-semibold">{intendedRecipient || 'Unstated'}</span>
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
              {activeRec
                ? (activeRec.assessment_state ?? activeRec.overall_verdict).replace(/_/g, ' ')
                : 'Ready to Reconcile'}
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
              Simulated Transaction
            </p>
            <div className="mt-2.5 space-y-1.5">
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('direction_mismatch')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Flow</span>
                <span className="font-semibold capitalize">
                  {proposedFlow.replace(/_/g, ' ')} ({isDebitFlow ? 'debit' : 'check'})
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
                <span className="font-semibold tabular-nums">INR {proposedAmount || 'Unstated'}</span>
              </div>
              <div
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                  mismatchCats.has('recipient_inconsistency')
                    ? 'border-red-500/45 bg-red-500/12 text-red-200'
                    : 'border-white/8 bg-white/[0.02] text-[#CBD5E1]'
                }`}
              >
                <span className="text-[#9FB0C7]">Payee</span>
                <span className="truncate font-semibold">
                  {proposedRecipientName || 'Unstated'} ({proposedUpiId || 'N/A'})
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
          <h3 className="text-base font-semibold text-[#F7FAFC]">
            1. Your Intended Financial Outcome
          </h3>
          {linkedAnalysis && (
            <p className="mt-1 text-xs text-[#00BAF2]">
              Pre-filled from AI analysis: {linkedAnalysis.extracted_intent.claimed_purpose}
            </p>
          )}

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-[#CBD5E1]">
              Intended Action
              <select
                value={intendedAction}
                onChange={(e) => setIntendedAction(e.target.value as IntendedAction)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              >
                <option value="receive_refund">Receive Refund</option>
                <option value="receive_prize">Receive Prize / Cashback</option>
                <option value="pay_merchant">Pay Merchant / Bill</option>
                <option value="peer_transfer">Peer Transfer</option>
                <option value="kyc_update">KYC / Account Verification</option>
                <option value="unknown">Unclear / Unknown</option>
              </select>
            </label>
            <label className="text-xs text-[#CBD5E1]">
              Expected Money Direction
              <select
                value={intendedDirection}
                onChange={(e) => setIntendedDirection(e.target.value as IntendedDirection)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              >
                <option value="incoming">Incoming (Receive Money)</option>
                <option value="outgoing">Outgoing (Send Money)</option>
                <option value="none">No Money Should Move</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
            <label className="text-xs text-[#CBD5E1]">
              Expected Amount (INR)
              <input
                type="number"
                value={intendedAmount}
                onChange={(e) => setIntendedAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
            <label className="text-xs text-[#CBD5E1]">
              Expected Counterparty
              <input
                type="text"
                value={intendedRecipient}
                onChange={(e) => setIntendedRecipient(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
          </div>

          <h3 className="mt-6 text-base font-semibold text-[#F7FAFC]">
            2. Proposed UPI Payment Prompt
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-[#CBD5E1]">
              Proposed UPI Flow Type
              <select
                value={proposedFlow}
                onChange={(e) => setProposedFlow(e.target.value as ProposedFlowType)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              >
                <option value="collect_request">Collect Request (Debit)</option>
                <option value="pay_intent">Direct Pay Intent (Debit)</option>
                <option value="qr_scan">QR Scan (Debit)</option>
                <option value="mandate">AutoPay Mandate (Debit)</option>
              </select>
            </label>
            <label className="text-xs text-[#CBD5E1]">
              Proposed Amount (INR)
              <input
                type="number"
                value={proposedAmount}
                onChange={(e) => setProposedAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
            <label className="text-xs text-[#CBD5E1]">
              Payee Name Shown
              <input
                type="text"
                value={proposedRecipientName}
                onChange={(e) => setProposedRecipientName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
            <label className="text-xs text-[#CBD5E1]">
              Payee UPI ID
              <input
                type="text"
                value={proposedUpiId}
                onChange={(e) => setProposedUpiId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
            <label className="text-xs text-[#CBD5E1] sm:col-span-2">
              UPI Purpose Note
              <input
                type="text"
                value={proposedNote}
                onChange={(e) => setProposedNote(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
            <label className="text-xs text-[#CBD5E1] sm:col-span-2">
              Call / Chat Context Notes
              <input
                type="text"
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              />
            </label>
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
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-3 text-sm font-semibold text-[#F7FAFC] shadow-[0_10px_28px_rgba(0,186,242,0.28)] transition hover:brightness-110 disabled:opacity-60"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Running Deterministic Reconciliation...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                <span>Run Intent Firewall Check</span>
              </>
            )}
          </button>
        </div>

        {/* Right: Paytm-Inspired Interactive Payment Sandbox */}
        <div className="trust-glass-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-6">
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
                    {(activeRec?.proposed_flow_type ?? proposedFlow).replace(/_/g, ' ').toUpperCase()}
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
                    ₹
                    {(
                      activeRec?.proposed_amount_inr ??
                      (proposedAmount ? Number(proposedAmount) : 0)
                    ).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-amber-300">
                    {isDebitFlow ? 'Debits your account' : 'Flow check'}
                  </p>
                </div>
              </div>
              <div className="mt-3 border-t border-white/10 pt-2.5 text-xs text-[#9FB0C7]">
                Note: <span className="text-[#CBD5E1]">{activeRec?.proposed_note ?? proposedNote}</span>
              </div>
            </div>

            {!activeRec ? (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-5 text-center text-xs text-[#9FB0C7]">
                Click <strong>Run Intent Firewall Check</strong> to evaluate deterministic safety rules
                and unlock interactive sandbox decisions.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    activeRec.mismatch_detected
                      ? 'border-red-500/45 bg-red-500/14 text-red-100'
                      : activeRec.overall_verdict === 'no_rule_conflict_detected'
                        ? 'border-[#00BAF2]/40 bg-[#00BAF2]/12 text-[#F7FAFC]'
                        : 'border-amber-400/40 bg-amber-500/14 text-amber-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold uppercase tracking-wide">
                      {activeRec.mismatch_detected ? (
                        <ShieldAlert className="h-4 w-4 text-red-400" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-[#00BAF2]" />
                      )}
                      {activeRec.overall_verdict.replace(/_/g, ' ')}
                    </span>
                    <span className="rounded-full bg-black/30 px-2 py-0.5 text-[10px]">
                      {activeRec.mismatches.length} rules triggered
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed opacity-90">
                    {activeRec.safety_disclaimer}
                  </p>
                </div>

                {activeRec.mismatches.length > 0 && (
                  <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {activeRec.mismatches.map((item, idx) => (
                      <motion.li
                        key={item.rule_code}
                        initial={effectivelyPaused ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.06 }}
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
                        <p className="mt-1 leading-relaxed text-[#9FB0C7]">{item.explanation}</p>
                      </motion.li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {activeRec?.id && (
            <div className="mt-5 border-t border-white/10 pt-4">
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
