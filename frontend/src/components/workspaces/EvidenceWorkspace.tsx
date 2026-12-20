import { useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FileText,
  Loader2,
  Quote,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { trustApi } from '../../lib/api';
import { useOptionalProductTour } from '../tour/tourState';
import type {
  AnalysisRecord,
  DashboardStats,
  IntendedDirection,
  NavTab,
} from '../../types/trust';
import { EvidenceGraph, type EvidenceGraphNodeData } from '../dashboard/EvidenceGraph';

interface EvidenceWorkspaceProps {
  analyses: AnalysisRecord[];
  selectedAnalysis: AnalysisRecord | null;
  stats: DashboardStats | null;
  onSelectAnalysis: (record: AnalysisRecord) => void;
  onAnalysisConfirmed: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

function buildPlainWarningReasons(current: AnalysisRecord): string[] {
  const intent = current.extracted_intent;
  const reasons: string[] = [];
  if (intent.urgency_pressure_detected) {
    reasons.push('Someone is pressuring you to act quickly or before a tight deadline.');
  }
  if (intent.authority_impersonation_detected) {
    reasons.push('The sender claims to represent a company, bank, or support desk.');
  }
  if (intent.secrecy_or_screen_share_detected) {
    reasons.push('They ask for secrecy, a verification code, PIN, or remote access app.');
  }
  if (intent.intended_direction === 'incoming' && current.reconciliation?.mismatch_detected) {
    reasons.push('You expected to receive money, but the request asks you to approve sending money.');
  }
  if (reasons.length === 0 && intent.manipulation_tactics.length > 0) {
    reasons.push(...intent.manipulation_tactics);
  }
  if (reasons.length === 0 && (intent.missing_information?.length ?? 0) > 0) {
    reasons.push('Important payment or recipient details could not be confirmed from your message.');
  }
  if (reasons.length === 0) {
    reasons.push('Review the recipient and payment amount independently before paying.');
  }
  return reasons;
}

function buildGraphNodes(current: AnalysisRecord): EvidenceGraphNodeData[] {
  const intent = current.extracted_intent;
  const confirmed = current.user_confirmed_details;
  const effectiveDirection = confirmed?.confirmed_direction ?? intent.intended_direction;
  const effectiveAmount = confirmed?.confirmed_amount_inr ?? intent.stated_amount_inr;
  const effectiveRecipient = confirmed?.confirmed_recipient ?? intent.stated_counterparty;

  return [
    {
      id: 'evidence',
      label: 'Your message',
      subtitle: current.has_image ? 'Screenshot + Text' : 'Checked text',
      detail: current.input_excerpt,
      items: intent.supporting_evidence_quotes,
      tone: 'ice',
    },
    {
      id: 'context',
      label: 'What we understood',
      subtitle: `Language: ${current.detected_language ?? current.language}`,
      detail: intent.claimed_purpose,
      items: intent.observed_facts?.length
        ? intent.observed_facts
        : (intent.ai_interpretations ?? []),
      tone: 'ice',
    },
    {
      id: 'intent',
      label: 'What you expected',
      subtitle: intent.intended_action.replace(/_/g, ' '),
      detail: confirmed?.confirmed_purpose ?? intent.expected_outcome ?? intent.claimed_purpose,
      items: [
        `Expected flow: ${effectiveDirection}${confirmed?.confirmed_direction ? ' (Confirmed by you)' : ''}`,
        `Detected language: ${current.detected_language ?? current.language}`,
      ],
      tone: 'cyan',
    },
    {
      id: 'transaction',
      label: 'Payment requested',
      subtitle:
        effectiveAmount !== null ? `INR ${effectiveAmount.toLocaleString('en-IN')}` : 'Amount not confirmed',
      detail: `Recipient: ${effectiveRecipient ?? 'Not clearly stated'} (${intent.stated_upi_id ?? 'No UPI ID'})`,
      items: intent.missing_information?.length ? intent.missing_information : intent.uncertainty_notes,
      tone: 'ice',
    },
    {
      id: 'discrepancy',
      label: 'What looks unusual',
      subtitle: (current.assessment_state ?? current.risk_level).replace(/_/g, ' '),
      detail: intent.summary,
      items: intent.manipulation_tactics.length ? intent.manipulation_tactics : ['Review unclear details'],
      tone: current.risk_level === 'high' ? 'red' : 'amber',
    },
    {
      id: 'guidance',
      label: 'What you should do',
      subtitle: `${intent.verification_guidance.length} Actions`,
      detail: 'Recommended safety steps before deciding on any payment.',
      items: intent.verification_guidance,
      tone: 'cyan',
    },
  ];
}

export function EvidenceWorkspace({
  analyses,
  selectedAnalysis,
  stats,
  onSelectAnalysis,
  onAnalysisConfirmed,
  onNavigate,
}: EvidenceWorkspaceProps) {
  const productTour = useOptionalProductTour();
  const [fallbackSelected, setFallbackSelected] = useState<AnalysisRecord | null>(
    analyses[0] ?? null,
  );
  const current = selectedAnalysis ?? fallbackSelected ?? analyses[0] ?? null;
  const [showTechExplanation, setShowTechExplanation] = useState(false);

  const [confirmedDirection, setConfirmedDirection] = useState<IntendedDirection>(
    current?.user_confirmed_details?.confirmed_direction ??
      current?.extracted_intent.intended_direction ??
      'unknown',
  );
  const [confirmedAmount, setConfirmedAmount] = useState<string>(
    current?.user_confirmed_details?.confirmed_amount_inr !== undefined &&
      current?.user_confirmed_details?.confirmed_amount_inr !== null
      ? String(current.user_confirmed_details.confirmed_amount_inr)
      : current?.extracted_intent.stated_amount_inr !== null &&
          current?.extracted_intent.stated_amount_inr !== undefined
        ? String(current.extracted_intent.stated_amount_inr)
        : '',
  );
  const [confirmedRecipient, setConfirmedRecipient] = useState(
    current?.user_confirmed_details?.confirmed_recipient ??
      current?.extracted_intent.stated_counterparty ??
      '',
  );
  const [userNotes, setUserNotes] = useState(current?.user_confirmed_details?.user_notes ?? '');
  const [savingConfirm, setSavingConfirm] = useState(false);
  const [confirmMsg, setConfirmMsg] = useState<string | null>(null);

  const handleSaveConfirmation = async () => {
    if (!current?.id) return;
    setSavingConfirm(true);
    setConfirmMsg(null);
    try {
      const parsedAmt = confirmedAmount.trim() ? Number(confirmedAmount) : null;
      await trustApi.confirmAnalysisDetails(current.id, {
        confirmed_direction: confirmedDirection,
        confirmed_amount_inr:
          parsedAmt !== null && !Number.isNaN(parsedAmt) ? parsedAmt : null,
        confirmed_recipient: confirmedRecipient.trim() || null,
        user_notes: userNotes.trim() || null,
      });
      await onAnalysisConfirmed();
      setConfirmMsg('User-confirmed details saved cleanly.');
    } finally {
      setSavingConfirm(false);
    }
  };

  const chartData = [
    { name: 'Analyses', value: stats?.total_analyses ?? 0, color: '#00BAF2' },
    { name: 'Flagged', value: stats?.flagged_cases ?? 0, color: '#F59E0B' },
    { name: 'Mismatches', value: stats?.intent_mismatches ?? 0, color: '#EF4444' },
    { name: 'Resolved', value: stats?.resolved_cases ?? 0, color: '#10B981' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.32 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
            <BarChart3 className="h-3.5 w-3.5" />
            Evidence & Relationship Breakdown
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Why did I get this warning?
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            See what we found in your message and why it matters.
          </p>
        </div>

        {productTour && (
          <button
            type="button"
            onClick={() => productTour.replayTour('evidence')}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
          >
            <Compass className="h-3.5 w-3.5 text-[#00BAF2]" />
            <span>Page Tour</span>
          </button>
        )}
      </div>

      {/* Real Session Telemetry Chart */}
      <div className="trust-glass-card rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F7FAFC]">Your Check Summary</h3>
          <span className="text-[11px] text-[#9FB0C7]">Your check history</span>
        </div>
        <div className="mt-3 h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ left: 10, right: 24 }}>
              <XAxis type="number" allowDecimals={false} stroke="#9FB0C7" fontSize={11} />
              <YAxis type="category" dataKey="name" stroke="#F7FAFC" fontSize={12} width={88} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0B152A',
                  borderColor: 'rgba(255,255,255,0.14)',
                  borderRadius: '12px',
                  color: '#F7FAFC',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="value" radius={[0, 8, 8, 0]} barSize={18}>
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {analyses.length === 0 ? (
        <motion.div
          data-tour="evidence-empty"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="trust-glass-card rounded-2xl p-10 text-center"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#00BAF2]/35 bg-[#002970]/60">
            <FileText className="h-7 w-7 text-[#00BAF2]" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#F7FAFC]">
            No saved checks in this session yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9FB0C7]">
            Check a message, screenshot, or payment situation first (with history saving turned on)
            to see exact quotes and relationship links here.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('analyses')}
            className="mt-4 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-4 py-2 text-xs font-semibold text-[#F7FAFC]"
          >
            Go to Analyses
          </button>
        </motion.div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Selector List */}
          <div data-tour="evidence-list" className="trust-glass-card space-y-2 rounded-2xl p-4 lg:col-span-4">
            <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[#9FB0C7]">
              Checked Messages ({analyses.length})
            </h3>
            {analyses.map((item) => {
              const active = current?.id === item.id;
              return (
                <button
                  key={item.id ?? item.created_at}
                  type="button"
                  onClick={() => {
                    setFallbackSelected(item);
                    onSelectAnalysis(item);
                    setConfirmedDirection(
                      item.user_confirmed_details?.confirmed_direction ??
                        item.extracted_intent.intended_direction,
                    );
                    setConfirmedAmount(
                      item.user_confirmed_details?.confirmed_amount_inr !== undefined &&
                        item.user_confirmed_details?.confirmed_amount_inr !== null
                        ? String(item.user_confirmed_details.confirmed_amount_inr)
                        : item.extracted_intent.stated_amount_inr !== null
                          ? String(item.extracted_intent.stated_amount_inr)
                          : '',
                    );
                    setConfirmedRecipient(
                      item.user_confirmed_details?.confirmed_recipient ??
                        item.extracted_intent.stated_counterparty ??
                        '',
                    );
                    setUserNotes(item.user_confirmed_details?.user_notes ?? '');
                    setConfirmMsg(null);
                  }}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-[#00BAF2]/45 bg-[#002970]/50'
                      : 'border-white/8 bg-white/[0.02] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F7FAFC]">
                      {item.extracted_intent.claimed_purpose}
                    </span>
                    <span className="text-[10px] uppercase text-[#00BAF2]">
                      {(item.assessment_state ?? item.risk_level).replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-[#9FB0C7]">{item.input_excerpt}</p>
                </button>
              );
            })}
          </div>

          {/* Interactive Graph + Detail + User Confirmation */}
          {current && (
            <div className="trust-glass-card space-y-5 rounded-2xl p-5 sm:p-6 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-[#F7FAFC]">
                    {current.extracted_intent.claimed_purpose}
                  </h3>
                  <p className="text-xs text-[#9FB0C7]">
                    Input: {current.input_mode ?? 'text'} • Privacy protection:{' '}
                    {current.redaction_applied
                      ? `Hidden (${current.redacted_fields.join(', ')})`
                      : 'No sensitive PIN/OTP codes found'}
                  </p>
                </div>
              </div>

              {/* Plain-language explanation before detailed technical reasoning */}
              <div
                data-tour="evidence-summary"
                className="rounded-2xl border border-[#00BAF2]/30 bg-[#060D1C]/80 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[#F7FAFC]">
                    What we noticed ({buildPlainWarningReasons(current).length}{' '}
                    {buildPlainWarningReasons(current).length === 1 ? 'point' : 'points'})
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowTechExplanation((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
                  >
                    <span>{showTechExplanation ? 'Hide technical summary' : 'Technical details'}</span>
                    {showTechExplanation ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <ul className="mt-2 space-y-1 text-[#CBD5E1]">
                  {buildPlainWarningReasons(current).map((r, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00BAF2]" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
                {showTechExplanation && (
                  <div className="mt-3 border-t border-white/10 pt-2.5 text-[11px] text-[#9FB0C7]">
                    <p>
                      AI Model: <span className="text-[#F7FAFC]">{current.ai_model}</span> • State:{' '}
                      <span className="text-[#F7FAFC]">{current.assessment_state}</span> • Latency:{' '}
                      <span className="text-[#F7FAFC]">{current.ai_latency_ms} ms</span>
                    </p>
                    <p className="mt-1 text-[#CBD5E1]">{current.extracted_intent.summary}</p>
                  </div>
                )}
              </div>

              <div data-tour="evidence-graph">
                <EvidenceGraph
                  nodes={buildGraphNodes(current)}
                  assessmentState={current.assessment_state ?? 'verification_recommended'}
                  showZoomControls
                />
              </div>

              <div data-tour="evidence-reasons" className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-[#00BAF2]">
                    <Quote className="h-3.5 w-3.5" />
                    What the message says (Information provided)
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[#CBD5E1]">
                    {(current.extracted_intent.observed_facts?.length
                      ? current.extracted_intent.observed_facts
                      : current.extracted_intent.supporting_evidence_quotes
                    ).map((q, i) => (
                      <li key={i} className="rounded-lg bg-black/25 p-2">
                        {q}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    What is unclear (AI interpretation & missing details)
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[#CBD5E1]">
                    {(current.extracted_intent.ai_interpretations ?? []).map((t, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00BAF2]" />
                        <span>AI note: {t}</span>
                      </li>
                    ))}
                    {[
                      ...(current.extracted_intent.missing_information ?? []),
                      ...current.extracted_intent.uncertainty_notes,
                    ].map((u, i) => (
                      <li key={`u-${i}`} className="flex items-start gap-1.5 text-[#9FB0C7]">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                        <span>Not confirmed: {u}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* User Confirmation Controls */}
              {current.id && (
                <div
                  data-tour="evidence-confirm"
                  className="rounded-2xl border border-[#00BAF2]/25 bg-[#060D1C]/75 p-4 text-xs"
                >
                  <p className="font-semibold uppercase tracking-wider text-[#00BAF2]">
                    Correct these details
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#9FB0C7]">
                    If you independently verified the true amount, recipient, or money direction,
                    save your correction below without changing the original message.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="text-[#CBD5E1]">
                      Confirmed Direction
                      <select
                        value={confirmedDirection}
                        onChange={(e) => setConfirmedDirection(e.target.value as IntendedDirection)}
                        className="mt-1 w-full rounded-lg border border-white/12 bg-[#0B152A] px-2.5 py-2 text-xs text-[#F7FAFC]"
                      >
                        <option value="incoming">Incoming</option>
                        <option value="outgoing">Outgoing</option>
                        <option value="none">None</option>
                        <option value="unknown">Unknown</option>
                      </select>
                    </label>
                    <label className="text-[#CBD5E1]">
                      Confirmed Amount (INR)
                      <input
                        type="number"
                        value={confirmedAmount}
                        onChange={(e) => setConfirmedAmount(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-white/12 bg-[#0B152A] px-2.5 py-2 text-xs text-[#F7FAFC]"
                      />
                    </label>
                    <label className="text-[#CBD5E1]">
                      Confirmed Recipient
                      <input
                        type="text"
                        value={confirmedRecipient}
                        onChange={(e) => setConfirmedRecipient(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-white/12 bg-[#0B152A] px-2.5 py-2 text-xs text-[#F7FAFC]"
                      />
                    </label>
                    <label className="text-[#CBD5E1] sm:col-span-3">
                      User Confirmation Notes
                      <input
                        type="text"
                        value={userNotes}
                        onChange={(e) => setUserNotes(e.target.value)}
                        placeholder="Add verification notes (e.g., checked official invoice)..."
                        className="mt-1 w-full rounded-lg border border-white/12 bg-[#0B152A] px-2.5 py-2 text-xs text-[#F7FAFC]"
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={savingConfirm}
                      onClick={handleSaveConfirmation}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#00BAF2] px-4 py-2 text-xs font-semibold text-[#060D1C] hover:brightness-110 disabled:opacity-50"
                    >
                      {savingConfirm ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save User Confirmation
                    </button>
                    {confirmMsg && (
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {confirmMsg}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
