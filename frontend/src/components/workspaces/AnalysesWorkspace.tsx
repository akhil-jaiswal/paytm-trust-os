import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  FileSearch,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { useOptionalTrustBot } from '../../context/trustBotState';
import { useOptionalProductTour } from '../tour/tourState';
import { ANALYSIS_SAMPLE_SCENARIOS } from '../../data/demoScenarios';
import { ApiError, trustApi } from '../../lib/api';
import {
  focusAndScrollToField,
  formatDirectionLabel,
  formatInrAmount,
  parsePositiveAmount,
} from '../../lib/formatters';
import { useSpeechCapture } from '../../lib/useSpeechCapture';
import {
  formatProposedFlowLabel,
  type AnalysisRecord,
  AssessmentState,
  ChannelType,
  InputMode,
  IntendedDirection,
  SessionStatus,
} from '../../types/trust';
import { IntelligenceCoreAnimation, type CorePhase } from '../IntelligenceCoreAnimation';
import { StructuredSafetyReport } from './StructuredSafetyReport';

interface AnalysesWorkspaceProps {
  analyses: AnalysisRecord[];
  session: SessionStatus | null;
  prefillText?: string | null;
  onAnalysisCreated: (record: AnalysisRecord) => Promise<void>;
  onAnalysisDeleted: (id: string) => Promise<void>;
  onSendToFirewall: (record: AnalysisRecord) => void;
  onInspectEvidence: (record: AnalysisRecord) => void;
}

const DETERMINISTIC_VERDICT_BADGE: Record<
  AssessmentState,
  { label: string; headline: string; cls: string }
> = {
  significant_discrepancy: {
    label: 'HOLD — INTENT MISMATCH',
    headline: 'Stop and check before paying.',
    cls: 'border-red-500/45 bg-red-500/15 text-red-200',
  },
  verification_recommended: {
    label: 'CAUTION — VERIFY DETAILS',
    headline: 'Check these details first.',
    cls: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  },
  insufficient_information: {
    label: 'CAUTION — INCOMPLETE DETAILS',
    headline: 'We need a bit more detail for a full check.',
    cls: 'border-amber-300/35 bg-amber-400/12 text-amber-100',
  },
  no_discrepancy_detected: {
    label: 'SAFE (LIMITED CHECK)',
    headline: 'No rule conflict detected in available checks.',
    cls: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200',
  },
};

const STANDALONE_AI_BADGE: Record<
  AssessmentState,
  { label: string; headline: string; cls: string }
> = {
  significant_discrepancy: {
    label: 'AI RISK SIGNAL: HIGH',
    headline: 'AI flagged potential manipulation — compare payment details before paying.',
    cls: 'border-red-500/45 bg-red-500/15 text-red-200',
  },
  verification_recommended: {
    label: 'AI RISK SIGNAL: REVIEW',
    headline: 'AI noticed details that need checking.',
    cls: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  },
  insufficient_information: {
    label: 'AI ASSESSMENT: UNCLEAR',
    headline: 'We need a bit more context to assess this.',
    cls: 'border-amber-300/35 bg-amber-400/12 text-amber-100',
  },
  no_discrepancy_detected: {
    label: 'AI SCREEN: NO RED FLAGS NOTED',
    headline: 'AI did not detect red flags in this text.',
    cls: 'border-[#00BAF2]/40 bg-[#00BAF2]/12 text-[#BAE6FD]',
  },
};

export function AnalysesWorkspace({
  analyses,
  session,
  prefillText,
  onAnalysisCreated,
  onAnalysisDeleted,
  onSendToFirewall,
  onInspectEvidence,
}: AnalysesWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const trustBot = useOptionalTrustBot();
  const productTour = useOptionalProductTour();
  const [inputMode, setInputMode] = useState<InputMode>('text');
  const [text, setText] = useState(() => prefillText ?? '');
  const [consentAi, setConsentAi] = useState(true);
  const [consentPersist, setConsentPersist] = useState(true);
  const [samplesOpen, setSamplesOpen] = useState(false);

  // Screenshot mode state
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [syntheticConfirmed, setSyntheticConfirmed] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Manual context fields
  const [manualAmount, setManualAmount] = useState('');
  const [manualDirection, setManualDirection] = useState<IntendedDirection>('incoming');
  const [manualRecipient, setManualRecipient] = useState('');
  const [manualPurpose, setManualPurpose] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  // Voice mode state (continuous capture with ~5s silence stop + separate interim results)
  const {
    speechSupported,
    recording,
    interimTranscript,
    voiceError,
    toggleRecording: toggleVoiceRecording,
  } = useSpeechCapture({
    text,
    onTextChange: setText,
  });

  const [submitting, setSubmitting] = useState(false);
  const [observedStage, setObservedStage] = useState('Ready when you are — paste a message, screenshot, or payment details.');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    retryable: boolean;
  } | null>(null);
  const [activeResult, setActiveResult] = useState<AnalysisRecord | null>(analyses[0] ?? null);
  const [submittedSignature, setSubmittedSignature] = useState<string | null>(null);
  const [showWhyResult, setShowWhyResult] = useState(false);
  const [showAllChecks, setShowAllChecks] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const currentInputSignature = JSON.stringify({
    inputMode,
    text: text.trim(),
    fileName: screenshotFile?.name ?? null,
    fileSize: screenshotFile?.size ?? null,
    manualAmount,
    manualDirection,
    manualRecipient,
    manualPurpose,
    manualNotes,
  });
  const isResultStale =
    Boolean(activeResult && submittedSignature !== null && submittedSignature !== currentInputSignature);

  useEffect(() => {
    return () => {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    };
  }, [screenshotPreview]);

  const handleSelectFile = (file: File | null) => {
    setErrorState(null);
    if (!file) {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
      setScreenshotFile(null);
      setScreenshotPreview(null);
      setSyntheticConfirmed(false);
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorState({
        code: 'UNSUPPORTED_IMAGE_FORMAT',
        message: 'Only PNG, JPEG, and WebP screenshots are permitted.',
        retryable: false,
      });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrorState({
        code: 'IMAGE_TOO_LARGE',
        message: 'Screenshot exceeds maximum 4 MB upload size.',
        retryable: false,
      });
      return;
    }
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    setScreenshotFile(file);
    setScreenshotPreview(URL.createObjectURL(file));
    setObservedStage(`Screenshot "${file.name}" staged for redaction check & multimodal extraction.`);
  };

  const inferredChannel: ChannelType =
    inputMode === 'voice_transcript'
      ? 'conversation'
      : inputMode === 'screenshot' || inputMode === 'manual'
        ? 'context'
        : 'text';

  const buildEffectiveText = (): string => {
    if (inputMode !== 'manual') return text.trim();
    const segments = [
      manualPurpose.trim() ? `Intended financial purpose: ${manualPurpose.trim()}.` : '',
      `Expected payment direction: ${manualDirection}.`,
      manualAmount.trim() ? `Expected amount: INR ${manualAmount.trim()}.` : '',
      manualRecipient.trim() ? `Expected recipient: ${manualRecipient.trim()}.` : '',
      manualNotes.trim() ? `Context notes: ${manualNotes.trim()}` : '',
    ].filter(Boolean);
    return segments.join(' ');
  };

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateAnalysisForm = (): boolean => {
    const errors: Record<string, string> = {};
    const order: { key: string; elementId: string }[] = [];

    const addError = (key: string, elementId: string, msg: string) => {
      errors[key] = msg;
      order.push({ key, elementId });
    };

    if (inputMode === 'screenshot') {
      if (!screenshotFile) {
        addError(
          'screenshotFile',
          'analysis-screenshot-input',
          'Please upload a redacted or synthetic payment screenshot.',
        );
      } else if (!syntheticConfirmed) {
        addError(
          'syntheticConfirmed',
          'analysis-synthetic-confirm',
          'Please confirm that the screenshot is synthetic or redacted of PINs and OTPs.',
        );
      }
    } else if (inputMode === 'manual') {
      if (!manualAmount.trim()) {
        addError(
          'manualAmount',
          'analysis-manual-amount',
          'Expected amount is required.',
        );
      } else if (parsePositiveAmount(manualAmount) === null) {
        addError(
          'manualAmount',
          'analysis-manual-amount',
          'Enter a valid positive amount greater than ₹0 (no negative values or symbols).',
        );
      }
      if (!manualDirection || manualDirection === 'unknown') {
        addError(
          'manualDirection',
          'analysis-manual-direction',
          'Please select the expected payment direction.',
        );
      }
      if (!manualRecipient.trim()) {
        addError(
          'manualRecipient',
          'analysis-manual-recipient',
          'Recipient display name is required.',
        );
      }
      if (manualPurpose.trim().length < 3) {
        addError(
          'manualPurpose',
          'analysis-manual-purpose',
          'Intended financial purpose is required (at least 3 characters).',
        );
      }
    } else {
      if (text.trim().length < 10) {
        addError(
          'text',
          'analysis-context-input',
          inputMode === 'voice_transcript'
            ? 'Please record or enter at least 10 characters of spoken payment context.'
            : 'Please enter at least 10 characters describing the message or payment scenario.',
        );
      }
    }

    if (!consentAi) {
      addError(
        'consentAi',
        'analysis-consent-ai',
        'Please confirm AI analysis consent before running the payment check.',
      );
    }

    setFieldErrors(errors);
    if (order.length > 0) {
      focusAndScrollToField(order[0].elementId);
      return false;
    }
    return true;
  };

  const runAnalysis = async () => {
    setErrorState(null);
    if (!validateAnalysisForm()) {
      return;
    }
    const effectiveText = buildEffectiveText();

    setSubmitting(true);
    setObservedStage('Checking details safely and extracting payment intent...');
    trustBot?.notifyAnalysisStarted();

    try {
      const result =
        inputMode === 'screenshot' || screenshotFile
          ? await trustApi.analyzeMultimodal({
              text: effectiveText,
              screenshot: screenshotFile,
              synthetic_screenshot_confirmed: syntheticConfirmed,
              input_mode: inputMode,
              channel: inferredChannel,
              language: 'auto',
              response_language: 'auto',
              consent_ai: consentAi,
              consent_persist: consentPersist,
              proposed_transaction: null,
            })
          : await trustApi.analyzeText({
              text: effectiveText,
              channel: inferredChannel,
              input_mode: inputMode,
              language: 'auto',
              response_language: 'auto',
              consent_ai: consentAi,
              consent_persist: consentPersist,
              proposed_transaction: null,
            });

      setObservedStage('Check complete. Review your safety result and recommended next steps.');
      setActiveResult(result);
      setSubmittedSignature(currentInputSignature);
      setShowWhyResult(false);
      setShowAllChecks(false);
      trustBot?.notifyAnalysisCompleted(result);
      await onAnalysisCreated(result);
    } catch (err) {
      setObservedStage('We could not complete this check — see details below.');
      const errMessage =
        err instanceof ApiError
          ? err.message
          : 'Unexpected error during analysis. Please retry.';
      trustBot?.notifyAnalysisFailed(errMessage);
      if (err instanceof ApiError) {
        setErrorState({ code: err.code, message: err.message, retryable: err.retryable });
      } else {
        setErrorState({
          code: 'UNEXPECTED_ERROR',
          message: errMessage,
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
      if (activeResult?.id === id) setActiveResult(null);
      await onAnalysisDeleted(id);
    } finally {
      setDeletingId(null);
    }
  };

  const corePhase: CorePhase = submitting
    ? 'processing'
    : errorState
      ? 'error'
      : activeResult
        ? 'complete'
        : screenshotFile || text.trim().length >= 10
          ? 'evidence_attached'
          : 'idle';

  const activeAssessmentState: AssessmentState =
    activeResult?.assessment_state ??
    activeResult?.extracted_intent.assessment_state ??
    (activeResult?.risk_level === 'high' ? 'significant_discrepancy' : 'verification_recommended');
  const hasDeterministicVerdict = Boolean(
    activeResult &&
      (activeResult.assessment_authority === 'deterministic_firewall' ||
        activeResult.reconciliation !== null ||
        Boolean(activeResult.verdict_label)),
  );
  const activeBadge = hasDeterministicVerdict
    ? DETERMINISTIC_VERDICT_BADGE[activeAssessmentState]
    : STANDALONE_AI_BADGE[activeAssessmentState];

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
      transition={{ duration: 0.32 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
            <Sparkles className="h-3.5 w-3.5" />
            Payment Safety Checker
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Check a Payment Before You Pay
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Paste a message, upload a screenshot or tell us what happened.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {productTour && (
            <button
              type="button"
              onClick={() => productTour.replayTour('analyses')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
            >
              <Compass className="h-3.5 w-3.5 text-[#00BAF2]" />
              <span>Page Tour</span>
            </button>
          )}
          <div className="rounded-xl border border-white/10 bg-[#0B152A]/80 px-3.5 py-2 text-xs text-[#9FB0C7]">
            AI Checker:{' '}
            <span className="font-semibold text-[#F7FAFC]">
              {session?.ai_configured ? 'Ready' : 'Not Configured'}
            </span>
          </div>
        </div>
      </div>

      {/* Live Intelligence Core Region (Payment Safety Check) */}
      <IntelligenceCoreAnimation
        phase={corePhase}
        observedStage={observedStage}
        detectedLanguage={activeResult?.detected_language ?? activeResult?.extracted_intent.detected_language}
        latencyMs={activeResult?.ai_latency_ms}
        assessmentState={activeResult?.assessment_state ?? undefined}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* INPUT REGION */}
        <div
          data-tour="analyses-input"
          className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#F7FAFC]">1. What do you want to check?</h3>
            <span className="text-[11px] font-medium text-amber-200/90">
              Never enter your UPI PIN, OTP or banking password.
            </span>
          </div>

          {/* 4 Input Mode Switcher */}
          <div
            data-tour="analyses-modes"
            className="mt-3.5 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#060D1C]/80 p-1 sm:grid-cols-4"
          >
            {(
              [
                ['text', 'Message', MessageSquare],
                ['screenshot', 'Screenshot', ImageIcon],
                ['voice_transcript', 'Voice', Mic],
                ['manual', 'Manual Context', SlidersHorizontal],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setInputMode(mode);
                  setErrorState(null);
                  setFieldErrors({});
                }}
                className={`relative z-10 flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                  inputMode === mode ? 'text-[#F7FAFC]' : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
                }`}
              >
                {inputMode === mode && (
                  <motion.span
                    layoutId="analyses-mode-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-lg bg-[#002970] shadow-sm"
                  />
                )}
                <Icon className="h-3.5 w-3.5 text-[#00BAF2]" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Collapsible Sample Test Scenarios */}
          <div className="mt-3.5">
            <button
              type="button"
              onClick={() => setSamplesOpen((v) => !v)}
              aria-expanded={samplesOpen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
            >
              <span>Try an example</span>
              {samplesOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#00BAF2]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#00BAF2]" />
              )}
            </button>
            {samplesOpen && (
              <div className="mt-2.5 flex flex-wrap gap-2 rounded-xl border border-white/10 bg-[#060D1C]/65 p-3">
                {ANALYSIS_SAMPLE_SCENARIOS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setInputMode('text');
                      setText(preset.text);
                      setErrorState(null);
                      setFieldErrors({});
                    }}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Mode-Specific Controls */}
          <AnimatePresence mode="wait">
            {inputMode === 'screenshot' && (
              <motion.div
                key="mode-screenshot"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4 space-y-3"
              >
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const file = e.dataTransfer.files?.[0] ?? null;
                    handleSelectFile(file);
                  }}
                  className={`rounded-xl border-2 border-dashed p-4 text-center transition ${
                    fieldErrors.screenshotFile
                      ? 'border-red-500/70 bg-red-950/15'
                      : dragOver
                        ? 'border-[#00BAF2] bg-[#002970]/40'
                        : 'border-white/15 bg-[#060D1C]/65'
                  }`}
                >
                  {!screenshotPreview ? (
                    <label className="flex cursor-pointer flex-col items-center gap-2 py-2">
                      <Upload className="h-6 w-6 text-[#00BAF2]" />
                      <span className="text-xs font-medium text-[#F7FAFC]">
                        Drop synthetic/redacted screenshot (PNG, JPEG, WebP up to 4 MB) <span className="text-red-400">*</span>
                      </span>
                      <span className="text-[11px] text-[#9FB0C7]">or click to browse</span>
                      <input
                        id="analysis-screenshot-input"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          clearFieldError('screenshotFile');
                          handleSelectFile(e.target.files?.[0] ?? null);
                        }}
                      />
                    </label>
                  ) : (
                    <div className="space-y-3">
                      <img
                        src={screenshotPreview}
                        alt="Uploaded payment context preview"
                        className="mx-auto max-h-48 rounded-xl border border-white/15 object-contain"
                      />
                      <div className="flex items-center justify-center gap-3 text-xs">
                        <label className="cursor-pointer rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 font-medium text-[#F7FAFC]">
                          Replace
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleSelectFile(null)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-400/35 bg-red-500/10 px-3 py-1.5 text-red-200"
                        >
                          <X className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {fieldErrors.screenshotFile && (
                  <p className="text-xs text-red-400" role="alert">
                    {fieldErrors.screenshotFile}
                  </p>
                )}

                {screenshotFile && (
                  <div>
                    <label
                      className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-xs text-amber-100 ${
                        fieldErrors.syntheticConfirmed
                          ? 'border-red-500/70 bg-red-950/20'
                          : 'border-amber-400/30 bg-amber-500/10'
                      }`}
                    >
                      <input
                        id="analysis-synthetic-confirm"
                        type="checkbox"
                        checked={syntheticConfirmed}
                        onChange={(e) => {
                          setSyntheticConfirmed(e.target.checked);
                          clearFieldError('syntheticConfirmed');
                        }}
                        className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
                      />
                      <span>
                        I confirm this screenshot is synthetic or manually redacted of real UPI PINs,
                        OTPs, bank numbers, and private personal credentials. <span className="text-red-400">*</span>
                      </span>
                    </label>
                    {fieldErrors.syntheticConfirmed && (
                      <p className="mt-1 text-xs text-red-400" role="alert">
                        {fieldErrors.syntheticConfirmed}
                      </p>
                    )}
                  </div>
                )}
              </motion.div>
            )}

            {inputMode === 'voice_transcript' && (
              <motion.div
                key="mode-voice"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4 space-y-2.5 rounded-xl border border-white/12 bg-[#060D1C]/75 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={toggleVoiceRecording}
                      disabled={!speechSupported}
                      className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 font-semibold transition ${
                        recording
                          ? 'border border-red-400/50 bg-red-500/25 text-red-200'
                          : 'border border-[#00BAF2]/40 bg-[#002970] text-[#00BAF2] hover:bg-[#00348C] disabled:opacity-45'
                      }`}
                    >
                      {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                      <span>{recording ? 'Stop Recording' : 'Speak'}</span>
                    </button>

                    {recording && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#00BAF2]">
                        {!effectivelyPaused && (
                          <span className="h-2 w-2 rounded-full bg-red-400 animate-ping" />
                        )}
                        Listening...
                      </span>
                    )}
                    {!speechSupported && !recording && (
                      <span className="text-[#9FB0C7]">
                        Speech input unavailable here — type what was said below.
                      </span>
                    )}
                  </div>
                </div>
                {recording && interimTranscript && (
                  <p className="rounded-lg border border-[#00BAF2]/25 bg-[#002970]/25 px-2.5 py-1.5 text-[11px] italic text-[#BAE6FD]">
                    {interimTranscript}
                  </p>
                )}
                {voiceError && <p className="text-amber-300">{voiceError}</p>}
              </motion.div>
            )}

            {inputMode === 'manual' && (
              <motion.div
                key="mode-manual"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                <div className="text-xs text-[#CBD5E1]">
                  <label htmlFor="analysis-manual-amount" className="block font-medium">
                    Expected Amount (INR) <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="analysis-manual-amount"
                    type="text"
                    inputMode="decimal"
                    value={manualAmount}
                    onChange={(e) => {
                      setManualAmount(e.target.value);
                      clearFieldError('manualAmount');
                    }}
                    placeholder="e.g. 2500"
                    aria-invalid={Boolean(fieldErrors.manualAmount)}
                    className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                      fieldErrors.manualAmount
                        ? 'border-red-500/75 focus:border-red-400'
                        : 'border-white/12 focus:border-[#00BAF2]'
                    }`}
                  />
                  {fieldErrors.manualAmount && (
                    <p className="mt-1 text-[11px] text-red-400" role="alert">
                      {fieldErrors.manualAmount}
                    </p>
                  )}
                </div>

                <div className="text-xs text-[#CBD5E1]">
                  <label htmlFor="analysis-manual-direction" className="block font-medium">
                    Expected Direction <span className="text-red-400">*</span>
                  </label>
                  <select
                    id="analysis-manual-direction"
                    value={manualDirection}
                    onChange={(e) => {
                      setManualDirection(e.target.value as IntendedDirection);
                      clearFieldError('manualDirection');
                    }}
                    aria-invalid={Boolean(fieldErrors.manualDirection)}
                    className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                      fieldErrors.manualDirection
                        ? 'border-red-500/75 focus:border-red-400'
                        : 'border-white/12 focus:border-[#00BAF2]'
                    }`}
                  >
                    <option value="incoming">Money received (Incoming)</option>
                    <option value="outgoing">Money sent (Outgoing)</option>
                    <option value="none">No Money Movement (KYC/Check)</option>
                  </select>
                  {fieldErrors.manualDirection && (
                    <p className="mt-1 text-[11px] text-red-400" role="alert">
                      {fieldErrors.manualDirection}
                    </p>
                  )}
                </div>

                <div className="text-xs text-[#CBD5E1]">
                  <label htmlFor="analysis-manual-recipient" className="block font-medium">
                    Recipient Display Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="analysis-manual-recipient"
                    type="text"
                    value={manualRecipient}
                    onChange={(e) => {
                      setManualRecipient(e.target.value);
                      clearFieldError('manualRecipient');
                    }}
                    placeholder="e.g. Marketplace Buyer"
                    aria-invalid={Boolean(fieldErrors.manualRecipient)}
                    className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                      fieldErrors.manualRecipient
                        ? 'border-red-500/75 focus:border-red-400'
                        : 'border-white/12 focus:border-[#00BAF2]'
                    }`}
                  />
                  {fieldErrors.manualRecipient && (
                    <p className="mt-1 text-[11px] text-red-400" role="alert">
                      {fieldErrors.manualRecipient}
                    </p>
                  )}
                </div>

                <div className="text-xs text-[#CBD5E1]">
                  <label htmlFor="analysis-manual-purpose" className="block font-medium">
                    Intended Financial Purpose <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="analysis-manual-purpose"
                    type="text"
                    value={manualPurpose}
                    onChange={(e) => {
                      setManualPurpose(e.target.value);
                      clearFieldError('manualPurpose');
                    }}
                    placeholder="e.g. Refund for returned item"
                    aria-invalid={Boolean(fieldErrors.manualPurpose)}
                    className={`mt-1 w-full rounded-xl border bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] focus:outline-none ${
                      fieldErrors.manualPurpose
                        ? 'border-red-500/75 focus:border-red-400'
                        : 'border-white/12 focus:border-[#00BAF2]'
                    }`}
                  />
                  {fieldErrors.manualPurpose && (
                    <p className="mt-1 text-[11px] text-red-400" role="alert">
                      {fieldErrors.manualPurpose}
                    </p>
                  )}
                </div>

                <label className="text-xs text-[#CBD5E1] sm:col-span-2">
                  <span>Contextual Notes <span className="text-[#94A3B8]">(Optional)</span></span>
                  <textarea
                    rows={3}
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="Describe any urgency, caller claims, or link/QR context..."
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] p-3 text-xs text-[#F7FAFC] focus:border-[#00BAF2] focus:outline-none"
                  />
                </label>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Primary Context Textarea (for text, screenshot notes, and voice transcript) */}
          {inputMode !== 'manual' && (
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <label htmlFor="analysis-context-input" className="text-xs font-medium text-[#CBD5E1]">
                  {inputMode === 'screenshot' ? (
                    <>Notes Alongside Screenshot <span className="text-[#94A3B8]">(Optional)</span></>
                  ) : inputMode === 'voice_transcript' ? (
                    <>Spoken Payment Transcript <span className="text-red-400">*</span></>
                  ) : (
                    <>Message, Conversation, or Scenario Description <span className="text-red-400">*</span></>
                  )}
                </label>
                <span className="tabular-nums text-[11px] text-[#9FB0C7]">{text.length} / 8000</span>
              </div>
              <textarea
                id="analysis-context-input"
                rows={4}
                value={text}
                maxLength={8000}
                onChange={(e) => {
                  setText(e.target.value);
                  clearFieldError('text');
                }}
                aria-invalid={Boolean(fieldErrors.text)}
                placeholder="Paste a suspicious payment message, chat conversation, or tell us what happened..."
                className={`mt-1.5 w-full rounded-xl border bg-[#060D1C]/85 p-3.5 text-sm leading-relaxed text-[#F7FAFC] placeholder:text-[#64748B] focus:outline-none ${
                  fieldErrors.text
                    ? 'border-red-500/75 focus:border-red-400'
                    : 'border-white/12 focus:border-[#00BAF2]'
                }`}
              />
              {fieldErrors.text && (
                <p className="mt-1 text-xs text-red-400" role="alert">
                  {fieldErrors.text}
                </p>
              )}
            </div>
          )}

          {/* Consent Controls */}
          <div data-tour="analyses-consent" className="mt-4 space-y-2 text-xs text-[#CBD5E1]">
            <div>
              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 transition ${
                  fieldErrors.consentAi ? 'border border-red-500/65 bg-red-950/15' : ''
                }`}
              >
                <input
                  id="analysis-consent-ai"
                  type="checkbox"
                  checked={consentAi}
                  onChange={(e) => {
                    setConsentAi(e.target.checked);
                    clearFieldError('consentAi');
                  }}
                  className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
                />
                <span>Allow AI to check this information. <span className="text-red-400">*</span></span>
              </label>
              {fieldErrors.consentAi && (
                <p className="mt-1 text-xs text-red-400" role="alert">
                  {fieldErrors.consentAi}
                </p>
              )}
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 px-1.5">
              <input
                type="checkbox"
                checked={consentPersist}
                onChange={(e) => setConsentPersist(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
              />
              <span>Save a protected summary to my history. <span className="text-[#94A3B8]">(Optional)</span></span>
            </label>
          </div>

          {errorState && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-500/40 bg-red-500/12 p-3.5 text-xs text-red-200"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <div>
                    <p className="font-semibold text-red-100">
                      UNAVAILABLE — We could not complete this check. ({errorState.code})
                    </p>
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
            data-tour="analyses-submit"
            disabled={submitting}
            onClick={runAnalysis}
            className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-5 py-3 text-sm font-semibold text-[#F7FAFC] shadow-[0_10px_28px_rgba(0,186,242,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Checking payment details safely...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Check Payment</span>
              </>
            )}
          </button>
        </div>

        {/* YOUR SAFETY RESULT (Assessment Region) */}
        <div
          data-tour="analyses-result"
          className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
            <h3 className="text-base font-semibold text-[#F7FAFC]">2. Your Safety Result</h3>
            {errorState ? (
              <span className="rounded-full border border-red-400/45 bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-red-200">
                UNAVAILABLE
              </span>
            ) : (
              activeResult && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-medium text-[#CBD5E1]">
                    {hasDeterministicVerdict
                      ? 'Deterministic Intent Firewall'
                      : 'Standalone AI Risk Assessment'}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${activeBadge.cls}`}
                  >
                    {activeBadge.label}
                  </span>
                </div>
              )
            )}
          </div>

          {errorState ? (
            <div className="mt-4 space-y-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-100">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                <div>
                  <p className="text-sm font-semibold text-[#F7FAFC]">
                    We could not complete this check.
                  </p>
                  <p className="mt-1 leading-relaxed text-red-200">{errorState.message}</p>
                  <p className="mt-2 text-[#CBD5E1]">
                    Never assume an unchecked payment is safe. Confirm the recipient independently
                    before approving any request.
                  </p>
                </div>
              </div>
              {errorState.retryable && (
                <button
                  type="button"
                  onClick={runAnalysis}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/45 bg-red-500/20 px-3.5 py-2 font-semibold text-red-100 hover:bg-red-500/30"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try Check Again
                </button>
              )}
            </div>
          ) : !activeResult ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center text-center text-sm text-[#9FB0C7]">
              <FileSearch className="mb-3 h-9 w-9 text-[#00BAF2]/60" />
              <p className="font-medium text-[#F7FAFC]">Waiting for your details</p>
              <p className="mt-1 max-w-sm text-xs text-[#9FB0C7]">
                Paste a message, upload a screenshot, or enter what happened on the left, then tap
                Check Payment to see clear warnings and recommended next steps.
              </p>
            </div>
          ) : (
            <motion.div
              key={activeResult.id ?? activeResult.ai_latency_ms}
              initial={effectivelyPaused ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="mt-4 space-y-4"
            >
              {isResultStale && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 py-2 text-xs text-amber-100"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
                  <span>
                    You changed the details on the left. Click <strong>Check Payment</strong> to
                    check your updated message.
                  </span>
                </div>
              )}

              {/* Primary Plain-Language Decision Summary */}
              <div
                className={`rounded-2xl border p-4 ${
                  activeAssessmentState === 'significant_discrepancy'
                    ? 'border-red-500/45 bg-red-500/10'
                    : activeAssessmentState === 'no_discrepancy_detected'
                      ? 'border-[#00BAF2]/40 bg-[#00BAF2]/10'
                      : 'border-amber-400/40 bg-amber-500/10'
                }`}
              >
                <p className="text-sm font-semibold text-[#F7FAFC]">
                  {activeBadge.headline}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#CBD5E1]">
                  {activeResult.extracted_intent.summary}
                </p>
                {!hasDeterministicVerdict ? (
                  <p className="mt-2 text-xs text-[#9FB0C7]">
                    This is a standalone Gemini AI risk screen — not a canonical deterministic SAFE /
                    CAUTION / HOLD verdict. Compare actual payment details in{' '}
                    <strong>Intent Firewall</strong> before paying.
                  </p>
                ) : (
                  activeAssessmentState === 'no_discrepancy_detected' && (
                    <p className="mt-2 text-xs text-[#9FB0C7]">
                      Matching details do not prove that a recipient or investment is genuine —
                      always confirm independently.
                    </p>
                  )
                )}
              </div>

              {/* Expected vs Proposed Side-by-Side Comparison */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#00BAF2]/35 bg-[#060D1C]/80 p-3.5 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-[#00BAF2]">
                    What you expected
                  </p>
                  <p className="mt-1.5 font-semibold text-[#F7FAFC]">
                    {activeResult.extracted_intent.expected_outcome ??
                      activeResult.extracted_intent.claimed_purpose}
                  </p>
                  <div className="mt-2 space-y-1 text-[#CBD5E1]">
                    <p>
                      Direction:{' '}
                      <strong>
                        {formatDirectionLabel(activeResult.extracted_intent.intended_direction)}
                      </strong>
                    </p>
                    <p>
                      Amount:{' '}
                      <strong className="tabular-nums">
                        {formatInrAmount(activeResult.extracted_intent.stated_amount_inr) ?? 'Not stated'}
                      </strong>
                    </p>
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    activeResult.reconciliation?.mismatch_detected
                      ? 'border-red-500/45 bg-red-950/20'
                      : 'border-white/15 bg-[#060D1C]/80'
                  }`}
                >
                  <p className="font-semibold uppercase tracking-wider text-[#CBD5E1]">
                    What this payment would do
                  </p>
                  {activeResult.reconciliation ? (
                    <div className="mt-1.5 space-y-1 text-[#CBD5E1]">
                      <p className="font-semibold text-[#F7FAFC]">
                        {formatProposedFlowLabel(activeResult.reconciliation.proposed_flow_type)}
                      </p>
                      <p>
                        Direction:{' '}
                        <strong>
                          {activeResult.reconciliation.proposed_flow_type !== 'unknown'
                            ? 'Money sent'
                            : 'Direction unclear'}
                        </strong>
                      </p>
                      <p>
                        Amount:{' '}
                        <strong className="tabular-nums">
                          {formatInrAmount(activeResult.reconciliation.proposed_amount_inr) ?? 'Not stated'}
                        </strong>
                      </p>
                      <p className="truncate font-mono text-[11px]">
                        {activeResult.reconciliation.proposed_upi_id ?? 'No UPI handle'}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[#9FB0C7]">
                      No payment prompt entered yet. Use Intent Firewall to compare what a payment
                      screen shows before paying.
                    </p>
                  )}
                </div>
              </div>

              {/* Structured 5-Section Safety Analysis Report */}
              <StructuredSafetyReport
                record={activeResult}
                assessmentState={activeAssessmentState}
              />

              {/* Expandable Controls: [Why this result?] [View all checks] */}
              <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => setShowWhyResult((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                >
                  <span>Why this result?</span>
                  {showWhyResult ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllChecks((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                >
                  <span>View all checks</span>
                  {showAllChecks ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
              </div>

              {showWhyResult && (
                <div className="space-y-2 rounded-xl border border-[#00BAF2]/25 bg-[#060D1C]/80 p-3.5 text-xs">
                  <p className="font-semibold text-[#00BAF2]">Parameter-by-parameter check</p>
                  <ul className="space-y-1.5 text-[#CBD5E1]">
                    <li>
                      • <strong>Expected money direction:</strong>{' '}
                      {formatDirectionLabel(activeResult.extracted_intent.intended_direction)}
                    </li>
                    {activeResult.reconciliation && (
                      <li>
                        • <strong>Requested money direction:</strong>{' '}
                        {formatProposedFlowLabel(activeResult.reconciliation.proposed_flow_type)} (
                        {activeResult.reconciliation.mismatch_detected ? 'Conflict found' : 'Aligned'})
                      </li>
                    )}
                    <li>
                      • <strong>Amount mentioned:</strong>{' '}
                      {formatInrAmount(activeResult.extracted_intent.stated_amount_inr) ?? 'Not clear'}
                      {formatInrAmount(activeResult.reconciliation?.proposed_amount_inr)
                        ? ` vs requested ${formatInrAmount(activeResult.reconciliation?.proposed_amount_inr)}`
                        : ''}
                    </li>
                    <li>
                      • <strong>Recipient details:</strong>{' '}
                      {activeResult.extracted_intent.stated_counterparty ?? 'Not verified'}
                      {activeResult.extracted_intent.stated_upi_id
                        ? ` (${activeResult.extracted_intent.stated_upi_id})`
                        : ''}
                    </li>
                    <li>
                      • <strong>Urgency / pressure:</strong>{' '}
                      {activeResult.extracted_intent.urgency_pressure_detected ? 'Detected' : 'Not detected'}
                    </li>
                    <li>
                      • <strong>Caller / brand impersonation:</strong>{' '}
                      {activeResult.extracted_intent.authority_impersonation_detected
                        ? 'Possible impersonation cue'
                        : 'Not detected'}
                    </li>
                    <li>
                      • <strong>PIN, OTP, or screen-share request:</strong>{' '}
                      {activeResult.extracted_intent.secrecy_or_screen_share_detected
                        ? 'Detected'
                        : 'Not detected'}
                    </li>
                  </ul>
                  {(activeResult.extracted_intent.missing_information?.length ?? 0) > 0 && (
                    <div className="border-t border-white/10 pt-2 text-amber-200">
                      <strong>Missing information:</strong>{' '}
                      {activeResult.extracted_intent.missing_information?.join('; ')}
                    </div>
                  )}
                </div>
              )}

              {showAllChecks && (
                <div className="space-y-2.5 rounded-xl border border-white/12 bg-[#060D1C]/80 p-3.5 text-xs">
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
                      Impersonation:{' '}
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
                      Secrecy / Remote Access:{' '}
                      {activeResult.extracted_intent.secrecy_or_screen_share_detected
                        ? 'Detected'
                        : 'None'}
                    </span>
                  </div>
                  {(activeResult.extracted_intent.uncertainty_notes.length > 0 ||
                    (activeResult.extracted_intent.missing_information?.length ?? 0) > 0) && (
                    <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 p-2.5 text-amber-100">
                      <p className="font-semibold text-amber-300">Uncertainty & Missing Info</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {[
                          ...(activeResult.extracted_intent.missing_information ?? []),
                          ...activeResult.extracted_intent.uncertainty_notes,
                        ].map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {showTechnicalDetails && (
                <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/30 p-3.5 font-mono text-[11px] text-[#9FB0C7]">
                  <p>
                    Provider: {activeResult.ai_provider} | Model: {activeResult.ai_model} | Latency:{' '}
                    {activeResult.ai_latency_ms} ms
                  </p>
                  {activeResult.token_usage?.total_tokens && (
                    <p>
                      Tokens — Input: {activeResult.token_usage.input_tokens ?? 'n/a'}, Output:{' '}
                      {activeResult.token_usage.output_tokens ?? 'n/a'}, Total:{' '}
                      {activeResult.token_usage.total_tokens}
                    </p>
                  )}
                  <p>
                    Detected Language: {activeResult.detected_language ?? activeResult.language} |
                    Assessment State: {activeResult.assessment_state ?? activeAssessmentState}
                  </p>
                  {activeResult.has_image && (
                    <p>
                      Screenshot Decoded: {activeResult.image_mime_type} (sha256:{' '}
                      {activeResult.image_sha256})
                    </p>
                  )}
                  {activeResult.redaction_applied && (
                    <p>Sensitive tokens redacted: {activeResult.redacted_fields.join(', ')}</p>
                  )}
                </div>
              )}

              <div data-tour="analyses-details" className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onSendToFirewall(activeResult)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#00BAF2]/40 bg-[#002970]/55 px-3.5 py-2 text-xs font-semibold text-[#00BAF2] transition hover:bg-[#002970]/85"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Compare in Intent Firewall
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onInspectEvidence(activeResult)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#F7FAFC] hover:border-white/30"
                >
                  See Why Warning Appeared
                </button>
                {activeResult.id && (
                  <a
                    href={trustApi.getAnalysisExportUrl(activeResult.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Redacted Summary
                  </a>
                )}
              </div>
            </motion.div>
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
                    <span className="rounded-full border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10px] uppercase text-[#00BAF2]">
                      {item.verdict_label
                        ? `Firewall: ${item.verdict_label}`
                        : `AI Check: ${(item.assessment_state ?? item.risk_level).replace(/_/g, ' ')}`}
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
                    onClick={() => {
                      setErrorState(null);
                      setSubmittedSignature(null);
                      setActiveResult(item);
                    }}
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
