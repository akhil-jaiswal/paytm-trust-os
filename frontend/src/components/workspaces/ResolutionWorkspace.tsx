import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { ApiError, trustApi } from '../../lib/api';
import { useSpeechCapture } from '../../lib/useSpeechCapture';
import type {
  AnalysisRecord,
  PendingComplaintHandoff,
  ResolutionCase,
  ResolutionStatus,
  ScamCategory,
} from '../../types/trust';

interface ResolutionWorkspaceProps {
  resolutions: ResolutionCase[];
  analyses?: AnalysisRecord[];
  onResolutionsChanged: () => Promise<void>;
  pendingComplaintHandoff?: PendingComplaintHandoff | null;
  onConsumeComplaintHandoff?: () => void;
}

const STATUS_LABELS: Record<ResolutionStatus, string> = {
  open: 'Open / Under Review',
  avoided_unsafe_payment: 'Avoided Unsafe Payment',
  verified_safe: 'Verified Legitimate',
  reported_by_user: 'Reported by User',
  closed: 'Closed',
};

const SCAM_CATEGORIES: { id: ScamCategory; label: string }[] = [
  { id: 'pay_to_receive', label: 'Fake refund or pay-to-receive scam' },
  { id: 'investment', label: 'Investment scam' },
  { id: 'digital_arrest', label: 'Digital arrest scam' },
  { id: 'accidental_transfer', label: 'Accidental transfer' },
  { id: 'other', label: 'Other issue' },
];

interface ManualTxMetadata {
  amount_inr: string;
  transaction_date: string;
  transaction_reference: string;
  payment_app: string;
  recipient_details: string;
}

export function ResolutionWorkspace({
  resolutions,
  analyses = [],
  onResolutionsChanged,
  pendingComplaintHandoff = null,
  onConsumeComplaintHandoff,
}: ResolutionWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();

  const [selectedId, setSelectedId] = useState<string | null>(resolutions[0]?.id ?? null);
  const current = resolutions.find((r) => r.id === selectedId) ?? resolutions[0] ?? null;

  // Step 1: Transaction selection or manual entry
  const [sourceMode, setSourceMode] = useState<'session' | 'manual'>(
    analyses.length > 0 ? 'session' : 'manual',
  );
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(analyses[0]?.id ?? '');
  const [moneyLost, setMoneyLost] = useState(false);
  const [manualTx, setManualTx] = useState<ManualTxMetadata>({
    amount_inr: '',
    transaction_date: '',
    transaction_reference: '',
    payment_app: '',
    recipient_details: '',
  });

  // Step 2: What happened
  const [storyById, setStoryById] = useState<Record<string, string>>({});
  const [newStory, setNewStory] = useState('');
  const [category, setCategory] = useState<ScamCategory>('other');
  const [aiConsent, setAiConsent] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 3: Complaint email, guidance & status
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [statusEdits, setStatusEdits] = useState<Record<string, ResolutionStatus>>({});
  const [serverDraftById, setServerDraftById] = useState<Record<string, string>>({});
  const [guidanceById, setGuidanceById] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const activeStory = current ? (storyById[current.id] ?? current.incident_description) : newStory;
  const setActiveStory = (val: string) => {
    if (current) {
      setStoryById((prev) => ({ ...prev, [current.id]: val }));
    } else {
      setNewStory(val);
    }
  };

  const savedDraft = current ? (serverDraftById[current.id] ?? current.complaint_draft) : '';
  const activeDraft = current ? (draftEdits[current.id] ?? savedDraft) : '';
  const activeStatus = current ? (statusEdits[current.id] ?? current.status) : 'open';
  const statusHasUnsavedChanges = current ? activeStatus !== current.status : false;

  const {
    speechSupported,
    recording: voiceRecording,
    interimTranscript: voiceInterim,
    voiceError,
    toggleRecording: toggleVoice,
  } = useSpeechCapture({
    text: activeStory,
    onTextChange: setActiveStory,
  });

  const buildFallbackSummary = (): string => {
    if (sourceMode === 'session') {
      const chosen = analyses.find((a) => a.id === (selectedAnalysisId || analyses[0]?.id));
      if (chosen) {
        return chosen.extracted_intent.summary;
      }
    }
    const parts = [
      manualTx.payment_app ? `${manualTx.payment_app} payment` : 'Reported payment',
      manualTx.amount_inr ? `of INR ${manualTx.amount_inr}` : '',
      manualTx.recipient_details ? `to ${manualTx.recipient_details}` : '',
      manualTx.transaction_date ? `on ${manualTx.transaction_date}` : '',
      manualTx.transaction_reference ? `(Ref: ${manualTx.transaction_reference})` : '',
    ].filter(Boolean);
    return parts.join(' ');
  };

  const ensureCaseCreated = async (storyText: string): Promise<ResolutionCase> => {
    if (current) return current;
    const chosenAnalysis =
      sourceMode === 'session'
        ? analyses.find((a) => a.id === (selectedAnalysisId || analyses[0]?.id)) ?? null
        : null;
    const created = await trustApi.createResolution({
      analysis_id: chosenAnalysis?.id ?? null,
      incident_description: storyText,
    });
    setSelectedId(created.id);
    return created;
  };

  const handleGenerateEmail = async () => {
    setErrorMsg(null);
    setSavedNotice(null);

    const storyText = activeStory.trim() || buildFallbackSummary();
    if (storyText.length < 10) {
      setErrorMsg('Please describe what happened in at least 10 characters.');
      return;
    }
    if (!aiConsent) {
      setErrorMsg('Please allow AI processing first, or use Write Manually below.');
      return;
    }

    setGenerating(true);
    try {
      const selectedSessionAnalysis =
        sourceMode === 'session'
          ? analyses.find((a) => a.id === (selectedAnalysisId || analyses[0]?.id)) ?? null
          : null;
      const chosenAnalysis = current?.analysis_id
        ? analyses.find((a) => a.id === current.analysis_id) ?? null
        : selectedSessionAnalysis;

      const res = await trustApi.prepareReportEmail({
        source_type: chosenAnalysis ? 'session_analysis' : 'manual_real',
        analysis_id: current?.analysis_id ?? selectedSessionAnalysis?.id ?? null,
        reconciliation_id: current?.reconciliation_id ?? null,
        scam_category: category,
        story: storyText,
        money_lost: moneyLost,
        amount_inr:
          manualTx.amount_inr.trim() ||
          (chosenAnalysis?.user_confirmed_details?.confirmed_amount_inr !== undefined &&
          chosenAnalysis?.user_confirmed_details?.confirmed_amount_inr !== null
            ? String(chosenAnalysis.user_confirmed_details.confirmed_amount_inr)
            : chosenAnalysis?.extracted_intent.stated_amount_inr !== null &&
                chosenAnalysis?.extracted_intent.stated_amount_inr !== undefined
              ? String(chosenAnalysis.extracted_intent.stated_amount_inr)
              : null),
        transaction_date: manualTx.transaction_date.trim() || null,
        transaction_reference: manualTx.transaction_reference.trim() || null,
        payment_app: manualTx.payment_app.trim() || null,
        recipient_details:
          manualTx.recipient_details.trim() ||
          chosenAnalysis?.user_confirmed_details?.confirmed_recipient ||
          chosenAnalysis?.extracted_intent.stated_counterparty ||
          chosenAnalysis?.extracted_intent.stated_upi_id ||
          null,
        consent_ai: aiConsent,
      });

      const formattedEmail = `Subject: ${res.email_subject}\n\n${res.email_body}`;
      const targetCase = await ensureCaseCreated(storyText);
      setDraftEdits((prev) => ({ ...prev, [targetCase.id]: formattedEmail }));
      setGuidanceById((prev) => ({ ...prev, [targetCase.id]: res.official_recipient_guidance }));

      const updated = await trustApi.updateResolution(targetCase.id, {
        incident_description: storyText,
        complaint_draft: formattedEmail,
        workflow_stage: 4,
      });
      setServerDraftById((prev) => ({ ...prev, [targetCase.id]: updated.complaint_draft }));
      await onResolutionsChanged();
      setSavedNotice('Complaint email prepared below. Review and edit any details before sending.');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'Could not generate the email right now. You can write or edit your draft below.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleWriteManually = async () => {
    setErrorMsg(null);
    setSavedNotice(null);
    const storyText = activeStory.trim() || buildFallbackSummary();
    if (storyText.length < 10) {
      setErrorMsg('Please describe what happened in at least 10 characters.');
      return;
    }
    setSaving(true);
    try {
      const targetCase = await ensureCaseCreated(storyText);
      const updated = await trustApi.updateResolution(targetCase.id, {
        workflow_stage: 3,
      });
      setServerDraftById((prev) => ({ ...prev, [targetCase.id]: updated.complaint_draft }));
      await onResolutionsChanged();
      setSavedNotice('Draft ready below. Edit the complaint email and follow the reporting steps.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraftAndReview = async () => {
    if (!current || activeDraft.trim().length < 10) return;
    setSaving(true);
    setSavedNotice(null);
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
      setServerDraftById((prev) => ({ ...prev, [current.id]: updated.complaint_draft }));
      await onResolutionsChanged();
      setSavedNotice('Complaint draft saved locally.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStatus = async () => {
    if (!current) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      if (!current.draft_reviewed_at && activeDraft.trim().length >= 10) {
        await trustApi.updateResolution(current.id, {
          complaint_draft: activeDraft,
          confirm_review: true,
        });
      }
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
      setSaving(false);
    }
  };

  const handleCopyEmail = async () => {
    if (!activeDraft.trim()) return;
    try {
      await navigator.clipboard.writeText(activeDraft);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2200);
    } catch {
      setErrorMsg('Clipboard unavailable — please select and copy the draft text manually.');
    }
  };

  const handleDeleteCase = async (id: string) => {
    setSaving(true);
    setSavedNotice(null);
    try {
      await trustApi.deleteResolution(id);
      setSelectedId(null);
      await onResolutionsChanged();
      setSavedNotice('Deleted report from this session.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTrustBotDraft = async () => {
    if (!pendingComplaintHandoff) return;
    setErrorMsg(null);
    setSavedNotice(null);
    setSaving(true);
    try {
      const summaryLine =
        pendingComplaintHandoff.draft
          .split('\n')
          .find((line) => line.startsWith('- Reported Circumstances:'))
          ?.replace('- Reported Circumstances:', '')
          .trim() || 'Incident complaint draft transferred from TrustBot for review.';
      const created = await trustApi.createResolution({
        analysis_id: pendingComplaintHandoff.analysis_id,
        reconciliation_id: pendingComplaintHandoff.reconciliation_id,
        incident_description:
          summaryLine.length >= 10
            ? summaryLine
            : 'Incident complaint draft transferred from TrustBot for user review.',
        complaint_draft: pendingComplaintHandoff.draft,
      });
      setSelectedId(created.id);
      setServerDraftById((prev) => ({ ...prev, [created.id]: created.complaint_draft }));
      onConsumeComplaintHandoff?.();
      await onResolutionsChanged();
      setSavedNotice(
        'TrustBot complaint draft saved as a new editable report below. Existing reports were not overwritten.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'Unable to save the transferred TrustBot complaint draft.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={effectivelyPaused ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28 }}
      className="mx-auto w-full max-w-[980px] space-y-5 px-4 pb-12 pt-6 sm:px-6"
    >
      {/* Clean Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
            <ShieldAlert className="h-3.5 w-3.5" />
            Report Fraud
          </span>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Prepare a Fraud Complaint in 3 Simple Steps
          </h2>
        </div>

        {resolutions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {resolutions.length > 1 && (
              <select
                aria-label="Select saved report"
                value={current?.id ?? ''}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setSavedNotice(null);
                  setErrorMsg(null);
                }}
                className="rounded-xl border border-white/15 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              >
                {resolutions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {STATUS_LABELS[item.status]} — {item.incident_description.slice(0, 42)}
                  </option>
                ))}
              </select>
            )}
            {current && (
              <button
                type="button"
                onClick={() => {
                  setSelectedId('__new__');
                  setNewStory('');
                  setSavedNotice(null);
                  setErrorMsg(null);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[#00BAF2]/35 bg-[#002970]/50 px-3 py-2 text-xs font-semibold text-[#00BAF2] hover:bg-[#002970]/80"
              >
                <Plus className="h-3.5 w-3.5" />
                New Report
              </button>
            )}
          </div>
        )}
      </div>

      {/* TrustBot Non-Destructive Complaint Handoff */}
      {pendingComplaintHandoff && (
        <div
          role="region"
          aria-label="TrustBot Complaint Draft Handoff"
          className="space-y-3 rounded-2xl border border-[#00BAF2]/45 bg-[#002970]/45 p-4 text-xs text-[#F7FAFC]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#00BAF2]">
              Draft transferred from TrustBot (review before saving — nothing submitted)
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveTrustBotDraft()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                Save as New Editable Draft
              </button>
              <button
                type="button"
                onClick={() => onConsumeComplaintHandoff?.()}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-[#CBD5E1] hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
          <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-[#060D1C]/85 p-3 font-mono text-[11px] leading-relaxed text-[#CBD5E1]">
            {pendingComplaintHandoff.draft}
          </pre>
        </div>
      )}

      {/* Urgent Money-Lost Priority Notice */}
      {moneyLost && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/45 bg-red-950/55 p-4 text-xs text-red-100"
        >
          <div className="flex items-start gap-2.5">
            <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
            <p className="leading-relaxed">
              <strong className="text-white">Urgent:</strong> Call{' '}
              <strong className="text-white">1930</strong> immediately, contact your bank&apos;s
              official fraud-reporting channel, report inside the official Paytm app, and register
              at <strong className="text-white">https://cybercrime.gov.in/</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Step 1: Select Transaction or Enter Details */}
      <section data-tour="resolution-stage-1" className="trust-glass-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F7FAFC]">
            1. Select a checked transaction or enter details
          </h3>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-red-400/35 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-100">
            <input
              type="checkbox"
              checked={moneyLost}
              onChange={(e) => setMoneyLost(e.target.checked)}
              className="h-4 w-4 accent-red-500"
            />
            <span>Money has already left my account</span>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSourceMode('session')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
              sourceMode === 'session'
                ? 'border-[#00BAF2] bg-[#002970]/70 text-[#F7FAFC]'
                : 'border-white/12 bg-white/[0.03] text-[#CBD5E1]'
            }`}
          >
            Checked in this session ({analyses.length})
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('manual')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
              sourceMode === 'manual'
                ? 'border-[#00BAF2] bg-[#002970]/70 text-[#F7FAFC]'
                : 'border-white/12 bg-white/[0.03] text-[#CBD5E1]'
            }`}
          >
            Enter transaction details
          </button>
        </div>

        {sourceMode === 'session' ? (
          analyses.length === 0 ? (
            <p className="text-xs text-[#9FB0C7]">
              No checked payments in this session yet. Switch to{' '}
              <button
                type="button"
                onClick={() => setSourceMode('manual')}
                className="font-semibold text-[#00BAF2] underline"
              >
                Enter transaction details
              </button>
              .
            </p>
          ) : (
            <select
              aria-label="Select checked transaction"
              value={selectedAnalysisId || analyses[0]?.id || ''}
              onChange={(e) => setSelectedAnalysisId(e.target.value)}
              className="w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2.5 text-xs text-[#F7FAFC]"
            >
              {analyses
                .filter((a) => Boolean(a.id))
                .map((a) => (
                  <option key={a.id ?? a.created_at} value={a.id ?? ''}>
                    [Simulated / Session Check] {a.extracted_intent.summary.slice(0, 95)}
                  </option>
                ))}
            </select>
          )
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <input
              type="text"
              aria-label="Amount (INR)"
              value={manualTx.amount_inr}
              onChange={(e) => setManualTx((p) => ({ ...p, amount_inr: e.target.value }))}
              placeholder="Amount (INR)"
              className="rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B]"
            />
            <input
              type="date"
              aria-label="Transaction date"
              value={manualTx.transaction_date}
              onChange={(e) => setManualTx((p) => ({ ...p, transaction_date: e.target.value }))}
              className="rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
            />
            <input
              type="text"
              aria-label="Transaction reference"
              value={manualTx.transaction_reference}
              onChange={(e) => setManualTx((p) => ({ ...p, transaction_reference: e.target.value }))}
              placeholder="UTR / Reference (optional)"
              className="rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B]"
            />
            <input
              type="text"
              aria-label="Payment app"
              value={manualTx.payment_app}
              onChange={(e) => setManualTx((p) => ({ ...p, payment_app: e.target.value }))}
              placeholder="Payment app (e.g. Paytm)"
              className="rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B]"
            />
            <input
              type="text"
              aria-label="Recipient details"
              value={manualTx.recipient_details}
              onChange={(e) => setManualTx((p) => ({ ...p, recipient_details: e.target.value }))}
              placeholder="Recipient name or UPI ID"
              className="rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B]"
            />
          </div>
        )}
        <p className="text-[11px] text-[#9FB0C7]">
          Never enter UPI PINs, OTPs, passwords, or full banking credentials.
        </p>
      </section>

      {/* Step 2: Describe What Happened */}
      <section data-tour="resolution-stage-2" className="trust-glass-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="report-fraud-story" className="text-sm font-semibold text-[#F7FAFC]">
            2. Can you tell us how the fraud happened?
          </label>
          {speechSupported && (
            <button
              type="button"
              onClick={toggleVoice}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                voiceRecording
                  ? 'border-red-400/50 bg-red-500/20 text-red-200'
                  : 'border-[#00BAF2]/40 bg-[#002970] text-[#00BAF2] hover:bg-[#00348C]'
              }`}
            >
              {voiceRecording ? (
                <>
                  <MicOff className="h-3.5 w-3.5" /> Stop
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" /> Speak
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {SCAM_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs transition ${
                category === cat.id
                  ? 'border-[#00BAF2] bg-[#002970]/75 font-semibold text-[#F7FAFC]'
                  : 'border-white/12 bg-white/[0.03] text-[#CBD5E1] hover:border-white/25'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {voiceRecording && voiceInterim && (
          <p className="rounded-lg border border-[#00BAF2]/25 bg-[#002970]/25 px-2.5 py-1 text-[11px] italic text-[#BAE6FD]">
            {voiceInterim}
          </p>
        )}
        {voiceError && <p className="text-xs text-amber-300">{voiceError}</p>}

        <textarea
          id="report-fraud-story"
          rows={4}
          value={activeStory}
          onChange={(e) => setActiveStory(e.target.value)}
          placeholder="Tell us what happened in your own words (any language)..."
          className="w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3.5 text-xs leading-relaxed text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
        />

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E1]">
          <input
            type="checkbox"
            checked={aiConsent}
            onChange={(e) => setAiConsent(e.target.checked)}
            className="h-4 w-4 accent-[#00BAF2]"
          />
          <span>Allow AI to prepare a complaint email from these details.</span>
        </label>

        {errorMsg && (
          <p role="alert" className="text-xs text-amber-200">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateEmail}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-2 text-xs font-semibold text-[#F7FAFC] hover:brightness-110 disabled:opacity-60"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>Generate Complaint Email</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleWriteManually}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC] disabled:opacity-60"
          >
            Write Manually
          </button>
        </div>
      </section>

      {/* Step 3: Complaint Email & Official Reporting Guidance */}
      <section data-tour="resolution-stage-3" className="trust-glass-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F7FAFC]">
            3. Your complaint email & official reporting steps
          </h3>
          {current && (
            <button
              type="button"
              aria-label="Delete report"
              disabled={saving}
              onClick={() => handleDeleteCase(current.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-red-400/35 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          )}
        </div>

        {current ? (
          <>
            <label className="block text-xs font-medium text-[#CBD5E1]">
              Editable Complaint Email
              <textarea
                rows={9}
                value={activeDraft}
                onChange={(e) =>
                  setDraftEdits((prev) => ({ ...prev, [current.id]: e.target.value }))
                }
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3 font-mono text-xs leading-relaxed text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyEmail}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
              >
                {copiedEmail ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy Email
                  </>
                )}
              </button>
              <a
                href={trustApi.getResolutionExportUrl(current.id)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
              >
                <Download className="h-3.5 w-3.5" />
                Download Report
              </a>
              <button
                type="button"
                disabled={saving || activeDraft.trim().length < 10}
                onClick={handleSaveDraftAndReview}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#002970] px-3.5 py-1.5 text-xs font-semibold text-[#F7FAFC] hover:bg-[#00348C] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Draft
              </button>
            </div>
          </>
        ) : (
          <p className="text-xs text-[#9FB0C7]">
            Complete Steps 1 and 2 above to generate your editable complaint email here.
          </p>
        )}

        {/* Clear Official Reporting Guidance */}
        <div
          data-tour="resolution-stage-5"
          className="space-y-2.5 rounded-xl border border-white/12 bg-[#060D1C]/80 p-4 text-xs text-[#CBD5E1]"
        >
          <p className="font-semibold text-[#F7FAFC]">How to report officially</p>
          <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
            <li>
              Call the national cyber fraud helpline at{' '}
              <strong className="text-[#F7FAFC]">1930</strong>.
            </li>
            <li>Contact the bank using its official fraud-reporting channel.</li>
            <li>
              Report the affected transaction through the official Paytm app&apos;s support or
              dispute workflow.
            </li>
            <li>
              Register a complaint at{' '}
              <strong className="text-[#F7FAFC]">https://cybercrime.gov.in/</strong>.
            </li>
            <li>Preserve transaction receipts, complaint references and relevant evidence.</li>
          </ol>
          <p className="border-t border-white/10 pt-2 text-[11px] text-[#9FB0C7]">
            <strong className="text-[#F7FAFC]">Where to send this email:</strong>{' '}
            {(current && guidanceById[current.id]) ||
              'Send only to an email address verified through your bank or payment application’s official help section or official website.'}{' '}
            Saving a draft or changing your local status does not submit an official complaint.
          </p>
        </div>

        {/* Local Case Status */}
        {current && (
          <div className="flex flex-col gap-2.5 border-t border-white/10 pt-3 sm:flex-row sm:items-end">
            <label className="flex-1 text-xs font-medium text-[#CBD5E1]">
              Local Case Status
              <select
                aria-label="Final case status"
                value={activeStatus}
                onChange={(e) =>
                  setStatusEdits((prev) => ({
                    ...prev,
                    [current.id]: e.target.value as ResolutionStatus,
                  }))
                }
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
              >
                {Object.entries(STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={saving || !statusHasUnsavedChanges}
              onClick={handleSaveStatus}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#00BAF2] px-4 py-2 text-xs font-semibold text-[#060D1C] hover:brightness-110 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save Status
            </button>
          </div>
        )}

        {savedNotice && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{savedNotice}</span>
          </p>
        )}
      </section>
    </motion.div>
  );
}
