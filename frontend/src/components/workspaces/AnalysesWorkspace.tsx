import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSearch,
  Image as ImageIcon,
  Link2,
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
import { ANALYSIS_SAMPLE_SCENARIOS } from '../../data/demoScenarios';
import { ApiError, trustApi } from '../../lib/api';
import type {
  AnalysisRecord,
  AssessmentState,
  ChannelType,
  InputMode,
  IntendedDirection,
  LanguageCode,
  ProposedFlowType,
  ResponseLanguage,
  SessionStatus,
} from '../../types/trust';
import { IntelligenceCoreAnimation, type CorePhase } from '../IntelligenceCoreAnimation';

interface AnalysesWorkspaceProps {
  analyses: AnalysisRecord[];
  session: SessionStatus | null;
  prefillText?: string | null;
  onAnalysisCreated: (record: AnalysisRecord) => Promise<void>;
  onAnalysisDeleted: (id: string) => Promise<void>;
  onSendToFirewall: (record: AnalysisRecord) => void;
  onInspectEvidence: (record: AnalysisRecord) => void;
}

const ASSESSMENT_BADGE: Record<AssessmentState, { label: string; cls: string }> = {
  significant_discrepancy: {
    label: 'Significant Discrepancy',
    cls: 'border-red-500/45 bg-red-500/15 text-red-200',
  },
  verification_recommended: {
    label: 'Verification Recommended',
    cls: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  },
  insufficient_information: {
    label: 'Insufficient Information',
    cls: 'border-amber-300/35 bg-amber-400/12 text-amber-100',
  },
  no_discrepancy_detected: {
    label: 'No Discrepancy Detected',
    cls: 'border-[#00BAF2]/40 bg-[#00BAF2]/12 text-[#00BAF2]',
  },
};

interface SpeechRecInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecInstance;
    webkitSpeechRecognition?: new () => SpeechRecInstance;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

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
  const [inputMode, setInputMode] = useState<InputMode>('text');
  const [text, setText] = useState(() => prefillText ?? '');
  const [channel, setChannel] = useState<ChannelType>('text');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [responseLanguage, setResponseLanguage] = useState<ResponseLanguage>('auto');
  const [consentAi, setConsentAi] = useState(true);
  const [consentPersist, setConsentPersist] = useState(true);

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

  // Voice mode state
  const speechSupported = getSpeechRecognitionCtor() !== null;
  const [recording, setRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceConfirmed, setVoiceConfirmed] = useState(false);
  const recognitionRef = useRef<SpeechRecInstance | null>(null);

  // Optional Proposed UPI Transaction
  const [includeTx, setIncludeTx] = useState(false);
  const [proposedFlow, setProposedFlow] = useState<ProposedFlowType>('collect_request');
  const [proposedAmount, setProposedAmount] = useState('');
  const [proposedRecipient, setProposedRecipient] = useState('');
  const [proposedUpi, setProposedUpi] = useState('');
  const [proposedNote, setProposedNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [observedStage, setObservedStage] = useState('Ready to inspect message, screenshot, or context.');
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    retryable: boolean;
  } | null>(null);
  const [activeResult, setActiveResult] = useState<AnalysisRecord | null>(analyses[0] ?? null);
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
      recognitionRef.current?.stop();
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

  const toggleVoiceRecording = () => {
    setVoiceError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError('Browser speech recognition is unavailable here. Type or paste your spoken note below.');
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = language === 'hi' ? 'hi-IN' : language === 'kn' ? 'kn-IN' : 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          parts.push(event.results[i][0].transcript);
        }
        setText(parts.join(' '));
      };
      rec.onerror = (ev) => {
        setVoiceError(`Speech capture error (${ev.error}). You can edit text directly below.`);
        setRecording(false);
      };
      rec.onend = () => setRecording(false);
      recognitionRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setVoiceError('Microphone permission was declined or unavailable.');
      setRecording(false);
    }
  };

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

  const runAnalysis = async () => {
    setErrorState(null);
    const effectiveText = buildEffectiveText();

    if (!consentAi) {
      setErrorState({
        code: 'CONSENT_REQUIRED',
        message: 'Please confirm AI analysis consent before submitting evidence.',
        retryable: false,
      });
      return;
    }
    if (inputMode === 'screenshot' && !screenshotFile && effectiveText.length < 10) {
      setErrorState({
        code: 'EVIDENCE_REQUIRED',
        message: 'Upload a synthetic/redacted screenshot or enter at least 10 characters of context.',
        retryable: false,
      });
      return;
    }
    if (inputMode === 'screenshot' && screenshotFile && !syntheticConfirmed) {
      setErrorState({
        code: 'SCREENSHOT_REDACTION_CONFIRMATION_REQUIRED',
        message:
          'Confirm that the uploaded screenshot is synthetic or manually redacted of PINs, OTPs, and real credentials.',
        retryable: false,
      });
      return;
    }
    if (inputMode === 'voice_transcript' && !voiceConfirmed) {
      setErrorState({
        code: 'TRANSCRIPT_CONFIRMATION_REQUIRED',
        message: 'Confirm your spoken transcript text before submitting it to AI analysis.',
        retryable: false,
      });
      return;
    }
    if (inputMode !== 'screenshot' && effectiveText.length < 10) {
      setErrorState({
        code: 'INPUT_TOO_SHORT',
        message: 'Please provide at least 10 characters of financial context.',
        retryable: false,
      });
      return;
    }

    const parsedAmount = proposedAmount.trim() ? Number(proposedAmount) : null;
    const proposedTx = includeTx
      ? {
          proposed_flow_type: proposedFlow,
          proposed_amount_inr:
            parsedAmount !== null && !Number.isNaN(parsedAmount) ? parsedAmount : null,
          proposed_recipient_name: proposedRecipient.trim() || null,
          proposed_upi_id: proposedUpi.trim() || null,
          proposed_note: proposedNote.trim() || null,
        }
      : null;

    setSubmitting(true);
    setObservedStage('Evidence submitted — running PII minimization and calling Gemini provider...');
    trustBot?.notifyAnalysisStarted();

    try {
      const result =
        inputMode === 'screenshot' || screenshotFile
          ? await trustApi.analyzeMultimodal({
              text: effectiveText,
              screenshot: screenshotFile,
              synthetic_screenshot_confirmed: syntheticConfirmed,
              input_mode: inputMode,
              channel,
              language,
              response_language: responseLanguage,
              consent_ai: consentAi,
              consent_persist: consentPersist,
              proposed_transaction: proposedTx,
            })
          : await trustApi.analyzeText({
              text: effectiveText,
              channel,
              input_mode: inputMode,
              language,
              response_language: responseLanguage,
              consent_ai: consentAi,
              consent_persist: consentPersist,
              proposed_transaction: proposedTx,
            });

      setObservedStage(
        `Completed validated extraction (${result.ai_model}) and deterministic assessment.`,
      );
      setActiveResult(result);
      trustBot?.notifyAnalysisCompleted(result);
      await onAnalysisCreated(result);
    } catch (err) {
      setObservedStage('Analysis paused — transparent provider error received.');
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
            Multimodal Payment Intent Intelligence Engine
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Analyze Messages, Screenshots, Voice & Financial Context
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Consent → Minimisation → Multimodal AI Extraction → Deterministic Firewall →
            Explainable Assessment.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0B152A]/80 px-3.5 py-2 text-xs text-[#9FB0C7]">
          AI Provider:{' '}
          <span className="font-semibold text-[#F7FAFC]">
            {session?.ai_configured ? `${session.ai_model} (Configured)` : 'Not Configured'}
          </span>
        </div>
      </div>

      {/* Live Intelligence Core Region */}
      <IntelligenceCoreAnimation
        phase={corePhase}
        observedStage={observedStage}
        detectedLanguage={activeResult?.detected_language ?? activeResult?.extracted_intent.detected_language}
        latencyMs={activeResult?.ai_latency_ms}
        assessmentState={activeResult?.assessment_state ?? undefined}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* INPUT REGION */}
        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#F7FAFC]">1. Input Region</h3>
            <span className="text-[11px] text-[#9FB0C7]">Never enter real UPI PINs or OTPs</span>
          </div>

          {/* 4 Input Mode Switcher */}
          <div className="mt-3.5 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#060D1C]/80 p-1 sm:grid-cols-4">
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
                }}
                className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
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

          {/* Sample Test Scenarios */}
          {inputMode === 'text' && (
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
          )}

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
                    dragOver
                      ? 'border-[#00BAF2] bg-[#002970]/40'
                      : 'border-white/15 bg-[#060D1C]/65'
                  }`}
                >
                  {!screenshotPreview ? (
                    <label className="flex cursor-pointer flex-col items-center gap-2 py-2">
                      <Upload className="h-6 w-6 text-[#00BAF2]" />
                      <span className="text-xs font-medium text-[#F7FAFC]">
                        Drop synthetic/redacted screenshot (PNG, JPEG, WebP up to 4 MB)
                      </span>
                      <span className="text-[11px] text-[#9FB0C7]">or click to browse</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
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

                {screenshotFile && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                    <input
                      type="checkbox"
                      checked={syntheticConfirmed}
                      onChange={(e) => setSyntheticConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
                    />
                    <span>
                      I confirm this screenshot is synthetic or manually redacted of real UPI PINs,
                      OTPs, bank numbers, and private personal credentials.
                    </span>
                  </label>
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
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#F7FAFC]">
                      {speechSupported
                        ? 'Browser Speech Capture (Explicit Mic Permission Required)'
                        : 'Text Transcript Fallback (Speech API unavailable in this browser)'}
                    </p>
                    <p className="text-[11px] text-[#9FB0C7]">
                      Review and confirm your spoken context below before running AI analysis.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    disabled={!speechSupported}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 font-semibold transition ${
                      recording
                        ? 'bg-red-500/25 text-red-200 border border-red-400/50'
                        : 'bg-[#002970] text-[#00BAF2] border border-[#00BAF2]/40 disabled:opacity-45'
                    }`}
                  >
                    {recording ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    {recording ? 'Stop' : 'Record'}
                  </button>
                </div>
                {voiceError && <p className="text-amber-300">{voiceError}</p>}
                <label className="flex cursor-pointer items-center gap-2 pt-1 text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={voiceConfirmed}
                    onChange={(e) => setVoiceConfirmed(e.target.checked)}
                    className="h-4 w-4 accent-[#00BAF2]"
                  />
                  <span>I confirm this transcribed context is accurate and ready for AI review.</span>
                </label>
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
                <label className="text-xs text-[#CBD5E1]">
                  Expected Amount (INR)
                  <input
                    type="number"
                    min="0"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder="e.g. 2500"
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Expected Direction
                  <select
                    value={manualDirection}
                    onChange={(e) => setManualDirection(e.target.value as IntendedDirection)}
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                  >
                    <option value="incoming">Incoming (Receive Funds)</option>
                    <option value="outgoing">Outgoing (Send Funds)</option>
                    <option value="none">No Money Movement (KYC/Check)</option>
                  </select>
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Recipient Display Name
                  <input
                    type="text"
                    value={manualRecipient}
                    onChange={(e) => setManualRecipient(e.target.value)}
                    placeholder="e.g. Marketplace Buyer"
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Intended Financial Purpose
                  <input
                    type="text"
                    value={manualPurpose}
                    onChange={(e) => setManualPurpose(e.target.value)}
                    placeholder="e.g. Refund for returned item"
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1] sm:col-span-2">
                  Optional Contextual Notes
                  <textarea
                    rows={3}
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="Describe any urgency, caller claims, or link/QR context..."
                    className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] p-3 text-xs text-[#F7FAFC]"
                  />
                </label>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Language & Channel Selectors */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-[#CBD5E1]">
              Context Channel
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ChannelType)}
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/80 px-2.5 py-2 text-xs text-[#F7FAFC]"
              >
                <option value="text">SMS / Message</option>
                <option value="conversation">Chat / Call</option>
                <option value="context">Payment Context</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[#CBD5E1]">
              Input Language
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/80 px-2.5 py-2 text-xs text-[#F7FAFC]"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[#CBD5E1]">
              Response Language
              <select
                value={responseLanguage}
                onChange={(e) => setResponseLanguage(e.target.value as ResponseLanguage)}
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/80 px-2.5 py-2 text-xs text-[#F7FAFC]"
              >
                <option value="auto">Auto / Accessible English</option>
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
              </select>
            </label>
          </div>

          {/* Primary Context Textarea (for text, screenshot notes, and voice transcript) */}
          {inputMode !== 'manual' && (
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <label htmlFor="analysis-context-input" className="text-xs font-medium text-[#CBD5E1]">
                  {inputMode === 'screenshot'
                    ? 'Optional Notes Alongside Screenshot'
                    : inputMode === 'voice_transcript'
                      ? 'Spoken Payment Transcript (Editable)'
                      : 'Message, Conversation, or Scenario Description'}
                </label>
                <span className="tabular-nums text-[11px] text-[#9FB0C7]">{text.length} / 8000</span>
              </div>
              <textarea
                id="analysis-context-input"
                rows={4}
                value={text}
                maxLength={8000}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste a suspicious payment message, chat conversation, or context..."
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C]/85 p-3.5 text-sm leading-relaxed text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
              />
            </div>
          )}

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
                    placeholder="e.g. Vikram S."
                    className="mt-1 w-full rounded-lg border border-white/12 bg-[#060D1C] px-2.5 py-2 text-xs text-[#F7FAFC]"
                  />
                </label>
                <label className="text-xs text-[#CBD5E1]">
                  Proposed UPI ID
                  <input
                    type="text"
                    value={proposedUpi}
                    onChange={(e) => setProposedUpi(e.target.value)}
                    placeholder="e.g. vikram@okaxis"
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
          <div className="mt-4 space-y-2 text-xs text-[#CBD5E1]">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={consentAi}
                onChange={(e) => setConsentAi(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#00BAF2]"
              />
              <span>
                I consent to external AI processing of minimized evidence (never submit real UPI
                PINs or OTPs).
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

        {/* ASSESSMENT REGION: CUSTOMER INTENT vs PROPOSED TRANSACTION */}
        <div className="trust-glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
            <h3 className="text-base font-semibold text-[#F7FAFC]">2. Assessment Region</h3>
            {activeResult && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                  ASSESSMENT_BADGE[activeAssessmentState].cls
                }`}
              >
                {ASSESSMENT_BADGE[activeAssessmentState].label}
              </span>
            )}
          </div>

          {!activeResult ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center text-center text-sm text-[#9FB0C7]">
              <FileSearch className="mb-3 h-9 w-9 text-[#00BAF2]/60" />
              <p className="font-medium text-[#F7FAFC]">No assessment selected yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#9FB0C7]">
                Submit a message, synthetic screenshot, voice transcript, or manual context to see
                CUSTOMER INTENT vs PROPOSED TRANSACTION comparison and verification guidance.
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
              {/* Provider & Pipeline Telemetry */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[#CBD5E1]">
                  {activeResult.ai_provider} / {activeResult.ai_model} • {activeResult.ai_latency_ms}ms
                </span>
                {activeResult.token_usage?.total_tokens && (
                  <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[#CBD5E1]">
                    Tokens: {activeResult.token_usage.total_tokens}
                  </span>
                )}
                {activeResult.has_image && (
                  <span className="rounded-lg border border-[#00BAF2]/35 bg-[#00BAF2]/12 px-2.5 py-1 text-[#00BAF2]">
                    Screenshot Decoded ({activeResult.image_mime_type})
                  </span>
                )}
                {activeResult.redaction_applied && (
                  <span className="rounded-lg border border-[#00BAF2]/35 bg-[#00BAF2]/12 px-2.5 py-1 text-[#00BAF2]">
                    Redacted: {activeResult.redacted_fields.join(', ')}
                  </span>
                )}
              </div>

              {/* Distinctive CUSTOMER INTENT vs PROPOSED TRANSACTION Comparison */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#00BAF2]/35 bg-[#060D1C]/80 p-3.5 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-[#00BAF2]">
                    Customer Intent
                  </p>
                  <p className="mt-1.5 font-semibold text-[#F7FAFC]">
                    {activeResult.extracted_intent.expected_outcome ??
                      activeResult.extracted_intent.claimed_purpose}
                  </p>
                  <div className="mt-2 space-y-1 text-[#CBD5E1]">
                    <p>
                      Expected Flow:{' '}
                      <strong className="capitalize">
                        {activeResult.extracted_intent.intended_direction}
                      </strong>
                    </p>
                    <p>
                      Stated Amount:{' '}
                      <strong className="tabular-nums">
                        {activeResult.extracted_intent.stated_amount_inr !== null
                          ? `INR ${activeResult.extracted_intent.stated_amount_inr.toLocaleString('en-IN')}`
                          : 'Unstated'}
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
                    Proposed Transaction
                  </p>
                  {activeResult.reconciliation ? (
                    <div className="mt-1.5 space-y-1 text-[#CBD5E1]">
                      <p className="font-semibold uppercase text-[#F7FAFC]">
                        {activeResult.reconciliation.proposed_flow_type.replace(/_/g, ' ')}
                      </p>
                      <p>
                        Amount:{' '}
                        <strong className="tabular-nums">
                          {activeResult.reconciliation.proposed_amount_inr !== null
                            ? `INR ${activeResult.reconciliation.proposed_amount_inr.toLocaleString('en-IN')}`
                            : 'Unstated'}
                        </strong>
                      </p>
                      <p className="truncate font-mono text-[11px]">
                        {activeResult.reconciliation.proposed_upi_id ?? 'No UPI handle'}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[#9FB0C7]">
                      No simulated UPI prompt attached yet. Send this analysis to Intent Firewall to
                      test against a simulated prompt.
                    </p>
                  )}
                </div>
              </div>

              {/* Explainable Summary */}
              <div className="rounded-xl border border-white/10 bg-[#060D1C]/65 p-3.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
                  AI Assessment Summary
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F7FAFC]">
                  {activeResult.extracted_intent.summary}
                </p>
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

              {/* Missing Info & Uncertainty */}
              {(activeResult.extracted_intent.uncertainty_notes.length > 0 ||
                (activeResult.extracted_intent.missing_information?.length ?? 0) > 0) && (
                <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-100">
                  <p className="font-semibold text-amber-300">Uncertainty & Missing Information</p>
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

              {/* Detected URLs routed safely to TrustBot inspector */}
              {activeResult.detected_urls && activeResult.detected_urls.length > 0 && trustBot && (
                <div className="rounded-xl border border-[#00BAF2]/30 bg-[#002970]/25 p-3 text-xs">
                  <p className="font-semibold text-[#00BAF2]">
                    URL Detected in Submitted Evidence (Inspect Safely in TrustBot)
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {activeResult.detected_urls.map((detectedUrl) => (
                      <button
                        key={detectedUrl}
                        type="button"
                        onClick={() => trustBot.openWithPrefilledUrl(detectedUrl)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#00BAF2]/40 bg-[#060D1C] px-2.5 py-1.5 font-mono text-[11px] text-[#F7FAFC] hover:border-[#00BAF2]"
                      >
                        <Link2 className="h-3 w-3 text-[#00BAF2]" />
                        <span className="max-w-[260px] truncate">{detectedUrl}</span>
                      </button>
                    ))}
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
                  Inspect Evidence Graph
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
                      {(item.assessment_state ?? item.risk_level).replace(/_/g, ' ')}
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
