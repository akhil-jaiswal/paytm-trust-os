import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  Info,
  Loader2,
  PlusCircle,
  Save,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { trustApi } from '../../lib/api';
import type { ResolutionCase, ResolutionStatus } from '../../types/trust';

interface ResolutionWorkspaceProps {
  resolutions: ResolutionCase[];
  onResolutionsChanged: () => Promise<void>;
}

const STATUS_LABELS: Record<ResolutionStatus, string> = {
  open: 'Open / Under Review',
  avoided_unsafe_payment: 'Avoided Unsafe Payment',
  verified_safe: 'Verified Legitimate',
  reported_by_user: 'Reported by User',
  closed: 'Closed',
};

const CASE_STAGES = [
  'Incident Description',
  'Evidence Organisation',
  'Complaint Preparation',
  'User Review',
  'Local Case Status',
] as const;

export function ResolutionWorkspace({
  resolutions,
  onResolutionsChanged,
}: ResolutionWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();
  const [selectedId, setSelectedId] = useState<string | null>(resolutions[0]?.id ?? null);
  const current = resolutions.find((r) => r.id === selectedId) ?? resolutions[0] ?? null;

  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [statusEdits, setStatusEdits] = useState<Record<string, ResolutionStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [newIncidentText, setNewIncidentText] = useState('');
  const [creating, setCreating] = useState(false);

  const activeDraft = current ? (draftEdits[current.id] ?? current.complaint_draft) : '';
  const activeStatus = current ? (statusEdits[current.id] ?? current.status) : 'open';

  const stageIndex = !current
    ? -1
    : activeStatus === 'open'
      ? 2
      : 4;

  const handleSave = async () => {
    if (!current) return;
    setSavingId(current.id);
    setSavedNotice(null);
    try {
      const updated = await trustApi.updateResolution(current.id, {
        complaint_draft: activeDraft,
        status: activeStatus,
      });
      trustBot?.notifyResolutionUpdated(updated);
      await onResolutionsChanged();
      setSavedNotice('Saved case outcome and updated session resolution metrics.');
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateManual = async () => {
    if (newIncidentText.trim().length < 10) return;
    setCreating(true);
    try {
      const created = await trustApi.createResolution({
        incident_description: newIncidentText.trim(),
      });
      setNewIncidentText('');
      setSelectedId(created.id);
      await onResolutionsChanged();
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteCase = async (id: string) => {
    setSavingId(id);
    setSavedNotice(null);
    try {
      await trustApi.deleteResolution(id);
      setSelectedId(null);
      await onResolutionsChanged();
      setSavedNotice('Deleted resolution case from this session.');
    } finally {
      setSavingId(null);
    }
  };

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
            <FileCheck2 className="h-3.5 w-3.5" />
            Animated Resolution Case Journey
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Manage Case Outcomes & Editable Drafts
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Update local case resolution status (reflected in Dashboard Resolution Rate) and export
            redacted drafts for manual filing.
          </p>
        </div>

        <div className="rounded-xl border border-white/12 bg-[#0B152A]/85 px-3.5 py-2 text-xs text-[#CBD5E1]">
          Local draft only — no automatic submission to Paytm, banks, or authorities.
        </div>
      </div>

      {/* Progressive 5-Stage Connected Case Timeline */}
      <div className="trust-glass-card space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="hidden h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07] sm:block">
          <motion.div
            initial={effectivelyPaused ? false : { width: 0 }}
            animate={{ width: stageIndex < 0 ? '0%' : `${((stageIndex + 1) / CASE_STAGES.length) * 100}%` }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
            className="h-full rounded-full bg-gradient-to-r from-[#00BAF2] to-[#079FF2]"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {CASE_STAGES.map((stage, idx) => {
            const active = idx <= stageIndex;
            const isCurrent = idx === stageIndex;
            return (
              <motion.div
                key={stage}
                initial={effectivelyPaused ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.06 }}
                className={`rounded-xl border px-3 py-2.5 text-xs transition ${
                  isCurrent
                    ? 'border-[#00BAF2] bg-[#002970]/85 text-[#F7FAFC] shadow-[0_0_18px_rgba(0,186,242,0.18)]'
                    : active
                      ? 'border-[#00BAF2]/45 bg-[#002970]/60 text-[#F7FAFC]'
                      : 'border-white/10 bg-white/[0.02] text-[#64748B]'
                }`}
              >
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                  Stage 0{idx + 1}
                </p>
                <p className="mt-0.5 font-medium">{stage}</p>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Create New Manual Case */}
      <div className="trust-glass-card rounded-2xl p-4 sm:p-5">
        <label className="block text-xs font-semibold text-[#F7FAFC]">
          Log a New Incident Case Manually (sensitive tokens redacted automatically)
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={newIncidentText}
            onChange={(e) => setNewIncidentText(e.target.value)}
            placeholder="Describe a payment incident or suspected manipulation to track and draft a report..."
            className="flex-1 rounded-xl border border-white/12 bg-[#060D1C] px-3.5 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
          />
          <button
            type="button"
            disabled={creating || newIncidentText.trim().length < 10}
            onClick={handleCreateManual}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#00BAF2] px-4 py-2 text-xs font-semibold text-[#060D1C] transition hover:brightness-110 disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlusCircle className="h-3.5 w-3.5" />}
            Create Case
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="trust-glass-card rounded-2xl p-4">
            <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[#9FB0C7]">
              Session Resolution Cases ({resolutions.length})
            </h3>
            {resolutions.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9FB0C7]">
                No cases yet. Flagged analyses, firewall mismatches, or manual entries appear here.
              </p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {resolutions.map((item) => {
                  const isSelected = current?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#00BAF2]/45 bg-[#002970]/50'
                          : 'border-white/10 bg-white/[0.02] hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#00BAF2]">
                          {STATUS_LABELS[item.status]}
                        </span>
                        <span className="text-[10px] text-[#9FB0C7]">
                          {new Date(item.updated_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[#CBD5E1]">
                        {item.incident_description}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="trust-glass-card rounded-2xl p-4 text-xs text-[#CBD5E1]">
            <p className="flex items-center gap-2 font-semibold text-[#F7FAFC]">
              <Info className="h-4 w-4 text-[#00BAF2]" />
              Official Reporting Channels (India)
            </p>
            <ul className="mt-2.5 space-y-1.5 leading-relaxed text-[#9FB0C7]">
              <li>
                • Dial <strong className="text-[#F7FAFC]">1930</strong> (National Cyber Crime
                Helpline) immediately if unauthorized debit occurred.
              </li>
              <li>
                • File official reports directly on{' '}
                <strong className="text-[#F7FAFC]">cybercrime.gov.in</strong>.
              </li>
              <li>• Report suspicious UPI IDs inside your official Paytm or bank app dispute center.</li>
            </ul>
          </div>
        </div>

        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-7">
          {!current ? (
            <div className="flex min-h-[260px] items-center justify-center text-center text-xs text-[#9FB0C7]">
              Select or create a resolution case to edit the redacted report draft and record its
              local outcome.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-[#F7FAFC]">
                    User-Editable Complaint Draft
                  </h3>
                  <p className="text-xs text-[#9FB0C7]">Incident: {current.incident_description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={trustApi.getResolutionExportUrl(current.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Redacted Report
                  </a>
                  <button
                    type="button"
                    aria-label="Delete resolution case"
                    disabled={savingId === current.id}
                    onClick={() => handleDeleteCase(current.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/35 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Case
                  </button>
                </div>
              </div>

              <label className="block text-xs font-medium text-[#CBD5E1]">
                Case Outcome Status (updates Dashboard Resolution Rate)
                <select
                  value={activeStatus}
                  onChange={(e) =>
                    setStatusEdits((prev) => ({
                      ...prev,
                      [current.id]: e.target.value as ResolutionStatus,
                    }))
                  }
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                >
                  {Object.entries(STATUS_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-[#CBD5E1]">
                Complaint Draft (Redacted on Save)
                <textarea
                  rows={10}
                  value={activeDraft}
                  onChange={(e) =>
                    setDraftEdits((prev) => ({ ...prev, [current.id]: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3 font-mono text-xs leading-relaxed text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
                />
              </label>

              {savedNotice && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  {savedNotice}
                </p>
              )}

              <button
                type="button"
                disabled={savingId === current.id}
                onClick={handleSave}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-2.5 text-xs font-semibold text-[#F7FAFC] hover:brightness-110 disabled:opacity-60"
              >
                {savingId === current.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Draft & Update Outcome
              </button>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
