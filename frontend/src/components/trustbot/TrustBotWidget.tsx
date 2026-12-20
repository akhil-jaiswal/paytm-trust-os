import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Minus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { TRUSTBOT_STATE_LABELS, useTrustBot } from '../../context/trustBotState';
import { useOptionalProductTour } from '../tour/tourState';
import { ApiError, trustApi } from '../../lib/api';
import { useSpeechCapture } from '../../lib/useSpeechCapture';
import type { NavTab, PendingComplaintHandoff, TrustBotSafetyState } from '../../types/trust';
import { TrustBotAvatar } from './TrustBotAvatar';

interface TrustBotWidgetProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  onStartDetailedAnalysis: (prefillText: string) => void;
  selectedAnalysisId?: string | null;
  selectedReconciliationId?: string | null;
  onOpenComplaintInResolution?: (handoff: PendingComplaintHandoff) => void;
}

const COMPLAINT_DRAFT_MARKER_RE = /(?:COMPLAINT DRAFT|शिकायत ड्राफ्ट|ದೂರು ಡ್ರಾಫ್ಟ್)/i;

const LIGHT_BADGE_CLASS: Record<TrustBotSafetyState, string> = {
  cyan: 'border-[#00BAF2]/35 bg-[#E6F7FD] text-[#002970]',
  blue: 'border-[#00BAF2]/45 bg-[#E6F7FD] text-[#002970]',
  green: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-300 bg-amber-50 text-amber-800',
  red: 'border-red-300 bg-red-50 text-red-700',
  grey: 'border-[#E2E8F0] bg-[#F5F7FA] text-[#64748B]',
};

const LAUNCHER_STATUS_COLOR: Record<TrustBotSafetyState, string> = {
  cyan: 'text-[#002970]',
  blue: 'text-[#087EA4]',
  green: 'text-emerald-700',
  amber: 'text-amber-700',
  red: 'text-red-700',
  grey: 'text-[#64748B]',
};

export function TrustBotWidget({
  activeTab,
  onNavigate,
  selectedAnalysisId = null,
  selectedReconciliationId = null,
  onOpenComplaintInResolution,
}: TrustBotWidgetProps) {
  const { effectivelyPaused } = useMotionSettings();
  const productTour = useOptionalProductTour();
  const {
    safetyState,
    activity,
    setActivity,
    setSafetyOverride,
    isOpen,
    setIsOpen,
    proactiveBubble,
    dismissBubble,
    messages,
    appendMessages,
    botStatus,
    setBotStatus,
  } = useTrustBot();

  const [promptInput, setPromptInput] = useState('');
  const [consentAi, setConsentAi] = useState(false);
  const [consentHighlight, setConsentHighlight] = useState(false);
  const [busyChat, setBusyChat] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const {
    speechSupported,
    recording,
    interimTranscript,
    voiceError: voiceNote,
    toggleRecording: toggleMic,
  } = useSpeechCapture({
    text: promptInput,
    onTextChange: setPromptInput,
    onRecordingStateChange: (activeRecording) => {
      if (!busyChat) {
        setActivity(activeRecording ? 'listening' : 'idle');
      }
    },
  });

  useEffect(() => {
    let active = true;
    trustApi
      .getTrustBotStatus()
      .then((res) => {
        if (active) setBotStatus(res);
      })
      .catch(() => {
        // Non-blocking status check
      });
    return () => {
      active = false;
    };
  }, [setBotStatus]);

  useEffect(() => {
    dismissBubble();
  }, [activeTab, dismissBubble]);

  useEffect(() => {
    if (!proactiveBubble) return;
    const t = window.setTimeout(() => dismissBubble(), 6000);
    return () => window.clearTimeout(t);
  }, [proactiveBubble, dismissBubble]);

  useEffect(() => {
    if (
      isOpen &&
      messages.length > 0 &&
      typeof messagesEndRef.current?.scrollIntoView === 'function'
    ) {
      messagesEndRef.current.scrollIntoView({ behavior: effectivelyPaused ? 'auto' : 'smooth' });
    }
  }, [isOpen, messages.length, effectivelyPaused]);

  const submitChat = async (textOverride?: string) => {
    const clean = (textOverride ?? promptInput).trim();
    if (clean.length < 2) return;
    if (!consentAi) {
      setConsentHighlight(true);
      setErrorBanner('Please allow TrustBot to check your question with AI first.');
      return;
    }

    setErrorBanner(null);
    setConsentHighlight(false);
    setBusyChat(true);
    setActivity('processing');
    setSafetyOverride('blue');

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user' as const,
      content: clean,
      created_at: new Date().toISOString(),
    };
    appendMessages([userMsg]);
    if (!textOverride) setPromptInput('');

    try {
      const historyPayload = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
      const res = await trustApi.trustBotChat({
        message: clean,
        active_workspace: activeTab,
        response_language: 'auto',
        consent_ai: consentAi,
        include_session_context: true,
        history: historyPayload,
        latest_url_summary: null,
        analysis_id: selectedAnalysisId ?? null,
        reconciliation_id: selectedReconciliationId ?? null,
      });

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant' as const,
        content: res.reply,
        safety_state: res.safety_state,
        status_label: res.status_label,
        verification_steps: res.verification_steps,
        uncertainty_note: res.uncertainty_note,
        suggested_workspace: res.suggested_workspace,
        analysis_id: selectedAnalysisId ?? null,
        reconciliation_id: selectedReconciliationId ?? null,
        created_at: new Date().toISOString(),
      };
      appendMessages([assistantMsg]);
      setSafetyOverride(res.safety_state);
      setActivity('idle');
    } catch (err) {
      setActivity('idle');
      setSafetyOverride('grey');
      setErrorBanner(
        err instanceof ApiError
          ? err.message
          : 'Unable to check right now. Confirm payment details independently.',
      );
    } finally {
      setBusyChat(false);
    }
  };

  const hasTourInvitationAbove = Boolean(
    productTour?.invitation && productTour.activeTourId === null && !isOpen,
  );
  const aiAvailable = botStatus?.ai_configured ?? true;

  return (
    <div
      data-trustbot-panel="true"
      className="fixed bottom-4 right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2.5 sm:bottom-5 sm:right-5"
    >
      {/* Smart Proactive Alert Bubble (hidden during tour invitation, active tour, or inline workspaces) */}
      <AnimatePresence mode="wait">
        {!isOpen &&
          proactiveBubble &&
          activeTab !== 'analyses' &&
          activeTab !== 'intent-firewall' &&
          !(productTour?.activeTourId || productTour?.invitation) && (
            <motion.div
              key={proactiveBubble.id}
              initial={effectivelyPaused ? false : { opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.96 }}
              className="w-[min(90vw,310px)] rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-xs text-[#172B4D] shadow-[0_18px_46px_rgba(15,23,42,0.18)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-[#172B4D]">
                  <ShieldAlert className={`h-3.5 w-3.5 ${LAUNCHER_STATUS_COLOR[proactiveBubble.state]}`} />
                  <span>{proactiveBubble.title}</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss TrustBot alert bubble"
                  onClick={dismissBubble}
                  className="rounded p-0.5 text-[#64748B] hover:text-[#172B4D]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 leading-relaxed text-[#64748B]">{proactiveBubble.message}</p>
              {proactiveBubble.targetTab && (
                <button
                  type="button"
                  onClick={() => {
                    dismissBubble();
                    onNavigate(proactiveBubble.targetTab!);
                  }}
                  className="mt-2.5 inline-flex items-center gap-1 rounded-xl bg-[#002970] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#00348C]"
                >
                  <span>{proactiveBubble.actionLabel ?? 'View Details'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </motion.div>
          )}
      </AnimatePresence>

      {/* Redesigned Minimal Light Paytm-Inspired TrustBot Chat Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.section
            aria-label="TrustBot Chat Panel"
            initial={effectivelyPaused ? false : { opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.22 }}
            className="flex h-[min(68vh,510px)] w-[min(92vw,390px)] flex-col overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white text-[#172B4D] shadow-[0_24px_64px_rgba(15,23,42,0.24)]"
          >
            {/* Header Bar: Avatar + Name + Availability dot + Subtitle + One Minimize button */}
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F5F7FA] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <TrustBotAvatar safetyState={safetyState} activity={activity} size={38} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-[#172B4D]">TrustBot</h3>
                    <span
                      aria-label={aiAvailable ? 'AI available' : 'AI unavailable'}
                      className={`h-2 w-2 rounded-full ${
                        safetyState === 'blue'
                          ? 'bg-[#00BAF2]'
                          : safetyState === 'red'
                            ? 'bg-red-500'
                            : aiAvailable
                              ? 'bg-emerald-500'
                              : 'bg-slate-400'
                      }`}
                    />
                  </div>
                  <p className="truncate text-[11px] text-[#64748B]">Your Payment Safety Guide</p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Minimize TrustBot"
                onClick={() => setIsOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#64748B] transition hover:text-[#172B4D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
              >
                <Minus className="h-4 w-4" />
              </button>
            </div>

            {errorBanner && (
              <div
                role="alert"
                className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-700"
              >
                <span>{errorBanner}</span>
                {consentAi && promptInput.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={() => void submitChat()}
                    className="shrink-0 font-semibold underline"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Welcome State OR Active Chat Thread */}
            <div className="flex-1 overflow-y-auto px-4 py-4">
              {messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <TrustBotAvatar
                    safetyState={safetyState}
                    activity={activity}
                    size={90}
                    welcoming={hasTourInvitationAbove}
                  />
                  <h4 className="mt-3 text-base font-semibold tracking-tight text-[#172B4D]">
                    TrustBot
                  </h4>
                  <p className="mt-1 text-sm text-[#64748B]">How can I help you today?</p>

                  {/* Three Compact Quick-Action Buttons */}
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        if (productTour) {
                          productTour.replayTour(activeTab);
                        }
                      }}
                      className="rounded-full border border-[#002970]/25 bg-[#F5F7FA] px-3.5 py-2 text-xs font-medium text-[#002970] transition hover:border-[#00BAF2] hover:bg-[#E6F7FD]"
                    >
                      Take a Tour
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        onNavigate('analyses');
                      }}
                      className="rounded-full border border-[#E2E8F0] bg-[#F5F7FA] px-3.5 py-2 text-xs font-medium text-[#172B4D] transition hover:border-[#00BAF2] hover:bg-[#E6F7FD]"
                    >
                      Check a Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (consentAi) {
                          void submitChat('Help me understand a warning I received.');
                        } else {
                          setIsOpen(false);
                          onNavigate('evidence');
                        }
                      }}
                      className="rounded-full border border-[#E2E8F0] bg-[#F5F7FA] px-3.5 py-2 text-xs font-medium text-[#172B4D] transition hover:border-[#00BAF2] hover:bg-[#E6F7FD]"
                    >
                      Understand a Warning
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-2xl p-3 ${
                        m.role === 'user'
                          ? 'ml-8 bg-[#002970] text-white'
                          : 'mr-4 border border-[#E2E8F0] bg-[#F5F7FA] text-[#172B4D]'
                      }`}
                    >
                      {m.role === 'assistant' && m.safety_state && (
                        <span
                          className={`mb-1.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${LIGHT_BADGE_CLASS[m.safety_state]}`}
                        >
                          {TRUSTBOT_STATE_LABELS[m.safety_state]}
                        </span>
                      )}

                      <p className="whitespace-pre-line leading-relaxed">{m.content}</p>

                      {m.role === 'assistant' &&
                        m.suggested_workspace === 'resolution' &&
                        COMPLAINT_DRAFT_MARKER_RE.test(m.content) &&
                        onOpenComplaintInResolution && (
                          <button
                            type="button"
                            onClick={() => {
                              onOpenComplaintInResolution({
                                id: m.id,
                                draft: m.content,
                                analysis_id: m.analysis_id ?? null,
                                reconciliation_id: m.reconciliation_id ?? null,
                                created_at: m.created_at,
                              });
                              setIsOpen(false);
                              onNavigate('resolution');
                            }}
                            className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-[#002970] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#00348C]"
                          >
                            <span>Open in Resolution</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}

                      {m.verification_steps && m.verification_steps.length > 0 && (
                        <ul className="mt-2 space-y-1 text-[11px] text-[#172B4D]">
                          {m.verification_steps.map((step, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#00BAF2]" />
                              <span>{step}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {m.uncertainty_note && (
                        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
                          {m.uncertainty_note}
                        </p>
                      )}
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Bottom Consent (First-use explicit opt-in) & Pill Composer */}
            <div className="border-t border-[#E2E8F0] bg-white p-3">
              {(!consentAi || messages.length === 0) && (
                <label
                  className={`mb-2 flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] transition ${
                    consentHighlight
                      ? 'border-[#00BAF2] bg-[#E6F7FD] text-[#002970]'
                      : 'border-[#E2E8F0] bg-[#F5F7FA] text-[#64748B]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={consentAi}
                    onChange={(e) => {
                      setConsentAi(e.target.checked);
                      if (e.target.checked) {
                        setErrorBanner(null);
                        setConsentHighlight(false);
                      }
                    }}
                    className="h-3.5 w-3.5 accent-[#002970]"
                  />
                  <span>Allow TrustBot to review questions with AI (never share PIN/OTP).</span>
                </label>
              )}

              {recording && interimTranscript && (
                <p className="mb-1.5 rounded-lg border border-[#00BAF2]/30 bg-[#E6F7FD] px-2.5 py-1 text-[11px] italic text-[#002970]">
                  {interimTranscript}
                </p>
              )}
              {voiceNote && <p className="mb-1.5 text-[11px] text-amber-700">{voiceNote}</p>}

              <div className="flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F5F7FA] px-2.5 py-1.5 focus-within:border-[#00BAF2]">
                {speechSupported && (
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={recording ? 'Stop voice input' : 'Speak question'}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
                      recording
                        ? 'bg-red-100 text-red-600'
                        : 'text-[#64748B] hover:bg-white hover:text-[#002970]'
                    }`}
                  >
                    {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                )}

                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !busyChat) {
                      e.preventDefault();
                      void submitChat();
                    }
                  }}
                  placeholder="Ask TrustBot..."
                  className="h-8 flex-1 bg-transparent px-1.5 text-xs text-[#172B4D] placeholder:text-[#64748B] focus:outline-none"
                />

                <button
                  type="button"
                  disabled={busyChat || promptInput.trim().length < 2}
                  onClick={() => void submitChat()}
                  aria-label="Send message to TrustBot"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#002970] text-white transition hover:bg-[#00348C] disabled:opacity-45"
                >
                  {busyChat ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Enlarged Text-Free Dark Navy Circular TrustBot Launcher */}
      <button
        type="button"
        data-tour="trustbot-launcher"
        onClick={() => {
          dismissBubble();
          setIsOpen(!isOpen);
        }}
        aria-label="Toggle TrustBot AI Financial Guardian"
        aria-expanded={isOpen}
        className={`relative flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-full border-2 bg-[radial-gradient(circle_at_32%_24%,#13284D_0%,#09162E_64%,#050C1B_100%)] p-1 ring-1 ring-inset ring-white/15 transition duration-200 hover:-translate-y-0.5 hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] sm:h-[96px] sm:w-[96px] lg:h-[112px] lg:w-[112px] ${
          safetyState === 'red'
            ? 'border-red-400/80 shadow-[0_0_26px_rgba(239,68,68,0.48),0_16px_38px_rgba(2,6,23,0.48)]'
            : safetyState === 'amber'
              ? 'border-amber-400/80 shadow-[0_0_24px_rgba(245,158,11,0.4),0_16px_38px_rgba(2,6,23,0.46)]'
              : safetyState === 'green'
                ? 'border-emerald-400/80 shadow-[0_0_24px_rgba(16,185,129,0.4),0_16px_38px_rgba(2,6,23,0.46)]'
                : safetyState === 'grey'
                  ? 'border-slate-400/60 shadow-[0_14px_34px_rgba(2,6,23,0.45)]'
                  : 'border-[#00BAF2]/70 shadow-[0_0_26px_rgba(0,186,242,0.44),0_16px_38px_rgba(2,6,23,0.48)]'
        }`}
      >
        <TrustBotAvatar
          safetyState={safetyState}
          activity={activity}
          size="fill"
          welcoming={hasTourInvitationAbove}
        />
      </button>
    </div>
  );
}
