import { useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  FileText,
  Loader2,
  Quote,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { trustApi } from '../../lib/api';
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

function buildGraphNodes(current: AnalysisRecord): EvidenceGraphNodeData[] {
  const intent = current.extracted_intent;
  const confirmed = current.user_confirmed_details;
  const effectiveDirection = confirmed?.confirmed_direction ?? intent.intended_direction;
  const effectiveAmount = confirmed?.confirmed_amount_inr ?? intent.stated_amount_inr;
  const effectiveRecipient = confirmed?.confirmed_recipient ?? intent.stated_counterparty;

  return [
    {
      id: 'evidence',
      label: 'Submitted Evidence',
      subtitle: current.has_image ? 'Screenshot + Text' : 'Minimized Text',
      detail: current.input_excerpt,
      items: intent.supporting_evidence_quotes,
      tone: 'ice',
    },
    {
      id: 'context',
      label: 'Extracted Context',
      subtitle: `Lang: ${current.detected_language ?? current.language}`,
      detail: intent.claimed_purpose,
      items: intent.observed_facts?.length
        ? intent.observed_facts
        : (intent.ai_interpretations ?? []),
      tone: 'ice',
    },
    {
      id: 'intent',
      label: 'Customer Intent',
      subtitle: intent.intended_action.replace(/_/g, ' '),
      detail: confirmed?.confirmed_purpose ?? intent.expected_outcome ?? intent.claimed_purpose,
      items: [
        `Direction: ${effectiveDirection}${confirmed?.confirmed_direction ? ' (User confirmed)' : ''}`,
        `Language: ${current.detected_language ?? current.language}`,
      ],
      tone: 'cyan',
    },
    {
      id: 'transaction',
      label: 'Proposed Transaction',
      subtitle:
        effectiveAmount !== null ? `INR ${effectiveAmount.toLocaleString('en-IN')}` : 'Amount Unstated',
      detail: `Counterparty: ${effectiveRecipient ?? 'Unstated'} (${intent.stated_upi_id ?? 'No UPI handle'})`,
      items: intent.missing_information?.length ? intent.missing_information : intent.uncertainty_notes,
      tone: 'ice',
    },
    {
      id: 'discrepancy',
      label: 'Discrepancies',
      subtitle: (current.assessment_state ?? current.risk_level).replace(/_/g, ' '),
      detail: intent.summary,
      items: intent.manipulation_tactics.length ? intent.manipulation_tactics : ['Review uncertainty notes'],
      tone: current.risk_level === 'high' ? 'red' : 'amber',
    },
    {
      id: 'guidance',
      label: 'Verification Guidance',
      subtitle: `${intent.verification_guidance.length} Actions`,
      detail: 'Actionable safety checks tailored to extracted context.',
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
  const [fallbackSelected, setFallbackSelected] = useState<AnalysisRecord | null>(
    analyses[0] ?? null,
  );
  const current = selectedAnalysis ?? fallbackSelected ?? analyses[0] ?? null;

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
      <div>
        <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
          <BarChart3 className="h-3.5 w-3.5" />
          Evidence Intelligence & Interactive Relationship Graph
        </span>
        <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
          Traceable Evidence, Discrepancies & User Confirmations
        </h2>
        <p className="mt-1 text-sm text-[#9FB0C7]">
          Inspect observed evidence, AI interpretations, uncertainty gaps, and confirm extracted
          facts from your isolated session.
        </p>
      </div>

      {/* Real Session Telemetry Chart */}
      <div className="trust-glass-card rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F7FAFC]">Actual Session Record Counts</h3>
          <span className="text-[11px] text-[#9FB0C7]">Live PostgreSQL session counts</span>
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
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="trust-glass-card rounded-2xl p-10 text-center"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#00BAF2]/35 bg-[#002970]/60">
            <FileText className="h-7 w-7 text-[#00BAF2]" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#F7FAFC]">
            No persisted evidence in this session yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9FB0C7]">
            Evidence intelligence graphs populate strictly from saved analyses. Run an analysis to
            inspect excerpts, relationship nodes, and confirmation controls.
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
          <div className="trust-glass-card space-y-2 rounded-2xl p-4 lg:col-span-4">
            <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[#9FB0C7]">
              Session Analyses ({analyses.length})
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
                    Model: {current.ai_model} • Mode: {current.input_mode ?? 'text'} • Redaction:{' '}
                    {current.redaction_applied
                      ? `Applied (${current.redacted_fields.join(', ')})`
                      : 'No sensitive tokens detected'}
                  </p>
                </div>
              </div>

              <EvidenceGraph
                nodes={buildGraphNodes(current)}
                assessmentState={current.assessment_state ?? 'verification_recommended'}
                showZoomControls
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-[#00BAF2]">
                    <Quote className="h-3.5 w-3.5" />
                    Observed Excerpts & Facts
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
                    Interpretations & Missing Info
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[#CBD5E1]">
                    {(current.extracted_intent.ai_interpretations ?? []).map((t, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00BAF2]" />
                        <span>{t}</span>
                      </li>
                    ))}
                    {[
                      ...(current.extracted_intent.missing_information ?? []),
                      ...current.extracted_intent.uncertainty_notes,
                    ].map((u, i) => (
                      <li key={`u-${i}`} className="flex items-start gap-1.5 text-[#9FB0C7]">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                        <span>Missing / Gap: {u}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* User Confirmation Controls */}
              {current.id && (
                <div className="rounded-2xl border border-[#00BAF2]/25 bg-[#060D1C]/75 p-4 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-[#00BAF2]">
                    User Confirmation Controls
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#9FB0C7]">
                    Confirm or correct extracted details so provenance clearly separates AI
                    interpretation from user-confirmed facts.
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
