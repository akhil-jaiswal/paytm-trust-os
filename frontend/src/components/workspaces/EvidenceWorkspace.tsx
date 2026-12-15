import { useState } from 'react';
import { BarChart3, CheckCircle2, FileText, Quote, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisRecord, DashboardStats, NavTab } from '../../types/trust';

interface EvidenceWorkspaceProps {
  analyses: AnalysisRecord[];
  selectedAnalysis: AnalysisRecord | null;
  stats: DashboardStats | null;
  onSelectAnalysis: (record: AnalysisRecord) => void;
  onNavigate: (tab: NavTab) => void;
}

export function EvidenceWorkspace({
  analyses,
  selectedAnalysis,
  stats,
  onSelectAnalysis,
  onNavigate,
}: EvidenceWorkspaceProps) {
  const [fallbackSelected, setFallbackSelected] = useState<AnalysisRecord | null>(
    analyses[0] ?? null,
  );
  const current = selectedAnalysis ?? fallbackSelected ?? analyses[0] ?? null;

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
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      <div>
        <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
          <BarChart3 className="h-3.5 w-3.5" />
          Session Evidence & Telemetry
        </span>
        <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
          Extracted Evidence, Uncertainty & Redaction Audit
        </h2>
        <p className="mt-1 text-sm text-[#9FB0C7]">
          Inspect exact quotes, AI uncertainty notes, and real session telemetry derived only from
          your anonymous workspace records.
        </p>
      </div>

      {/* Real Session Telemetry Chart */}
      <div className="trust-glass-card rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F7FAFC]">
            Actual Session Record Counts
          </h3>
          <span className="text-[11px] text-[#9FB0C7]">Live PostgreSQL session counts</span>
        </div>
        <div className="mt-3 h-44 w-full">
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
              <Bar dataKey="value" radius={[0, 8, 8, 0]} barSize={20}>
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {analyses.length === 0 ? (
        <div className="trust-glass-card rounded-2xl p-10 text-center">
          <FileText className="mx-auto h-9 w-9 text-[#00BAF2]/70" />
          <h3 className="mt-3 text-base font-semibold text-[#F7FAFC]">
            No persisted evidence in this session yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9FB0C7]">
            Evidence cards populate strictly from saved AI intent analyses. Run an analysis to inspect
            quotes, redaction audits, and uncertainty notes.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('analyses')}
            className="mt-4 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-4 py-2 text-xs font-semibold text-[#F7FAFC]"
          >
            Go to Analyses
          </button>
        </div>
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
                    <span className="text-[10px] uppercase text-[#00BAF2]">{item.risk_level}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-[#9FB0C7]">{item.input_excerpt}</p>
                </button>
              );
            })}
          </div>

          {/* Evidence Detail */}
          {current && (
            <div className="trust-glass-card space-y-4 rounded-2xl p-5 sm:p-6 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-[#F7FAFC]">
                    {current.extracted_intent.claimed_purpose}
                  </h3>
                  <p className="text-xs text-[#9FB0C7]">
                    Model: {current.ai_model} • Language: {current.language} • Redaction:{' '}
                    {current.redaction_applied
                      ? `Applied (${current.redacted_fields.join(', ')})`
                      : 'No sensitive tokens detected'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#060D1C]/75 p-3.5 text-xs">
                <p className="font-semibold text-[#9FB0C7]">Minimized Input Excerpt</p>
                <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#E2E8F0]">
                  {current.input_excerpt}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-[#00BAF2]">
                    <Quote className="h-3.5 w-3.5" />
                    Supporting Evidence Quotes
                  </p>
                  {current.extracted_intent.supporting_evidence_quotes.length === 0 ? (
                    <p className="mt-2 text-[#9FB0C7]">No direct quotes extracted.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-[#CBD5E1]">
                      {current.extracted_intent.supporting_evidence_quotes.map((q, i) => (
                        <li key={i} className="rounded-lg bg-black/25 p-2 italic">
                          "{q}"
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Manipulation Tactics & Gaps
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[#CBD5E1]">
                    {current.extracted_intent.manipulation_tactics.map((t, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
                        <span>{t}</span>
                      </li>
                    ))}
                    {current.extracted_intent.uncertainty_notes.map((u, i) => (
                      <li key={`u-${i}`} className="flex items-start gap-1.5 text-[#9FB0C7]">
                        <span className="mt-1 h-1.5 w-1.5 rounded-full bg-[#00BAF2]" />
                        <span>Gap: {u}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-[#00BAF2]/25 bg-[#002970]/30 p-3.5 text-xs">
                <p className="font-semibold text-[#00BAF2]">Recommended Verification Steps</p>
                <ul className="mt-2 space-y-1 text-[#CBD5E1]">
                  {current.extracted_intent.verification_guidance.map((g, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00BAF2]" />
                      <span>{g}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
