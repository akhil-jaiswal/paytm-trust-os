import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Mic,
  MicOff,
  PhoneCall,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { ApiError, trustApi } from '../../lib/api';
import {
  focusAndScrollToField,
  formatDirectionLabel,
  formatInrAmount,
  parsePositiveAmount,
} from '../../lib/formatters';
import { useSpeechCapture } from '../../lib/useSpeechCapture';
import type {
  AnalysisRecord,
  PendingComplaintHandoff,
  ReportEmailPrepareResponse,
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
  direction: 'outgoing' | 'incoming';
  transaction_date: string;
  transaction_reference: string;
  payment_app: string;
  recipient_details: string;
}

const ACTION_REQUESTED_TEXT =
  'Please investigate this transaction, flag the counterparty account if suspicious activity is confirmed, and advise on any possible hold or reversal steps. Kindly share a complaint reference number for my records.';

function parseEmailDraftParts(raw: string): { subject: string; body: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { subject: '', body: '' };
  const lines = trimmed.split('\n');
  const firstLine = lines[0]?.trim() ?? '';
  if (firstLine.toLowerCase().startsWith('subject:')) {
    const subject = firstLine.slice('subject:'.length).trim();
    const body = lines.slice(1).join('\n').trimStart();
    return { subject, body };
  }
  return { subject: 'Payment Dispute / Fraud Incident Report', body: trimmed };
}

function buildGmailComposeUrl(params: {
  recipient?: string;
  subject: string;
  body: string;
}): string {
  const query = new URLSearchParams();
  query.set('view', 'cm');
  query.set('fs', '1');
  const cleanRecipient = (params.recipient ?? '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient)) {
    query.set('to', cleanRecipient);
  }
  query.set('su', params.subject.trim());
  query.set('body', params.body.trim());
  return `https://mail.google.com/mail/?${query.toString()}`;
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
    direction: 'outgoing',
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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Step 3: Complaint email, guidance & status
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [statusEdits, setStatusEdits] = useState<Record<string, ResolutionStatus>>({});
  const [serverDraftById, setServerDraftById] = useState<Record<string, string>>({});
  const [guidanceById, setGuidanceById] = useState<Record<string, string>>({});
  const [emailMetaById, setEmailMetaById] = useState<Record<string, ReportEmailPrepareResponse>>({});
  const [additionalContextById, setAdditionalContextById] = useState<Record<string, string>>({});
  const [recipientEmailById, setRecipientEmailById] = useState<Record<string, string>>({});
  const [senderNameById, setSenderNameById] = useState<Record<string, string>>({});
  const [copiedTarget, setCopiedTarget] = useState<'email' | 'subject' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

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
  const parsedEmail = parseEmailDraftParts(activeDraft);
  const activeRecipientEmail = current ? (recipientEmailById[current.id] ?? '') : '';
  const activeSenderName = current ? (senderNameById[current.id] ?? '') : '';
  const activeEmailMeta = current ? (emailMetaById[current.id] ?? null) : null;
  const activeAdditionalContext = current ? (additionalContextById[current.id] ?? '') : '';
  const activeStatus = current ? (statusEdits[current.id] ?? current.status) : 'open';
  const statusHasUnsavedChanges = current ? activeStatus !== current.status : false;

  const updateEmailSubjectAndBody = (caseId: string, nextSubject: string, nextBody: string) => {
    const combined = nextSubject.trim()
      ? `Subject: ${nextSubject}\n\n${nextBody}`
      : nextBody;
    setDraftEdits((prev) => ({ ...prev, [caseId]: combined }));
  };

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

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

  const buildStructuredEmailDraft = (storyText: string, senderName: string): string => {
    const selectedSessionAnalysis =
      sourceMode === 'session'
        ? analyses.find((a) => a.id === (selectedAnalysisId || analyses[0]?.id)) ?? null
        : null;
    const formattedAmt =
      sourceMode === 'manual'
        ? formatInrAmount(manualTx.amount_inr)
        : formatInrAmount(
            selectedSessionAnalysis?.user_confirmed_details?.confirmed_amount_inr ??
              selectedSessionAnalysis?.extracted_intent.stated_amount_inr,
          );
    const direction =
      sourceMode === 'manual'
        ? formatDirectionLabel(manualTx.direction)
        : formatDirectionLabel(
            selectedSessionAnalysis?.user_confirmed_details?.confirmed_direction ??
              selectedSessionAnalysis?.extracted_intent.intended_direction,
          );

    const detailLines = [
      manualTx.transaction_date ? `- Date of Incident: ${manualTx.transaction_date}` : null,
      manualTx.transaction_reference.trim()
        ? `- Transaction ID / UTR Number: ${manualTx.transaction_reference.trim()}`
        : null,
      manualTx.payment_app.trim() ? `- Payment Application: ${manualTx.payment_app.trim()}` : null,
      formattedAmt ? `- Amount Involved: ${formattedAmt} (${direction})` : null,
      manualTx.recipient_details.trim()
        ? `- Counterparty / Recipient: ${manualTx.recipient_details.trim()}`
        : selectedSessionAnalysis?.extracted_intent.stated_counterparty
          ? `- Counterparty / Recipient: ${selectedSessionAnalysis.extracted_intent.stated_counterparty}`
          : null,
    ].filter(Boolean);

    const subject =
      category === 'accidental_transfer'
        ? 'Request for Assistance: Inadvertent UPI / Payment Transfer'
        : 'Formal Complaint: Suspicious Payment Activity & Dispute Request';

    const sections = [
      `Subject: ${subject}`,
      '',
      'Dear Fraud & Dispute Resolution Team,',
      '',
      'I am writing to formally report a payment incident and request an urgent review of the transaction details below.',
      ...(detailLines.length > 0 ? ['', 'Transaction Details:', ...detailLines] : []),
      '',
      'Description of Suspicious Activity:',
      storyText,
      '',
      'Action Requested:',
      ACTION_REQUESTED_TEXT,
      '',
      'Sincerely,',
      senderName.trim() || 'Account Holder',
    ];
    return sections.join('\n');
  };

  const validateResolutionForm = (requireAiConsent: boolean): boolean => {
    const errors: Record<string, string> = {};
    const order: { key: string; elementId: string }[] = [];
    const addError = (key: string, elementId: string, msg: string) => {
      errors[key] = msg;
      order.push({ key, elementId });
    };

    if (sourceMode === 'manual' && manualTx.amount_inr.trim()) {
      if (parsePositiveAmount(manualTx.amount_inr) === null) {
        addError(
          'amount_inr',
          'res-manual-amount',
          'Enter a valid positive amount greater than ₹0 (no negative values or symbols).',
        );
      }
    }

    const storyText = activeStory.trim();
    if (storyText.length < 10) {
      addError(
        'story',
        'report-fraud-story',
        'Please describe what happened in at least 10 characters.',
      );
    }

    if (requireAiConsent && !aiConsent) {
      addError(
        'aiConsent',
        'res-ai-consent',
        'Please allow AI processing to generate the email, or use Write Manually.',
      );
    }

    setFieldErrors(errors);
    if (order.length > 0) {
      focusAndScrollToField(order[0].elementId);
      return false;
    }
    return true;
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

  const handleGenerateEmail = async (overrideExtraContext?: string) => {
    setErrorMsg(null);
    setSavedNotice(null);

    if (!validateResolutionForm(true)) {
      return;
    }
    const storyText = activeStory.trim();
    const extraCtx = (overrideExtraContext ?? activeAdditionalContext).trim();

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
        sender_name: activeSenderName.trim() || null,
        additional_context: extraCtx || null,
        consent_ai: aiConsent,
      });

      const formattedEmail = `Subject: ${res.email_subject}\n\n${res.email_body}`;
      const targetCase = await ensureCaseCreated(storyText);
      setDraftEdits((prev) => ({ ...prev, [targetCase.id]: formattedEmail }));
      setGuidanceById((prev) => ({ ...prev, [targetCase.id]: res.official_recipient_guidance }));
      setEmailMetaById((prev) => ({ ...prev, [targetCase.id]: res }));

      const updated = await trustApi.updateResolution(targetCase.id, {
        incident_description: storyText,
        complaint_draft: formattedEmail,
        workflow_stage: 4,
      });
      setServerDraftById((prev) => ({ ...prev, [targetCase.id]: updated.complaint_draft }));
      await onResolutionsChanged();
      setSavedNotice('Professional email and missing-information checklist ready below.');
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
    if (!validateResolutionForm(false)) {
      return;
    }
    const storyText = activeStory.trim();
    setSaving(true);
    try {
      const targetCase = await ensureCaseCreated(storyText);
      const structured = buildStructuredEmailDraft(
        storyText,
        senderNameById[targetCase.id] ?? '',
      );
      const updated = await trustApi.updateResolution(targetCase.id, {
        incident_description: storyText,
        complaint_draft: structured,
        workflow_stage: 3,
      });
      setDraftEdits((prev) => ({ ...prev, [targetCase.id]: updated.complaint_draft }));
      setServerDraftById((prev) => ({ ...prev, [targetCase.id]: updated.complaint_draft }));
      await onResolutionsChanged();
      setSavedNotice('Structured email draft ready below. Review and edit any details before opening Gmail.');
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

  const handleCopyText = async (target: 'email' | 'subject') => {
    const value =
      target === 'subject'
        ? parsedEmail.subject.trim()
        : activeDraft.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 2200);
    } catch {
      setErrorMsg('Clipboard unavailable — please select and copy the text manually.');
    }
  };

  const handleOpenGmail = () => {
    if (!parsedEmail.body.trim()) {
      setErrorMsg('Please generate or enter an email body before opening Gmail.');
      return;
    }
    const gmailUrl = buildGmailComposeUrl({
      recipient: activeRecipientEmail,
      subject: parsedEmail.subject || 'Payment Dispute / Fraud Incident Report',
      body: parsedEmail.body,
    });
    window.open(gmailUrl, '_blank', 'noopener,noreferrer');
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="text-xs text-[#CBD5E1]">
              <label htmlFor="res-manual-amount" className="block font-medium">
                Amount Involved (INR) <span className="text-[#94A3B8]">(Optional)</span>
              </label>
              <input
                id="res-manual-amount"
                type="text"
                inputMode="decimal"
                aria-label="Amount (INR)"
                value={manualTx.amount_inr}
                onChange={(e) => {
                  setManualTx((p) => ({ ...p, amount_inr: e.target.value }));
                  clearFieldError('amount_inr');
                }}
                placeholder="e.g. 2500"
                aria-invalid={Boolean(fieldErrors.amount_inr)}
                className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:outline-none ${
                  fieldErrors.amount_inr
                    ? 'border-red-500/75 focus:border-red-400'
                    : 'border-white/12 focus:border-[#00BAF2]'
                }`}
              />
              {fieldErrors.amount_inr && (
                <p className="mt-1 text-[11px] text-red-400" role="alert">
                  {fieldErrors.amount_inr}
                </p>
              )}
            </div>

            <div className="text-xs text-[#CBD5E1]">
              <label htmlFor="res-manual-direction" className="block font-medium">
                Transaction Direction <span className="text-[#94A3B8]">(Optional)</span>
              </label>
              <select
                id="res-manual-direction"
                aria-label="Transaction direction"
                value={manualTx.direction}
                onChange={(e) =>
                  setManualTx((p) => ({
                    ...p,
                    direction: e.target.value as 'outgoing' | 'incoming',
                  }))
                }
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
              >
                <option value="outgoing">Money sent (Outgoing)</option>
                <option value="incoming">Money received (Incoming)</option>
              </select>
            </div>

            <div className="text-xs text-[#CBD5E1]">
              <label htmlFor="res-manual-date" className="block font-medium">
                Date of Incident <span className="text-[#94A3B8]">(Optional)</span>
              </label>
              <input
                id="res-manual-date"
                type="date"
                aria-label="Transaction date"
                value={manualTx.transaction_date}
                onChange={(e) => {
                  setManualTx((p) => ({ ...p, transaction_date: e.target.value }));
                  clearFieldError('transaction_date');
                }}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
              />
            </div>

            <div className="text-xs text-[#CBD5E1]">
              <label htmlFor="res-manual-ref" className="block font-medium">
                Transaction ID / UTR <span className="text-[#94A3B8]">(Optional)</span>
              </label>
              <input
                id="res-manual-ref"
                type="text"
                aria-label="Transaction reference"
                value={manualTx.transaction_reference}
                onChange={(e) => setManualTx((p) => ({ ...p, transaction_reference: e.target.value }))}
                placeholder="e.g. 412345678901"
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
              />
            </div>

            <div className="text-xs text-[#CBD5E1]">
              <label htmlFor="res-manual-app" className="block font-medium">
                Payment Application <span className="text-[#94A3B8]">(Optional)</span>
              </label>
              <input
                id="res-manual-app"
                type="text"
                aria-label="Payment app"
                value={manualTx.payment_app}
                onChange={(e) => {
                  setManualTx((p) => ({ ...p, payment_app: e.target.value }));
                  clearFieldError('payment_app');
                }}
                placeholder="e.g. Paytm"
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
              />
            </div>

            <div className="text-xs text-[#CBD5E1]">
              <label htmlFor="res-manual-recipient" className="block font-medium">
                Counterparty / Recipient <span className="text-[#94A3B8]">(Optional)</span>
              </label>
              <input
                id="res-manual-recipient"
                type="text"
                aria-label="Recipient details"
                value={manualTx.recipient_details}
                onChange={(e) => {
                  setManualTx((p) => ({ ...p, recipient_details: e.target.value }));
                  clearFieldError('recipient_details');
                }}
                placeholder="Recipient name or UPI ID"
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
              />
            </div>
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

        <div>
          <textarea
            id="report-fraud-story"
            rows={4}
            value={activeStory}
            onChange={(e) => {
              setActiveStory(e.target.value);
              clearFieldError('story');
            }}
            aria-invalid={Boolean(fieldErrors.story)}
            placeholder="Tell us what happened in your own words (any language)..."
            className={`w-full rounded-xl border bg-[#060D1C]/85 p-3.5 text-xs leading-relaxed text-[#F7FAFC] placeholder:text-[#64748B] focus:outline-none ${
              fieldErrors.story
                ? 'border-red-500/75 focus:border-red-400'
                : 'border-white/12 focus:border-[#00BAF2]'
            }`}
          />
          {fieldErrors.story && (
            <p className="mt-1 text-xs text-red-400" role="alert">
              {fieldErrors.story}
            </p>
          )}
        </div>

        <div>
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg p-1.5 text-xs text-[#CBD5E1] ${
              fieldErrors.aiConsent ? 'border border-red-500/65 bg-red-950/15' : ''
            }`}
          >
            <input
              id="res-ai-consent"
              type="checkbox"
              checked={aiConsent}
              onChange={(e) => {
                setAiConsent(e.target.checked);
                clearFieldError('aiConsent');
              }}
              className="h-4 w-4 accent-[#00BAF2]"
            />
            <span>Allow AI to prepare a complaint email from these details.</span>
          </label>
          {fieldErrors.aiConsent && (
            <p className="mt-1 text-xs text-red-400" role="alert">
              {fieldErrors.aiConsent}
            </p>
          )}
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs text-amber-200">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerateEmail()}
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
          <div className="space-y-5">
            {/* SECTION 1: PROFESSIONAL EMAIL */}
            <div className="space-y-4 rounded-xl border border-white/12 bg-[#070B14]/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#00BAF2]">
                    Section 1 · Professional Email
                  </p>
                  <p className="mt-0.5 text-xs text-[#94A3B8]">
                    Review, edit, copy, or open in Gmail. Generating an email does not submit an
                    official complaint automatically.
                  </p>
                </div>
                {activeEmailMeta?.incident_type && (
                  <span className="rounded-full border border-[#00BAF2]/35 bg-[#002970]/60 px-2.5 py-0.5 text-[11px] font-medium text-[#BAE6FD]">
                    {activeEmailMeta.incident_type}
                  </span>
                )}
              </div>

              {activeEmailMeta?.recommended_recipient && (
                <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-[#CBD5E1]">
                  <span className="font-medium text-[#94A3B8]">Recommended Authority / Department: </span>
                  <span className="font-semibold text-[#F1F5F9]">
                    {activeEmailMeta.recommended_recipient}
                  </span>
                </div>
              )}

              {activeEmailMeta?.auto_populated_fields &&
                activeEmailMeta.auto_populated_fields.length > 0 && (
                  <div className="rounded-lg border border-[#00BAF2]/25 bg-[#002970]/25 px-3 py-2 text-xs">
                    <p className="text-[11px] font-semibold text-[#7DD3FC]">
                      Automatically retrieved from your session:
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeEmailMeta.auto_populated_fields.map((field) => (
                        <span
                          key={field}
                          className="rounded-md border border-[#00BAF2]/30 bg-[#060D1C]/70 px-2 py-0.5 text-[11px] text-[#E2E8F0]"
                        >
                          {field}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              {/* Email Metadata Fields */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="text-xs text-[#CBD5E1] sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="email-subject-input" className="block font-medium">
                      Email Subject
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('subject')}
                      disabled={!parsedEmail.subject.trim()}
                      className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/[0.03] px-2 py-0.5 text-[11px] text-[#CBD5E1] hover:border-[#00BAF2]/45 hover:text-[#F8FAFC] disabled:opacity-45"
                    >
                      {copiedTarget === 'subject' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Subject Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy Subject</span>
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    id="email-subject-input"
                    type="text"
                    value={parsedEmail.subject}
                    onChange={(e) =>
                      updateEmailSubjectAndBody(current.id, e.target.value, parsedEmail.body)
                    }
                    placeholder="Urgent Complaint Regarding Financial Cyber Fraud – Request for Investigation"
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C]/90 px-3.5 py-2.5 text-xs font-medium text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
                  />
                </div>

                <div className="text-xs text-[#CBD5E1]">
                  <label htmlFor="email-recipient-input" className="block font-medium">
                    Recipient / Official Support Email{' '}
                    <span className="text-[#94A3B8]">(Optional — verified addresses only)</span>
                  </label>
                  <input
                    id="email-recipient-input"
                    type="email"
                    value={activeRecipientEmail}
                    onChange={(e) =>
                      setRecipientEmailById((prev) => ({
                        ...prev,
                        [current.id]: e.target.value,
                      }))
                    }
                    placeholder="Leave blank if unverified (enter in Gmail)"
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C]/90 px-3.5 py-2.5 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
                  />
                </div>

                <div className="text-xs text-[#CBD5E1]">
                  <label htmlFor="email-sender-input" className="block font-medium">
                    Sender Name <span className="text-[#94A3B8]">(Optional)</span>
                  </label>
                  <input
                    id="email-sender-input"
                    type="text"
                    value={activeSenderName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setSenderNameById((prev) => ({
                        ...prev,
                        [current.id]: nextName,
                      }));
                    }}
                    placeholder="Your full legal name"
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C]/90 px-3.5 py-2.5 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
                  />
                </div>
              </div>

              {/* Structured Incident Summary (only populated fields) */}
              {(manualTx.transaction_date ||
                manualTx.transaction_reference.trim() ||
                manualTx.payment_app.trim() ||
                formatInrAmount(manualTx.amount_inr) ||
                manualTx.recipient_details.trim() ||
                activeSenderName.trim()) && (
                <div className="rounded-xl border border-white/10 bg-[#060D1C]/70 p-3.5 text-xs">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Provided Transaction Summary
                  </p>
                  <dl className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {manualTx.transaction_date && (
                      <div>
                        <dt className="text-[11px] text-[#94A3B8]">Date of Incident</dt>
                        <dd className="font-medium text-[#F1F5F9]">{manualTx.transaction_date}</dd>
                      </div>
                    )}
                    {manualTx.transaction_reference.trim() && (
                      <div>
                        <dt className="text-[11px] text-[#94A3B8]">Transaction ID / UTR Number</dt>
                        <dd className="font-mono font-medium text-[#F1F5F9]">
                          {manualTx.transaction_reference.trim()}
                        </dd>
                      </div>
                    )}
                    {manualTx.payment_app.trim() && (
                      <div>
                        <dt className="text-[11px] text-[#94A3B8]">Payment Application</dt>
                        <dd className="font-medium text-[#F1F5F9]">{manualTx.payment_app.trim()}</dd>
                      </div>
                    )}
                    {formatInrAmount(manualTx.amount_inr) && (
                      <div>
                        <dt className="text-[11px] text-[#94A3B8]">Amount Involved</dt>
                        <dd className="font-semibold tabular-nums text-[#F1F5F9]">
                          {formatInrAmount(manualTx.amount_inr)} ({formatDirectionLabel(manualTx.direction)})
                        </dd>
                      </div>
                    )}
                    {manualTx.recipient_details.trim() && (
                      <div>
                        <dt className="text-[11px] text-[#94A3B8]">Counterparty / Recipient</dt>
                        <dd className="font-medium text-[#F1F5F9]">{manualTx.recipient_details.trim()}</dd>
                      </div>
                    )}
                    {activeSenderName.trim() && (
                      <div>
                        <dt className="text-[11px] text-[#94A3B8]">Sender Name</dt>
                        <dd className="font-medium text-[#F1F5F9]">{activeSenderName.trim()}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}

              {/* Editable Email Body */}
              <label className="block text-xs font-medium text-[#CBD5E1]">
                Complete Email Body (Ready to review &amp; send — editing is optional)
                <textarea
                  id="email-body-input"
                  rows={14}
                  value={parsedEmail.body}
                  onChange={(e) =>
                    updateEmailSubjectAndBody(current.id, parsedEmail.subject, e.target.value)
                  }
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3.5 text-[13px] leading-relaxed text-[#F1F5F9] focus:border-[#00BAF2] focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenGmail}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-4 py-1.5 text-xs font-semibold text-[#F7FAFC] transition hover:brightness-110"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Send Email</span>
                  <ExternalLink className="h-3 w-3 opacity-85" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyText('email')}
                  disabled={!activeDraft.trim()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45 disabled:opacity-50"
                >
                  {copiedTarget === 'email' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Email Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Email</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={generating || !aiConsent}
                  onClick={() => void handleGenerateEmail()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
                  <span>Regenerate Email</span>
                </button>
                <a
                  href={trustApi.getResolutionExportUrl(current.id)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Report</span>
                </a>
                <button
                  type="button"
                  disabled={saving || activeDraft.trim().length < 10}
                  onClick={handleSaveDraftAndReview}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#002970] px-3.5 py-1.5 text-xs font-semibold text-[#F7FAFC] hover:bg-[#00348C] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Draft</span>
                </button>
              </div>
            </div>

            {/* SECTION 2: INFORMATION REQUIRED / MISSING DETAILS */}
            {activeEmailMeta &&
              (activeEmailMeta.information_checklist?.length ||
                activeEmailMeta.missing_information?.length > 0) && (
                <div className="space-y-3 rounded-xl border border-amber-400/25 bg-[#070B14]/70 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                    <div className="flex items-center gap-2">
                      <ClipboardList className="h-4 w-4 text-amber-300" />
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                        Section 2 · Information Required / Missing Details
                      </p>
                    </div>
                    <span className="text-[11px] text-[#94A3B8]">
                      Never share OTPs, UPI PINs, passwords, or CVVs
                    </span>
                  </div>

                  {activeEmailMeta.information_checklist &&
                  activeEmailMeta.information_checklist.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {activeEmailMeta.information_checklist.map((cat) => (
                        <div
                          key={cat.category}
                          className="space-y-2 rounded-xl border border-white/10 bg-[#060D1C]/70 p-3"
                        >
                          <p className="font-semibold text-[#F1F5F9]">{cat.category}</p>
                          {cat.provided.length > 0 && (
                            <div className="space-y-1">
                              <span className="inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
                                Provided
                              </span>
                              <ul className="list-disc space-y-0.5 pl-4 text-[#CBD5E1]">
                                {cat.provided.map((item, idx) => (
                                  <li key={idx}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {cat.missing.length > 0 && (
                            <div className="space-y-1">
                              <span className="inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                                Missing
                              </span>
                              <ul className="list-disc space-y-0.5 pl-4 text-amber-100">
                                {cat.missing.map((item, idx) => (
                                  <li key={idx}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {cat.optional_or_na.length > 0 && (
                            <div className="space-y-1">
                              <span className="inline-block rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#94A3B8]">
                                Optional / Not Applicable
                              </span>
                              <ul className="list-disc space-y-0.5 pl-4 text-[#94A3B8]">
                                {cat.optional_or_na.map((item, idx) => (
                                  <li key={idx}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <ul className="list-disc space-y-1 pl-4 text-amber-100">
                      {activeEmailMeta.missing_information.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}

                  {/* Add missing details & regenerate */}
                  <div className="space-y-2 border-t border-white/10 pt-3">
                    <label
                      htmlFor="additional-context-input"
                      className="block text-[11px] font-medium text-[#CBD5E1]"
                    >
                      Provide any missing details below and click Regenerate Email to fill placeholders
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id="additional-context-input"
                        type="text"
                        value={activeAdditionalContext}
                        onChange={(e) =>
                          setAdditionalContextById((prev) => ({
                            ...prev,
                            [current.id]: e.target.value,
                          }))
                        }
                        placeholder="e.g. Name: Meera Sharma, Age: 52, City: Pune, Maharashtra, UTR: 4123..., Bank: HDFC"
                        className="flex-1 rounded-xl border border-white/12 bg-[#060D1C]/90 px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={generating || !aiConsent}
                        onClick={() => void handleGenerateEmail(activeAdditionalContext)}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#002970] px-4 py-2 text-xs font-semibold text-[#F7FAFC] hover:bg-[#00348C] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
                        <span>Update &amp; Regenerate</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
          </div>
        ) : (
          <p className="text-xs text-[#9FB0C7]">
            Complete Steps 1 and 2 above to generate your editable complaint email here.
          </p>
        )}

        {/* SECTION 3: IMPORTANT NEXT STEPS */}
        <div
          data-tour="resolution-stage-5"
          className="space-y-2.5 rounded-xl border border-white/12 bg-[#060D1C]/80 p-4 text-xs text-[#CBD5E1]"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#00BAF2]">
            Section 3 · Important Next Steps
          </p>
          {activeEmailMeta?.important_next_steps &&
          activeEmailMeta.important_next_steps.length > 0 ? (
            <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
              {activeEmailMeta.important_next_steps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          ) : (
            <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
              <li>
                Call the national cyber fraud helpline at{' '}
                <strong className="text-[#F7FAFC]">1930</strong>.
              </li>
              <li>Contact your bank using its official fraud-reporting channel immediately.</li>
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
          )}
          <p className="border-t border-white/10 pt-2 text-[11px] text-[#9FB0C7]">
            <strong className="text-[#F7FAFC]">Important:</strong>{' '}
            {(current && guidanceById[current.id]) ||
              'Send only to an email address verified through your bank or payment application’s official help section or official website.'}{' '}
            Drafting or saving an email here does not register an official cybercrime complaint.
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
