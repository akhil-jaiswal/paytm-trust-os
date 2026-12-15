import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSearch,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { ANALYSIS_SAMPLE_SCENARIOS } from '../../data/demoScenarios';
import { ApiError, trustApi } from '../../lib/api';
import type {
  AnalysisRecord,
  ChannelType,
  LanguageCode,
  ProposedFlowType,
  SessionStatus,
} from '../../types/trust';

interface AnalysesWorkspaceProps {
  analyses: AnalysisRecord[];
  session: SessionStatus | null;
  onAnalysisCreated: (record: AnalysisRecord) => Promise<void>;
  onAnalysisDeleted: (id: string) => Promise<void>;
  onSendToFirewall: (record: AnalysisRecord) => void;
  onInspectEvidence: (record: AnalysisRecord) => void;
}

const RISK_BADGE: Record<string, string> = {
  high: 'border-red-500/40 bg-red-500/15 text-red-300',
  medium: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
  uncertain: 'border-amber-300/35 bg-amber-400/10 text-amber-200',
  low: 'border-[#00BAF2]/35 bg-[#00BAF2]/12 text-[#00BAF2]',
};

export function AnalysesWorkspace({
  analyses,
  session,
  onAnalysisCreated,
  onAnalysisDeleted,
  onSendToFirewall,
  onInspectEvidence,
}: AnalysesWorkspaceProps) {
  const [text, setText] = useState('');
  const [channel, setChannel] = useState<ChannelType>('text');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [consentAi, setConsentAi] = useState(true);
  const [consentPersist, setConsentPersist] = useState(true);

  const [includeTx, setIncludeTx] = useState(false);
  const [proposedFlow, setProposedFlow] = useState<ProposedFlowType>('collect_request');
  const [proposedAmount, setProposedAmount] = useState('');
  const [proposedRecipient, setProposedRecipient] = useState('');
  const [proposedUpi, setProposedUpi] = useState('');
  const [proposedNote, setProposedNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    retryable: boolean;
  } | null>(null);
  const [activeResult, setActiveResult] = useState<AnalysisRecord | null>(
    analyses[0] ?? null,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const runAnalysis = async () => {
    setErrorState(null);
    if (!consentAi) {
      setErrorState({
        code: 'CONSENT_REQUIRED',
        message: 'Please confirm AI analysis consent before submitting.',
        retryable: false,
      });
      return;
    }
    if (text.trim().length < 10) {
      setErrorState({
        code: 'INPUT_TOO_SHORT',
        message: 'Please provide at least 10 characters of message or payment context.',
        retryable: false,
      });
      return;
    }

    setSubmitting(true);
    try {
      const parsedAmount = proposedAmount.trim() ? Number(proposedAmount) : null;
      const result = await trustApi.analyzeText({
        text,
        channel,
        language,
        consent_ai: consentAi,
        consent_persist: consentPersist,
        proposed_transaction: includeTx
          ? {
              proposed_flow_type: proposedFlow,
              proposed_amount_inr:
                parsedAmount !== null && !Number.isNaN(parsedAmount) ? parsedAmount : null,
              proposed_recipient_name: proposedRecipient.trim() || null,
              proposed_upi_id: proposedUpi.trim() || null,
              proposed_note: proposedNote.trim() || null,
            }
          : null,
      });
      setActiveResult(result);
      await onAnalysisCreated(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorState({
          code: err.code,
          message: err.message,
          retryable: err.retryable,
        });
      } else {
        setErrorState({
          code: 'UNEXPECTED_ERROR',
          message: 'Unexpected error during analysis. Please retry.',
          retryable: true,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await trustApi.deleteAnalysis(id);
      if (activeResult?.id === id) {
        setActiveResult(null);
      }
      await onAnalysisDeleted(id);
    } finally {
      setDeletingId(null);
    }
  };

  const filteredHistory = analyses.filter((item) => {
    if (riskFilter !== 'all' && item.risk_level !== riskFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        item.input_excerpt.toLowerCase().includes(q) ||
        item.extracted_intent.claimed_purpose.toLowerCase().includes(q) ||
        (item.extracted_intent.stated_counterparty ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/50 px-3 py-1 text-xs font-medium text-[#00BAF2]">
            <Sparkles className="h-3.5 w-3.5" />
            Text & Context AI Intent Scanner (MASTER 01)
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Analyze Payment Intent & Manipulation Signals
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Consent → Input Validation → Data Minimisation → Structured Gemini AI Extraction →
            Evidence Guidance.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0B152A]/80 px-3.5 py-2 text-xs text-[#9FB0C7]">
          AI Provider:{' '}
          <span className="font-semibold text-[#F7FAFC]">
            {session?.ai_configured ? `${session.ai_model} (Configured)` : 'Not Configured'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Input Form Column */}
        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#F7FAFC]">Submit Context for AI Review</h3>
            <span className="text-[11px] text-[#9FB0C7]">
              OTP, UPI PIN, card & phone digits are redacted automatically
            </span>
          </div>

          {/* Sample Test Scenarios */}
          <div className="mt-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#9FB0C7]">
              Sample Test Scenarios (populates form for real AI analysis)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ANALYSIS_SAMPLE_SCENARIOS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setText(preset.text);
                    setLanguage(preset.language);
                    setChannel(preset.channel);
                    setErrorState(null);
                  }}
                  className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Channel & Language */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[#CBD5E1]">
              Context Channel
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ChannelType)}
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/80 px-3 py-2 text-sm text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
              >
                <option value="text">SMS / Message</option>
                <option value="conversation">Chat / Call Transcript</option>
                <option value="context">Described Financial Context</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[#CBD5E1]">
              Input Language
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/80 px-3 py-2 text-sm text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
              </select>
            </label>
          </div>

          {/* Textarea */}
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <label htmlFor="analysis-context-input" className="text-xs font-medium text-[#CBD5E1]">
                Message, Conversation, or Scenario Description
              </label>
              <span className="tabular-nums text-[11px] text-[#9FB0C7]">{text.length} / 8000</span>
            </div>
            <textarea
              id="analysis-context-input"
              rows={5}
              value={text}
              maxLength={8000}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste a suspicious payment message, refund request, or describe who is asking you to pay and why..."
              className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3.5 text-sm leading-relaxed text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
            />
          </div>

          {/* Optional Proposed UPI Transaction */}
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-[#F7FAFC]">
              <span>Also reconcile a proposed UPI payment (Intent Firewall)</span>
              <input
                type="checkbox"
                checked={includeTx}
                onChange={(e) => setIncludeTx(e.target.checked)}
                className="h-4 w-4 accent-[#00BAF2]"
              />
            </label>

            {includeTx && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs text-[#CBD5E1]">
                  Proposed UPI Flow
                  <select
                    value={proposedFlow}
                    onChange={(e) => setProposedFlow(e.target.value as ProposedFlowType)}
                    className="mt-1 w-full rounded-lg border border-white/12 bg-[#060D1C] px-2.5 py-2 text-xs text-[#F7FAFC]"
                  >
                    <option value="collect_request">Collect Request (Approve to Pay)</option>
                    <option value="pay_intent">Direct Pay Intent</option>
                    <option value="qr_scan">QR Scan</option>
                    <option value="mandate">AutoPay Mandate</option>
                  </select>
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Proposed Amount (INR)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={proposedAmount}
                    onChange={(e) => setProposedAmount(e.target.value)}
                    placeholder="e.g. 2500"
                    className="mt-1 w-full rounded-lg border border-white/12 bg-[#060D1C] px-2.5 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Recipient Name Shown
                  <input
                    type="text"
                    value={proposedRecipient}
                    onChange={(e) => setProposedRecipient(e.target.value)}
                    placeholder="e.g. Rahul Support"
                    className="mt-1 w-full rounded-lg border border-white/12 bg-[#060D1C] px-2.5 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Proposed UPI ID
                  <input
                    type="text"
                    value={proposedUpi}
                    onChange={(e) => setProposedUpi(e.target.value)}
                    placeholder="e.g. name@okaxis"
                    className="mt-1 w-full rounded-lg border border-white/12 bg-[#060D1C] px-2.5 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1] sm:col-span-2">
                  Transaction Note Shown
                  <input
                    type="text"
                    value={proposedNote}
                    onChange={(e) => setProposedNote(e.target.value)}
                    placeholder="e.g. Approve to receive refund"
                    className="mt-1 w-full rounded-lg border border-white/12 bg-[#060D1C] px-2.5 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Consent Controls */}
          <div className="mt-4 space-y-2.5 text-xs text-[#CBD5E1]">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={consentAi}
                onChange={(e) => setConsentAi(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
              />
              <span>
                I consent to AI analysis of this minimized context. Never enter real UPI PINs,
                OTPs, or banking passwords.
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={consentPersist}
                onChange={(e) => setConsentPersist(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
              />
              <span>
                Save redacted summary inside this isolated anonymous demo session (deletable
                anytime).
              </span>
            </label>
          </div>

          {/* Transparent Provider Error Display */}
          {errorState && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-500/40 bg-red-500/12 p-3.5 text-xs text-red-200"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <div>
                    <p className="font-semibold text-red-100">{errorState.code}</p>
                    <p className="mt-0.5 leading-relaxed">{errorState.message}</p>
                  </div>
                </div>
                {errorState.retryable && (
                  <button
                    type="button"
                    onClick={runAnalysis}
                    disabled={submitting}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-400/40 bg-red-500/20 px-2.5 py-1 text-[11px] font-semibold text-red-100 hover:bg-red-500/30"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={runAnalysis}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-3 text-sm font-semibold text-[#F7FAFC] shadow-[0_10px_28px_rgba(0,186,242,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Minimizing PII & Extracting Intent via Gemini...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Analyze Payment Intent</span>
              </>
            )}
          </button>
        </div>

        {/* Structured AI Output Column */}
        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3.5">
            <h3 className="text-base font-semibold text-[#F7FAFC]">
              Structured Intent & Evidence Assessment
            </h3>
            {activeResult && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                  RISK_BADGE[activeResult.risk_level] ?? RISK_BADGE.uncertain
                }`}
              >
                {activeResult.risk_level} risk
              </span>
            )}
          </div>

          {!activeResult ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center text-center text-sm text-[#9FB0C7]">
              <FileSearch className="mb-3 h-9 w-9 text-[#00BAF2]/60" />
              <p className="font-medium text-[#F7FAFC]">No analysis selected yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#9FB0C7]">
                Submit text or load a sample scenario on the left to view genuine Gemini structured
                intent extraction, manipulation cues, and uncertainty notes.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Redaction & Provider Metadata */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[#CBD5E1]">
                  {activeResult.ai_provider} / {activeResult.ai_model} • {activeResult.ai_latency_ms}ms
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[#CBD5E1]">
                  Confidence: {Math.round(activeResult.extracted_intent.confidence_score * 100)}%
                </span>
                {activeResult.redaction_applied && (
                  <span className="rounded-lg border border-[#00BAF2]/35 bg-[#00BAF2]/12 px-2.5 py-1 text-[#00BAF2]">
                    Redacted: {activeResult.redacted_fields.join(', ')}
                  </span>
                )}
                {!activeResult.persisted && (
                  <span className="rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 py-1 text-amber-200">
                    Ephemeral (not saved)
                  </span>
                )}
              </div>

              {/* Summary */}
              <div className="rounded-xl border border-white/10 bg-[#060D1C]/65 p-3.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
                  AI Assessment Summary
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F7FAFC]">
                  {activeResult.extracted_intent.summary}
                </p>
              </div>

              {/* Extracted Structured Facts */}
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <span className="text-[#9FB0C7]">Intended Action</span>
                  <p className="mt-1 font-semibold capitalize text-[#F7FAFC]">
                    {activeResult.extracted_intent.intended_action.replace(/_/g, ' ')}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <span className="text-[#9FB0C7]">Expected Flow</span>
                  <p className="mt-1 font-semibold capitalize text-[#F7FAFC]">
                    {activeResult.extracted_intent.intended_direction}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <span className="text-[#9FB0C7]">Stated Amount</span>
                  <p className="mt-1 font-semibold tabular-nums text-[#F7FAFC]">
                    {activeResult.extracted_intent.stated_amount_inr !== null
                      ? `INR ${activeResult.extracted_intent.stated_amount_inr.toLocaleString('en-IN')}`
                      : 'Not stated'}
                  </p>
                </div>
              </div>

              {/* Manipulation Indicators */}
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 ${
                    activeResult.extracted_intent.urgency_pressure_detected
                      ? 'border-red-400/40 bg-red-500/15 text-red-200'
                      : 'border-white/10 bg-white/[0.03] text-[#9FB0C7]'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  Urgency Pressure:{' '}
                  {activeResult.extracted_intent.urgency_pressure_detected ? 'Detected' : 'None'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 ${
                    activeResult.extracted_intent.authority_impersonation_detected
                      ? 'border-red-400/40 bg-red-500/15 text-red-200'
                      : 'border-white/10 bg-white/[0.03] text-[#9FB0C7]'
                  }`}
                >
                  <ShieldAlert className="h-3 w-3" />
                  Authority Impersonation:{' '}
                  {activeResult.extracted_intent.authority_impersonation_detected
                    ? 'Detected'
                    : 'None'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 ${
                    activeResult.extracted_intent.secrecy_or_screen_share_detected
                      ? 'border-red-400/40 bg-red-500/15 text-red-200'
                      : 'border-white/10 bg-white/[0.03] text-[#9FB0C7]'
                  }`}
                >
                  Secrecy / Screen-Share:{' '}
                  {activeResult.extracted_intent.secrecy_or_screen_share_detected
                    ? 'Detected'
                    : 'None'}
                </span>
              </div>

              {/* Verification Guidance */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#9FB0C7]">
                  Verification Guidance
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-[#CBD5E1]">
                  {activeResult.extracted_intent.verification_guidance.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00BAF2]" />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Uncertainty Notes */}
              {activeResult.extracted_intent.uncertainty_notes.length > 0 && (
                <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-100">
                  <p className="font-semibold text-amber-300">Explicit Uncertainty & Gaps</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {activeResult.extracted_intent.uncertainty_notes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Inline Reconciliation if ran */}
              {activeResult.reconciliation && (
                <div className="rounded-xl border border-[#00BAF2]/30 bg-[#002970]/35 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#00BAF2]">
                      Intent Firewall Verdict: {activeResult.reconciliation.overall_verdict.replace(/_/g, ' ')}
                    </span>
                    <span>{activeResult.reconciliation.mismatches.length} rule hits</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onSendToFirewall(activeResult)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#00BAF2]/40 bg-[#002970]/55 px-3.5 py-2 text-xs font-semibold text-[#00BAF2] transition hover:bg-[#002970]/85"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Check in Intent Firewall & Sandbox
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onInspectEvidence(activeResult)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#F7FAFC] hover:border-white/30"
                >
                  Inspect Full Evidence
                </button>
                {activeResult.id && (
                  <a
                    href={trustApi.getAnalysisExportUrl(activeResult.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Redacted JSON
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Session Analysis History */}
      <div className="trust-glass-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-semibold text-[#F7FAFC]">
              Session Analysis History ({analyses.length})
            </h3>
            <p className="text-xs text-[#9FB0C7]">
              Scoped strictly to anonymous workspace {session?.workspace_code}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#9FB0C7]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter excerpts..."
                className="rounded-xl border border-white/12 bg-[#060D1C]/80 py-1.5 pl-8 pr-3 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter by risk level"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="rounded-xl border border-white/12 bg-[#060D1C]/80 px-2.5 py-1.5 text-xs text-[#F7FAFC]"
            >
              <option value="all">All Risk Levels</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="uncertain">Uncertain</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#9FB0C7]">
            No persisted analyses match your current session filter.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-white/10">
            {filteredHistory.map((item) => (
              <div
                key={item.id ?? item.created_at}
                className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        RISK_BADGE[item.risk_level] ?? RISK_BADGE.uncertain
                      }`}
                    >
                      {item.risk_level}
                    </span>
                    <span className="text-xs font-semibold text-[#F7FAFC]">
                      {item.extracted_intent.claimed_purpose}
                    </span>
                    <span className="text-[11px] text-[#9FB0C7]">
                      {new Date(item.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="truncate text-xs text-[#9FB0C7]">{item.input_excerpt}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveResult(item)}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                  >
                    View
                  </button>
                  {item.id && (
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => handleDelete(item.id!)}
                      aria-label="Delete analysis"
                      className="rounded-lg border border-red-500/25 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
