import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Download,
  Edit3,
  FileCheck2,
  Info,
  Loader2,
  Lock,
  PlusCircle,
  Save,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { useOptionalProductTour } from '../tour/tourState';
import { trustApi } from '../../lib/api';
import type { AnalysisRecord, ResolutionCase, ResolutionStatus } from '../../types/trust';

interface ResolutionWorkspaceProps {
  resolutions: ResolutionCase[];
  analyses?: AnalysisRecord[];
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
  {
    stageNum: 1,
    title: 'Describe the Problem',
    upcomingHint: 'Create a case above or start from a flagged payment check.',
  },
  {
    stageNum: 2,
    title: 'Check the Evidence',
    upcomingHint: 'Click Create Case first to review any linked details.',
  },
  {
    stageNum: 3,
    title: 'Prepare Your Report',
    upcomingHint: 'Click Continue to Draft in Stage 2 to prepare your draft.',
  },
  {
    stageNum: 4,
    title: 'Review Your Report',
    upcomingHint: 'Click Review My Report in Stage 3 to verify all details.',
  },
  {
    stageNum: 5,
    title: 'Update Case Status',
    upcomingHint: 'Click Confirm Review & Save in Stage 4 to unlock final status.',
  },
] as const;

export function ResolutionWorkspace({
  resolutions,
  analyses = [],
  onResolutionsChanged,
}: ResolutionWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();
  const productTour = useOptionalProductTour();
  const [selectedId, setSelectedId] = useState<string | null>(resolutions[0]?.id ?? null);
  const current = resolutions.find((r) => r.id === selectedId) ?? resolutions[0] ?? null;

  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [statusEdits, setStatusEdits] = useState<Record<string, ResolutionStatus>>({});
  const [viewStageById, setViewStageById] = useState<Record<string, number>>({});
  const [serverDraftById, setServerDraftById] = useState<Record<string, string>>({});
  const [serverStageById, setServerStageById] = useState<Record<string, number>>({});
  const [serverReviewedById, setServerReviewedById] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [stageHint, setStageHint] = useState<string | null>(null);

  const [newIncidentText, setNewIncidentText] = useState('');
  const [creating, setCreating] = useState(false);
  const newIncidentRef = useRef<HTMLInputElement | null>(null);

  const savedDraft = current ? (serverDraftById[current.id] ?? current.complaint_draft) : '';
  const activeDraft = current ? (draftEdits[current.id] ?? savedDraft) : '';
  const activeStatus = current ? (statusEdits[current.id] ?? current.status) : 'open';
  const draftHasUnsavedChanges = current ? activeDraft !== savedDraft : false;
  const statusHasUnsavedChanges = current ? activeStatus !== current.status : false;

  const basePersistedStage = current
    ? Math.max(2, Math.min(5, current.workflow_stage ?? (current.status === 'open' ? 2 : 5)))
    : 1;
  const persistedStage = current
    ? Math.max(basePersistedStage, serverStageById[current.id] ?? 0)
    : 1;
  const effectiveReviewed = Boolean(
    current && (current.draft_reviewed_at || serverReviewedById[current.id]) && !draftHasUnsavedChanges,
  );

  // Max unlocked interactive stage ensures Stage 5 cannot be opened before Stage 4 confirmation
  const maxUnlockedStage = !current
    ? 1
    : effectiveReviewed
      ? 5
      : Math.min(4, Math.max(persistedStage, 2));

  const requestedViewStage = current ? (viewStageById[current.id] ?? persistedStage) : 1;
  const activeStage = !current
    ? 1
    : Math.max(2, Math.min(requestedViewStage, maxUnlockedStage));

  // Progress bar tracks completed milestones accurately (unsaved status dropdown never jumps bar)
  const completedCount = !current
    ? 0
    : current.status !== 'open' && !statusHasUnsavedChanges && effectiveReviewed
      ? 5
      : effectiveReviewed
        ? 4
        : Math.max(1, activeStage - 1);

  const linkedAnalysis = current?.analysis_id
    ? analyses.find((a) => a.id === current.analysis_id) ?? null
    : null;

  const setActiveCaseStage = (id: string, nextStage: number) => {
    setViewStageById((prev) => ({ ...prev, [id]: nextStage }));
  };

  const handleStagePillClick = (stageNum: number) => {
    setStageHint(null);
    if (stageNum === 1) {
      newIncidentRef.current?.focus();
      return;
    }
    if (!current) {
      setStageHint('Create or select a case first to step through Stages 2 to 5.');
      return;
    }
    if (stageNum <= maxUnlockedStage) {
      setActiveCaseStage(current.id, stageNum);
      return;
    }
    const stepDef = CASE_STAGES.find((s) => s.stageNum === stageNum);
    setStageHint(stepDef?.upcomingHint ?? 'Complete the current step first.');
  };

  const handleCreateManual = async () => {
    if (newIncidentText.trim().length < 10) return;
    setCreating(true);
    setSavedNotice(null);
    setStageHint(null);
    try {
      const created = await trustApi.createResolution({
        incident_description: newIncidentText.trim(),
      });
      setNewIncidentText('');
      setSelectedId(created.id);
      setActiveCaseStage(created.id, created.workflow_stage ?? 2);
      await onResolutionsChanged();
      setSavedNotice('Case created. Check the evidence below and continue to your draft.');
    } finally {
      setCreating(false);
    }
  };

  const handleContinueToDraft = async () => {
    if (!current) return;
    setSavingId(current.id);
    setSavedNotice(null);
    setStageHint(null);
    try {
      const targetStage = Math.max(persistedStage, 3);
      if ((current.workflow_stage ?? 2) < 3) {
        const updated = await trustApi.updateResolution(current.id, { workflow_stage: 3 });
        const nextStage = updated.workflow_stage ?? 3;
        setServerStageById((prev) => ({ ...prev, [current.id]: nextStage }));
        setActiveCaseStage(current.id, nextStage);
        await onResolutionsChanged();
      } else {
        setActiveCaseStage(current.id, targetStage);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleGoToReview = async () => {
    if (!current) return;
    setSavingId(current.id);
    setSavedNotice(null);
    setStageHint(null);
    try {
      const updated = await trustApi.updateResolution(current.id, {
        complaint_draft: activeDraft,
        workflow_stage: 4,
      });
      setDraftEdits((prev) => {
        const next = { ...prev };
        delete next[current.id];
        return next;
      });
      const nextStage = updated.workflow_stage ?? 4;
      setServerDraftById((prev) => ({ ...prev, [current.id]: updated.complaint_draft }));
      setServerStageById((prev) => ({ ...prev, [current.id]: nextStage }));
      setServerReviewedById((prev) => ({ ...prev, [current.id]: Boolean(updated.draft_reviewed_at) }));
      setActiveCaseStage(current.id, nextStage);
      await onResolutionsChanged();
      setSavedNotice('Draft saved. Check every detail in Stage 4 below before finishing.');
    } finally {
      setSavingId(null);
    }
  };

  const handleConfirmReviewAndSave = async () => {
    if (!current) return;
    setSavingId(current.id);
    setSavedNotice(null);
    setStageHint(null);
    try {
      const updated = await trustApi.updateResolution(current.id, {
        complaint_draft: activeDraft,
        confirm_review: true,
      });
      setDraftEdits((prev) => {
        const next = { ...prev };
        delete next[current.id];
        return next;
      });
      const nextStage = updated.workflow_stage ?? 5;
      setServerDraftById((prev) => ({ ...prev, [current.id]: updated.complaint_draft }));
      setServerStageById((prev) => ({ ...prev, [current.id]: nextStage }));
      setServerReviewedById((prev) => ({ ...prev, [current.id]: true }));
      setActiveCaseStage(current.id, nextStage);
      await onResolutionsChanged();
      setSavedNotice('Report review saved. You can now update the final case status in Stage 5.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveStatus = async () => {
    if (!current) return;
    setSavingId(current.id);
    setSavedNotice(null);
    setStageHint(null);
    try {
      const updated = await trustApi.updateResolution(current.id, {
        status: activeStatus,
      });
      setStatusEdits((prev) => {
        const next = { ...prev };
        delete next[current.id];
        return next;
      });
      trustBot?.notifyResolutionUpdated(updated);
      await onResolutionsChanged();
      setSavedNotice(`Saved case status: ${STATUS_LABELS[updated.status]}.`);
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteCase = async (id: string) => {
    setSavingId(id);
    setSavedNotice(null);
    setStageHint(null);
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
            Step-by-Step Case Report Helper
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Manage Case Outcomes & Editable Drafts
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Prepare, review, and save a personal incident draft and record what happened locally.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {productTour && (
            <button
              type="button"
              onClick={() => productTour.replayTour('resolution')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
            >
              <Compass className="h-3.5 w-3.5 text-[#00BAF2]" />
              <span>Page Tour</span>
            </button>
          )}
          <div className="rounded-xl border border-amber-400/30 bg-[#0B152A]/85 px-3.5 py-2 text-xs text-amber-100">
            This is a personal report draft. It has not been submitted to Paytm, a bank or
            government authorities.
          </div>
        </div>
      </div>

      {/* Progressive 5-Stage Connected Case Timeline */}
      <div data-tour="resolution-timeline" className="trust-glass-card space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="hidden h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07] sm:block">
          <motion.div
            initial={effectivelyPaused ? false : { width: 0 }}
            animate={{ width: `${(completedCount / CASE_STAGES.length) * 100}%` }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="h-full rounded-full bg-gradient-to-r from-[#00BAF2] to-[#079FF2]"
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          {CASE_STAGES.map((stage, idx) => {
            const isCompleted = stage.stageNum <= completedCount && stage.stageNum !== activeStage;
            const isCurrent = Boolean(current) && stage.stageNum === activeStage;
            const isUnlocked =
              stage.stageNum === 1 || (Boolean(current) && stage.stageNum <= maxUnlockedStage);
            const hasUnsavedBadge =
              isCurrent &&
              ((stage.stageNum === 3 && draftHasUnsavedChanges) ||
                (stage.stageNum === 5 && statusHasUnsavedChanges));

            return (
              <motion.button
                key={stage.stageNum}
                type="button"
                onClick={() => handleStagePillClick(stage.stageNum)}
                initial={effectivelyPaused ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                aria-current={isCurrent ? 'step' : undefined}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] ${
                  isCurrent
                    ? 'border-[#00BAF2] bg-[#002970]/85 text-[#F7FAFC] shadow-[0_0_18px_rgba(0,186,242,0.18)]'
                    : isCompleted
                      ? 'border-[#00BAF2]/45 bg-[#002970]/55 text-[#F7FAFC]'
                      : isUnlocked
                        ? 'border-white/15 bg-white/[0.04] text-[#CBD5E1] hover:border-[#00BAF2]/45'
                        : 'border-white/10 bg-white/[0.02] text-[#64748B] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                    Stage 0{stage.stageNum}
                  </span>
                  <span className="text-[10px] font-medium">
                    {hasUnsavedBadge ? (
                      <span className="text-amber-300">Unsaved</span>
                    ) : isCompleted ? (
                      <span className="text-emerald-300">Done</span>
                    ) : isCurrent ? (
                      <span className="text-[#00BAF2]">Current</span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[#64748B]">
                        <Lock className="h-2.5 w-2.5" /> Upcoming
                      </span>
                    )}
                  </span>
                </div>
                <p className="mt-0.5 font-medium">{stage.title}</p>
              </motion.button>
            );
          })}
        </div>
        {stageHint && (
          <p className="flex items-center gap-1.5 text-xs text-amber-200">
            <Info className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>{stageHint}</span>
          </p>
        )}
      </div>

      {/* Stage 1: Describe the Problem */}
      <div data-tour="resolution-stage-1" className="trust-glass-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <label htmlFor="resolution-new-incident" className="block text-xs font-semibold text-[#F7FAFC]">
              Stage 1 — Describe the problem
            </label>
            <p className="text-[11px] text-[#9FB0C7]">
              Explain what happened in your own words to start tracking and drafting a personal
              report. Sensitive codes are removed automatically.
            </p>
          </div>
        </div>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
          <input
            id="resolution-new-incident"
            ref={newIncidentRef}
            type="text"
            value={newIncidentText}
            onChange={(e) => setNewIncidentText(e.target.value)}
            placeholder="Describe what happened or why a payment request looked suspicious..."
            className="flex-1 rounded-xl border border-white/12 bg-[#060D1C] px-3.5 py-2.5 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
          />
          <button
            type="button"
            disabled={creating || newIncidentText.trim().length < 10}
            onClick={handleCreateManual}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#00BAF2] px-4 py-2 text-xs font-semibold text-[#060D1C] transition hover:brightness-110 disabled:opacity-50"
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
              Your Cases ({resolutions.length})
            </h3>
            {resolutions.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9FB0C7]">
                No cases yet. Flagged checks or new descriptions added in Stage 1 appear here.
              </p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {resolutions.map((item) => {
                  const isSelected = current?.id === item.id;
                  const itemStage = item.workflow_stage ?? (item.status === 'open' ? 2 : 5);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setSavedNotice(null);
                        setStageHint(null);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#00BAF2]/45 bg-[#002970]/50'
                          : 'border-white/10 bg-white/[0.02] hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#00BAF2]">
                          {STATUS_LABELS[item.status]} • Stage {itemStage}/5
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
                • Call <strong className="text-[#F7FAFC]">1930</strong> (National Cyber Crime
                Helpline) immediately if money left your account without authorization.
              </li>
              <li>
                • File official cyber reports directly at{' '}
                <strong className="text-[#F7FAFC]">cybercrime.gov.in</strong>.
              </li>
              <li>
                • Report suspicious UPI IDs inside your official Paytm or bank application help
                section.
              </li>
            </ul>
          </div>
        </div>

        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-7">
          {!current ? (
            <div className="flex min-h-[280px] items-center justify-center text-center text-xs text-[#9FB0C7]">
              Describe what happened in Stage 1 or run a payment check to prepare and review a case
              report here.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                    Active Step: Stage 0{activeStage} of 05
                  </span>
                  <h3 className="text-base font-semibold text-[#F7FAFC]">
                    {CASE_STAGES[activeStage - 1]?.title}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={trustApi.getResolutionExportUrl(current.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Report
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

              {/* Stage 2 — Check the Evidence */}
              {activeStage === 2 && (
                <div data-tour="resolution-stage-2" className="space-y-4">
                  <p className="text-xs leading-relaxed text-[#CBD5E1]">
                    Review the details connected to this case before preparing your written draft.
                  </p>

                  <div className="space-y-2.5 rounded-xl border border-white/12 bg-[#060D1C]/80 p-4 text-xs">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#9FB0C7]">
                        Incident summary
                      </p>
                      <p className="mt-1 text-[#F7FAFC]">{current.incident_description}</p>
                    </div>

                    {linkedAnalysis ? (
                      <div className="grid grid-cols-1 gap-2 border-t border-white/10 pt-2.5 sm:grid-cols-2">
                        <div>
                          <span className="text-[#9FB0C7]">Amount mentioned: </span>
                          <strong className="text-[#F7FAFC]">
                            {linkedAnalysis.user_confirmed_details?.confirmed_amount_inr !==
                              undefined &&
                            linkedAnalysis.user_confirmed_details?.confirmed_amount_inr !== null
                              ? `₹${linkedAnalysis.user_confirmed_details.confirmed_amount_inr.toLocaleString('en-IN')} (Confirmed by you)`
                              : linkedAnalysis.extracted_intent.stated_amount_inr !== null
                                ? `₹${linkedAnalysis.extracted_intent.stated_amount_inr.toLocaleString('en-IN')}`
                                : 'Not stated'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#9FB0C7]">Recipient details: </span>
                          <strong className="text-[#F7FAFC]">
                            {linkedAnalysis.user_confirmed_details?.confirmed_recipient ||
                              linkedAnalysis.extracted_intent.stated_counterparty ||
                              linkedAnalysis.extracted_intent.stated_upi_id ||
                              'Not stated'}
                          </strong>
                        </div>
                        {linkedAnalysis.extracted_intent.manipulation_tactics.length > 0 && (
                          <div className="sm:col-span-2">
                            <span className="text-[#9FB0C7]">Detected warnings: </span>
                            <span className="text-amber-200">
                              {linkedAnalysis.extracted_intent.manipulation_tactics.join(', ')}
                            </span>
                          </div>
                        )}
                        {linkedAnalysis.user_confirmed_details?.user_notes && (
                          <div className="sm:col-span-2">
                            <span className="text-[#9FB0C7]">Your confirmed notes: </span>
                            <span className="text-emerald-200">
                              {linkedAnalysis.user_confirmed_details.user_notes}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="border-t border-white/10 pt-2.5 text-[11px] text-[#9FB0C7]">
                        Manual case — no separate payment check linked. All available information is
                        included above.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={savingId === current.id}
                    onClick={handleContinueToDraft}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-2.5 text-xs font-semibold text-[#F7FAFC] hover:brightness-110 disabled:opacity-60"
                  >
                    {savingId === current.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Continue to Draft</span>
                  </button>
                </div>
              )}

              {/* Stage 3 — Prepare Your Report */}
              {activeStage === 3 && (
                <div data-tour="resolution-stage-3" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#CBD5E1]">
                      Edit and personalize your report below. Verification codes and OTPs are removed
                      automatically when saved.
                    </p>
                    {draftHasUnsavedChanges && (
                      <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        Unsaved draft changes
                      </span>
                    )}
                  </div>

                  <label className="block text-xs font-medium text-[#CBD5E1]">
                    Personal Incident Report Draft
                    <textarea
                      rows={9}
                      value={activeDraft}
                      onChange={(e) =>
                        setDraftEdits((prev) => ({ ...prev, [current.id]: e.target.value }))
                      }
                      className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3 font-mono text-xs leading-relaxed text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveCaseStage(current.id, 2)}
                      className="rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
                    >
                      Back to Evidence
                    </button>
                    <button
                      type="button"
                      disabled={savingId === current.id || activeDraft.trim().length < 10}
                      onClick={handleGoToReview}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-2.5 text-xs font-semibold text-[#F7FAFC] hover:brightness-110 disabled:opacity-60"
                    >
                      {savingId === current.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Review My Report</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Stage 4 — Review Your Report */}
              {activeStage === 4 && (
                <div data-tour="resolution-stage-4" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#CBD5E1]">
                      Check every detail carefully before confirming. Confirming saves your review
                      locally and keeps the case open until you choose a final outcome in Stage 5.
                    </p>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        effectiveReviewed
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                          : 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                      }`}
                    >
                      {effectiveReviewed ? 'Review Confirmed' : 'Awaiting Review Confirmation'}
                    </span>
                  </div>

                  <div className="space-y-3 rounded-xl border border-[#00BAF2]/30 bg-[#060D1C]/85 p-4 text-xs">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                        Incident Description
                      </p>
                      <p className="mt-1 text-[#F7FAFC]">{current.incident_description}</p>
                    </div>

                    {linkedAnalysis && (
                      <div className="grid grid-cols-1 gap-2 border-t border-white/10 pt-2.5 sm:grid-cols-2">
                        <div>
                          <span className="text-[#9FB0C7]">Amount: </span>
                          <strong className="text-[#F7FAFC]">
                            {linkedAnalysis.user_confirmed_details?.confirmed_amount_inr !==
                              undefined &&
                            linkedAnalysis.user_confirmed_details?.confirmed_amount_inr !== null
                              ? `₹${linkedAnalysis.user_confirmed_details.confirmed_amount_inr.toLocaleString('en-IN')}`
                              : linkedAnalysis.extracted_intent.stated_amount_inr !== null
                                ? `₹${linkedAnalysis.extracted_intent.stated_amount_inr.toLocaleString('en-IN')}`
                                : 'Not stated'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#9FB0C7]">Recipient: </span>
                          <strong className="text-[#F7FAFC]">
                            {linkedAnalysis.user_confirmed_details?.confirmed_recipient ||
                              linkedAnalysis.extracted_intent.stated_counterparty ||
                              linkedAnalysis.extracted_intent.stated_upi_id ||
                              'Not stated'}
                          </strong>
                        </div>
                      </div>
                    )}

                    <div className="border-t border-white/10 pt-2.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                        Prepared Draft Content
                      </p>
                      <pre className="mt-1.5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#CBD5E1]">
                        {activeDraft}
                      </pre>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveCaseStage(current.id, 3)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit Report
                    </button>
                    <button
                      type="button"
                      disabled={savingId === current.id || activeDraft.trim().length < 10}
                      onClick={handleConfirmReviewAndSave}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-2.5 text-xs font-semibold text-[#F7FAFC] hover:brightness-110 disabled:opacity-60"
                    >
                      {savingId === current.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Confirm Review & Save
                    </button>
                  </div>
                </div>
              )}

              {/* Stage 5 — Update Case Status */}
              {activeStage === 5 && (
                <div data-tour="resolution-stage-5" className="space-y-4">
                  <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-100">
                    <p className="font-semibold">
                      Stage 4 Review Saved{' '}
                      {current.draft_reviewed_at
                        ? `on ${new Date(current.draft_reviewed_at).toLocaleString()}`
                        : ''}
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-90">
                      This reviewed report stays Open until you save an outcome below.
                    </p>
                  </div>

                  <p className="text-xs text-[#CBD5E1]">
                    Tell us what happened after you reviewed this case.
                  </p>

                  <label className="block text-xs font-medium text-[#CBD5E1]">
                    Final Case Status (updates Dashboard Resolution Rate only after clicking Save Status)
                    <select
                      aria-label="Final case status"
                      value={activeStatus}
                      onChange={(e) =>
                        setStatusEdits((prev) => ({
                          ...prev,
                          [current.id]: e.target.value as ResolutionStatus,
                        }))
                      }
                      className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2.5 text-xs text-[#F7FAFC]"
                    >
                      {Object.entries(STATUS_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {statusHasUnsavedChanges && (
                    <p className="flex items-center gap-1.5 text-xs text-amber-200">
                      <AlertCircle className="h-3.5 w-3.5 text-amber-300" />
                      Status not saved yet — click <strong>Save Status</strong> below to update your
                      case record and dashboard metrics.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveCaseStage(current.id, 4)}
                      className="rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
                    >
                      Back to Review
                    </button>
                    <button
                      type="button"
                      disabled={savingId === current.id}
                      onClick={handleSaveStatus}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-2.5 text-xs font-semibold text-[#F7FAFC] hover:brightness-110 disabled:opacity-60"
                    >
                      {savingId === current.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Status
                    </button>
                    <a
                      href={trustApi.getResolutionExportUrl(current.id)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Report
                    </a>
                  </div>
                </div>
              )}

              {savedNotice && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{savedNotice}</span>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
