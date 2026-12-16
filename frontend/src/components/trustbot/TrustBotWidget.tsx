import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  CheckCircle2,
  Link2,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Pause,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { TRUSTBOT_STATE_LABELS, useTrustBot } from '../../context/trustBotState';
import { ApiError, trustApi } from '../../lib/api';
import type { NavTab, ResponseLanguage, TrustBotSafetyState } from '../../types/trust';
import { TrustBotAvatar } from './TrustBotAvatar';

interface TrustBotWidgetProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  onStartDetailedAnalysis: (prefillText: string) => void;
}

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

function getSpeechCtor(): (new () => SpeechRecInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecInstance;
    webkitSpeechRecognition?: new () => SpeechRecInstance;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const STATE_BADGE_CLASS: Record<TrustBotSafetyState, string> = {
  cyan: 'border-[#00BAF2]/45 bg-[#002970]/75 text-[#00BAF2]',
  blue: 'border-sky-400/50 bg-sky-500/20 text-sky-200',
  green: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300',
  amber: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  red: 'border-red-500/55 bg-red-500/20 text-red-200',
  grey: 'border-slate-400/40 bg-slate-500/20 text-slate-300',
};

const STATE_TEXT_COLOR: Record<TrustBotSafetyState, string> = {
  cyan: 'text-[#00BAF2]',
  blue: 'text-sky-300',
  green: 'text-emerald-300',
  amber: 'text-amber-300',
  red: 'text-red-300',
  grey: 'text-slate-300',
};

const WORKSPACE_QUICK_PROMPTS: Record<NavTab, string[]> = {
  dashboard: [
    'How does Trust OS protect my payment decision?',
    'What should I check before approving a refund collect request?',
  ],
  analyses: [
    'Explain how observed facts differ from AI interpretation.',
    'Why does missing info prevent a green clearance?',
  ],
  'intent-firewall': [
    'Why is approving a Collect request unsafe for a refund?',
    'Explain the discrepancies found in my simulation.',
  ],
  evidence: [
    'What does the Evidence Relationship Map show?',
    'How do user confirmations update my record?',
  ],
  alerts: [
    'Summarise my active session alerts and next steps.',
    'Does zero alerts guarantee a payment is safe?',
  ],
  resolution: [
    'Is saving my draft here the same as filing an official complaint?',
    'What official channels handle UPI fraud in India?',
  ],
};

export function TrustBotWidget({
  activeTab,
  onNavigate,
  onStartDetailedAnalysis,
}: TrustBotWidgetProps) {
  const { effectivelyPaused, togglePaused } = useMotionSettings();
  const {
    safetyState,
    statusLabel,
    activity,
    setActivity,
    setSafetyOverride,
    isOpen,
    setIsOpen,
    isExpanded,
    setIsExpanded,
    panelTab,
    setPanelTab,
    notificationsEnabled,
    setNotificationsEnabled,
    soundMuted,
    setSoundMuted,
    proactiveBubble,
    dismissBubble,
    messages,
    appendMessages,
    clearMessages,
    urlInput,
    setUrlInput,
    latestUrlResult,
    setLatestUrlResult,
    botStatus,
    setBotStatus,
  } = useTrustBot();

  const [promptInput, setPromptInput] = useState('');
  const [urlContextInput, setUrlContextInput] = useState('');
  const [consentAi, setConsentAi] = useState(true);
  const [includeSessionContext, setIncludeSessionContext] = useState(true);
  const [responseLang, setResponseLang] = useState<ResponseLanguage>('auto');
  const [busyChat, setBusyChat] = useState(false);
  const [busyUrl, setBusyUrl] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const recRef = useRef<SpeechRecInstance | null>(null);
  const speechSupported = Boolean(getSpeechCtor());
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    let active = true;
    trustApi
      .getTrustBotStatus()
      .then((res) => {
        if (active) setBotStatus(res);
      })
      .catch(() => {
        // Non-blocking status fetch
      });
    return () => {
      active = false;
      recRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [setBotStatus]);

  const stopSpeaking = () => {
    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    setActivity('idle');
  };

  const speakText = (text: string) => {
    if (!ttsSupported || soundMuted) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = responseLang === 'hi' ? 'hi-IN' : responseLang === 'kn' ? 'kn-IN' : 'en-IN';
    utter.onstart = () => setActivity('speaking');
    utter.onend = () => setActivity('idle');
    utter.onerror = () => setActivity('idle');
    window.speechSynthesis.speak(utter);
  };

  const toggleMic = () => {
    setVoiceNote(null);
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setVoiceNote('Speech recognition is unavailable in this browser. Type your question below.');
      return;
    }
    if (recording) {
      recRef.current?.stop();
      setRecording(false);
      setActivity('idle');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = responseLang === 'hi' ? 'hi-IN' : responseLang === 'kn' ? 'kn-IN' : 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const transcript: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          transcript.push(ev.results[i][0].transcript);
        }
        setPromptInput(transcript.join(' '));
      };
      rec.onerror = (ev) => {
        setVoiceNote(`Microphone unavailable (${ev.error}). Use the text box below.`);
        setRecording(false);
        setActivity('idle');
      };
      rec.onend = () => {
        setRecording(false);
        setActivity('idle');
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
      setActivity('listening');
    } catch {
      setVoiceNote('Microphone permission denied or unavailable.');
      setRecording(false);
      setActivity('idle');
    }
  };

  const submitChat = async (textOverride?: string) => {
    const clean = (textOverride ?? promptInput).trim();
    if (clean.length < 2) return;
    if (!consentAi) {
      setErrorBanner('Please enable AI consent to ask TrustBot.');
      return;
    }

    setErrorBanner(null);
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
      const resp = await trustApi.trustBotChat({
        message: clean,
        active_workspace: activeTab,
        response_language: responseLang,
        consent_ai: consentAi,
        include_session_context: includeSessionContext,
        history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        latest_url_summary: latestUrlResult
          ? `${latestUrlResult.domain}: ${latestUrlResult.status_label} (${latestUrlResult.reputation_message})`
          : null,
      });

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant' as const,
        content: resp.reply,
        safety_state: resp.safety_state,
        suggested_workspace: resp.suggested_workspace,
        verification_steps: resp.verification_steps,
        uncertainty_note: resp.uncertainty_note,
        ai_latency_ms: resp.ai_latency_ms,
        created_at: new Date().toISOString(),
      };
      appendMessages([assistantMsg]);
      setSafetyOverride(resp.safety_state, resp.status_label);
      setActivity('idle');
    } catch (err) {
      setActivity('idle');
      setSafetyOverride('grey');
      setErrorBanner(
        err instanceof ApiError
          ? err.message
          : 'Unable to reach TrustBot AI service. Please verify backend status and retry.',
      );
    } finally {
      setBusyChat(false);
    }
  };

  const submitUrlCheck = async () => {
    const cleanUrl = urlInput.trim();
    if (cleanUrl.length < 4) return;
    if (!consentAi) {
      setErrorBanner('Please enable AI consent before checking links.');
      return;
    }

    setErrorBanner(null);
    setBusyUrl(true);
    setActivity('processing');
    setSafetyOverride('blue');

    try {
      const res = await trustApi.checkUrlSafety({
        url: cleanUrl,
        context: urlContextInput.trim() || undefined,
        consent_ai: consentAi,
        response_language: responseLang,
      });
      setLatestUrlResult(res);
      setSafetyOverride(res.safety_state, res.status_label);
      setActivity('idle');
    } catch (err) {
      setActivity('idle');
      setSafetyOverride('grey');
      setErrorBanner(
        err instanceof ApiError
          ? err.message
          : 'Link inspection failed cleanly — never assume unverified links are safe.',
      );
    } finally {
      setBusyUrl(false);
    }
  };

  return (
    <div
      data-trustbot-panel="true"
      className="fixed bottom-4 right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2.5 sm:bottom-5 sm:right-5"
    >
      {/* Smart Proactive In-App Warning Bubble */}
      <AnimatePresence mode="wait">
        {!isOpen && proactiveBubble && (
          <motion.div
            key={proactiveBubble.id}
            initial={effectivelyPaused ? false : { opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            className={`w-[300px] rounded-2xl border p-3.5 text-xs shadow-2xl backdrop-blur-xl sm:w-[330px] ${
              proactiveBubble.state === 'red'
                ? 'border-red-500/45 bg-[#1B0910]/94 text-red-100'
                : proactiveBubble.state === 'amber'
                  ? 'border-amber-400/45 bg-[#1C1407]/94 text-amber-100'
                  : 'border-[#00BAF2]/40 bg-[#08152C]/94 text-[#F7FAFC]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldAlert className={`h-3.5 w-3.5 ${STATE_TEXT_COLOR[proactiveBubble.state]}`} />
                <span>{proactiveBubble.title}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss TrustBot alert bubble"
                onClick={dismissBubble}
                className="rounded p-0.5 opacity-75 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1 leading-relaxed text-[#CBD5E1]">{proactiveBubble.message}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {proactiveBubble.targetTab && (
                <button
                  type="button"
                  onClick={() => {
                    dismissBubble();
                    onNavigate(proactiveBubble.targetTab!);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#002970] px-2.5 py-1 text-[11px] font-semibold text-[#00BAF2] hover:bg-[#00358f]"
                >
                  <span>{proactiveBubble.actionLabel ?? 'Review'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  dismissBubble();
                  setIsOpen(true);
                }}
                className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
              >
                Ask TrustBot
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expanded Contextual TrustBot Drawer */}
      <AnimatePresence>
        {isOpen && (
          <motion.section
            aria-label="TrustBot AI Financial Guardian Panel"
            initial={effectivelyPaused ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className={`flex flex-col overflow-hidden rounded-3xl border border-[#00BAF2]/40 bg-[#060E1F]/[0.98] shadow-[0_24px_64px_rgba(2,8,23,0.92)] backdrop-blur-2xl ${
              isExpanded
                ? 'h-[min(80vh,650px)] w-[min(94vw,540px)]'
                : 'h-[min(74vh,540px)] w-[min(92vw,425px)]'
            }`}
          >
            {/* Header Bar */}
            <div className="flex items-start justify-between gap-2 border-b border-white/10 bg-[#071124]/95 px-4 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div className="shrink-0">
                  <TrustBotAvatar safetyState={safetyState} activity={activity} size={40} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-[#F7FAFC]">TrustBot</h3>
                    <span
                      className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATE_BADGE_CLASS[safetyState]}`}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[#9FB0C7]">
                    Your AI Financial Guardian • {activeTab.replace('-', ' ')}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  aria-label={soundMuted ? 'Unmute TrustBot audio' : 'Mute TrustBot audio'}
                  onClick={() => {
                    if (!soundMuted) stopSpeaking();
                    setSoundMuted(!soundMuted);
                  }}
                  title={soundMuted ? 'Unmute voice/chimes' : 'Mute voice/chimes'}
                  className="rounded-lg p-1.5 text-[#9FB0C7] hover:bg-white/[0.06] hover:text-[#F7FAFC]"
                >
                  {soundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  aria-label={
                    notificationsEnabled ? 'Disable proactive alerts' : 'Enable proactive alerts'
                  }
                  onClick={() => setNotificationsEnabled(!notificationsEnabled)}
                  title="Toggle proactive safety bubbles"
                  className="rounded-lg p-1.5 text-[#9FB0C7] hover:bg-white/[0.06] hover:text-[#F7FAFC]"
                >
                  {notificationsEnabled ? (
                    <Bell className="h-3.5 w-3.5 text-[#00BAF2]" />
                  ) : (
                    <BellOff className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={effectivelyPaused ? 'Resume motion from TrustBot' : 'Pause motion from TrustBot'}
                  onClick={togglePaused}
                  title="Global motion pause/resume"
                  className="rounded-lg p-1.5 text-[#9FB0C7] hover:bg-white/[0.06] hover:text-[#F7FAFC]"
                >
                  {effectivelyPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  aria-label={isExpanded ? 'Compact TrustBot panel' : 'Expand TrustBot panel'}
                  onClick={() => setIsExpanded(!isExpanded)}
                  className="hidden rounded-lg p-1.5 text-[#9FB0C7] hover:bg-white/[0.06] hover:text-[#F7FAFC] sm:inline-flex"
                >
                  {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  aria-label="Minimise TrustBot"
                  onClick={() => setIsOpen(false)}
                  className="rounded-lg p-1.5 text-[#9FB0C7] hover:bg-white/[0.06] hover:text-[#F7FAFC]"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Close TrustBot"
                  onClick={() => {
                    stopSpeaking();
                    setIsOpen(false);
                  }}
                  className="rounded-lg p-1.5 text-[#9FB0C7] hover:bg-white/[0.06] hover:text-[#F7FAFC]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Mode Switcher + Language + Clear */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#060D1C]/80 px-4 py-2 text-xs">
              <div role="tablist" aria-label="TrustBot modes" className="inline-flex rounded-xl border border-white/10 bg-[#0B152A] p-0.5">
                <button
                  type="button"
                  role="tab"
                  aria-selected={panelTab === 'chat'}
                  onClick={() => {
                    setPanelTab('chat');
                    setErrorBanner(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    panelTab === 'chat'
                      ? 'bg-[#002970] text-[#00BAF2]'
                      : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
                  }`}
                >
                  <MessageSquare className="h-3 w-3" />
                  <span>AI Guardian</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={panelTab === 'url'}
                  onClick={() => {
                    setPanelTab('url');
                    setErrorBanner(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    panelTab === 'url'
                      ? 'bg-[#002970] text-[#00BAF2]'
                      : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
                  }`}
                >
                  <Link2 className="h-3 w-3" />
                  <span>Check Link</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  aria-label="TrustBot response language"
                  value={responseLang}
                  onChange={(e) => setResponseLang(e.target.value as ResponseLanguage)}
                  className="rounded-lg border border-white/12 bg-[#0B152A] px-2 py-1 text-[11px] text-[#F7FAFC]"
                >
                  <option value="auto">Auto / EN</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="hinglish">Hinglish</option>
                  <option value="kn">Kannada</option>
                </select>
                {panelTab === 'chat' && messages.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear TrustBot conversation"
                    onClick={() => {
                      clearMessages();
                      setSafetyOverride('cyan');
                    }}
                    className="rounded-lg border border-white/12 bg-white/[0.04] p-1.5 text-[#9FB0C7] hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Consent & Privacy Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#081226]/70 px-4 py-2 text-[11px] text-[#9FB0C7]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={consentAi}
                  onChange={(e) => setConsentAi(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#00BAF2]"
                />
                <span>Consent to Gemini AI safety review</span>
              </label>
              {panelTab === 'chat' && (
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeSessionContext}
                    onChange={(e) => setIncludeSessionContext(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#00BAF2]"
                  />
                  <span>Use redacted session context</span>
                </label>
              )}
            </div>

            {errorBanner && (
              <div
                role="alert"
                className="mx-3 mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/12 p-2.5 text-xs text-red-200"
              >
                <span>{errorBanner}</span>
                <button
                  type="button"
                  onClick={() =>
                    panelTab === 'chat' ? void submitChat() : void submitUrlCheck()
                  }
                  className="shrink-0 rounded-lg border border-red-400/40 px-2 py-0.5 text-[11px] font-semibold"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Main Panel Body */}
            {panelTab === 'chat' ? (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
                  {messages.length === 0 ? (
                    <div className="space-y-3">
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                        <p className="font-semibold text-[#F7FAFC]">
                          Contextual Guidance ({activeTab.replace('-', ' ')})
                        </p>
                        <p className="mt-1 leading-relaxed text-[#9FB0C7]">
                          Ask about payment intent, Collect traps, evidence uncertainty, or suspicious
                          links. Never enter real UPI PINs or OTPs.
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#9FB0C7]">
                          Suggested Questions
                        </p>
                        {WORKSPACE_QUICK_PROMPTS[activeTab].map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void submitChat(q)}
                            className="block w-full rounded-xl border border-[#00BAF2]/25 bg-[#002970]/35 px-3 py-2 text-left text-xs text-[#CBD5E1] transition hover:border-[#00BAF2]/60 hover:text-[#F7FAFC]"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-2xl p-3 ${
                          m.role === 'user'
                            ? 'ml-8 border border-[#00BAF2]/30 bg-[#002970]/55 text-[#F7FAFC]'
                            : 'mr-4 border border-white/10 bg-[#060D1C]/85 text-[#CBD5E1]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] text-[#9FB0C7]">
                          <span className="font-semibold uppercase">
                            {m.role === 'user' ? 'You' : 'TrustBot AI'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {m.safety_state && (
                              <span
                                className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${STATE_BADGE_CLASS[m.safety_state]}`}
                              >
                                {TRUSTBOT_STATE_LABELS[m.safety_state]}
                              </span>
                            )}
                            {m.role === 'assistant' && ttsSupported && !soundMuted && (
                              <button
                                type="button"
                                onClick={() => speakText(m.content)}
                                aria-label="Read TrustBot reply aloud"
                                className="rounded p-0.5 text-[#00BAF2] hover:bg-white/[0.06]"
                              >
                                <Volume2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="mt-1.5 leading-relaxed text-[#F7FAFC]">{m.content}</p>

                        {m.verification_steps && m.verification_steps.length > 0 && (
                          <ul className="mt-2 space-y-1 text-[11px] text-[#CBD5E1]">
                            {m.verification_steps.map((step, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#00BAF2]" />
                                <span>{step}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {m.uncertainty_note && (
                          <p className="mt-2 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-200">
                            Uncertainty: {m.uncertainty_note}
                          </p>
                        )}

                        {m.suggested_workspace && m.suggested_workspace !== activeTab && (
                          <button
                            type="button"
                            onClick={() => onNavigate(m.suggested_workspace!)}
                            className="mt-2 inline-flex items-center gap-1 rounded-lg border border-[#00BAF2]/35 bg-[#002970]/60 px-2.5 py-1 text-[11px] font-semibold text-[#00BAF2] hover:bg-[#002970]"
                          >
                            <span>Go to {m.suggested_workspace.replace('-', ' ')}</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* Chat Composer */}
                <div className="border-t border-white/10 bg-[#060D1C]/90 p-3">
                  {voiceNote && <p className="mb-1.5 text-[11px] text-amber-300">{voiceNote}</p>}
                  {activity === 'speaking' && (
                    <div className="mb-1.5 flex items-center justify-between rounded-lg bg-[#002970]/55 px-2.5 py-1 text-[11px] text-[#00BAF2]">
                      <span>Speaking guidance aloud...</span>
                      <button type="button" onClick={stopSpeaking} className="font-semibold underline">
                        Stop Speaking
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleMic}
                      disabled={!speechSupported}
                      aria-label={recording ? 'Stop voice input' : 'Start voice input'}
                      title={
                        speechSupported
                          ? 'Speak question (explicit mic permission)'
                          : 'Speech input unavailable in this browser'
                      }
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                        recording
                          ? 'border-red-400/60 bg-red-500/20 text-red-200'
                          : 'border-white/12 bg-white/[0.04] text-[#00BAF2] disabled:opacity-40'
                      }`}
                    >
                      {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    </button>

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
                      placeholder="Ask TrustBot about this payment context..."
                      className="h-9 flex-1 rounded-xl border border-white/12 bg-[#0B152A] px-3 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
                    />

                    <button
                      type="button"
                      disabled={busyChat || promptInput.trim().length < 2}
                      onClick={() => void submitChat()}
                      aria-label="Send message to TrustBot"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] text-[#F7FAFC] disabled:opacity-50"
                    >
                      {busyChat ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              /* Suspicious Link Assessment Tab */
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <label className="block text-[11px] font-semibold text-[#F7FAFC]">
                    Paste Suspicious URL for SSRF-Safe Inspection (never opened automatically)
                    <input
                      type="text"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://example.com/verify-payment..."
                      className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-2 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
                    />
                  </label>
                  <label className="mt-2 block text-[11px] text-[#9FB0C7]">
                    Optional Message / Context
                    <input
                      type="text"
                      value={urlContextInput}
                      onChange={(e) => setUrlContextInput(e.target.value)}
                      placeholder="e.g., Received via SMS claiming Paytm KYC update..."
                      className="mt-1 w-full rounded-xl border border-white/12 bg-[#060D1C] px-3 py-1.5 text-xs text-[#F7FAFC] placeholder:text-[#64748B] focus:border-[#00BAF2] focus:outline-none"
                    />
                  </label>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyUrl || urlInput.trim().length < 4}
                      onClick={() => void submitUrlCheck()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-3.5 py-2 font-semibold text-[#F7FAFC] disabled:opacity-50"
                    >
                      {busyUrl ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>Check Link</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUrlInput('');
                        setUrlContextInput('');
                        setLatestUrlResult(null);
                        setErrorBanner(null);
                        setSafetyOverride('cyan');
                      }}
                      className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
                    >
                      Clear Input
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[#9FB0C7]">
                  Reputation service:{' '}
                  <strong className="text-[#F7FAFC]">
                    {botStatus?.reputation_configured
                      ? botStatus.reputation_provider
                      : 'Reputation verification unavailable (local lexical + Gemini only)'}
                  </strong>
                </p>

                {latestUrlResult && (
                  <div className="space-y-2.5 rounded-2xl border border-white/12 bg-[#060D1C]/85 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-[#9FB0C7]">
                          Parsed Domain (non-clickable)
                        </p>
                        <p className="font-mono text-xs font-semibold text-[#F7FAFC]">
                          {latestUrlResult.domain} ({latestUrlResult.scheme})
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${STATE_BADGE_CLASS[latestUrlResult.safety_state]}`}
                      >
                        {latestUrlResult.status_label}
                      </span>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5 text-[11px]">
                      <p className="font-semibold text-[#9FB0C7]">
                        Reputation Status:{' '}
                        <span className="uppercase text-[#F7FAFC]">{latestUrlResult.reputation_status}</span>
                      </p>
                      <p className="mt-0.5 text-[#CBD5E1]">{latestUrlResult.reputation_message}</p>
                    </div>

                    {latestUrlResult.indicators.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="font-semibold text-amber-300">Observed Warning Indicators</p>
                        {latestUrlResult.indicators.map((ind) => (
                          <div
                            key={ind.code}
                            className={`rounded-lg border p-2 text-[11px] ${
                              ind.severity === 'high'
                                ? 'border-red-500/40 bg-red-500/12 text-red-100'
                                : 'border-amber-400/35 bg-amber-500/12 text-amber-100'
                            }`}
                          >
                            <p className="font-semibold">{ind.title}</p>
                            <p className="mt-0.5 opacity-90">{ind.explanation}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <p className="font-semibold text-[#00BAF2]">Contextual AI Explanation</p>
                      <p className="mt-1 leading-relaxed text-[#CBD5E1]">{latestUrlResult.ai_explanation}</p>
                    </div>

                    {latestUrlResult.missing_information.length > 0 && (
                      <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-2 text-[11px] text-amber-100">
                        <p className="font-semibold text-amber-300">Missing / Uncertain</p>
                        <ul className="mt-1 list-disc pl-4">
                          {latestUrlResult.missing_information.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <ul className="space-y-1 text-[11px] text-[#CBD5E1]">
                      {latestUrlResult.verification_guidance.map((g, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#00BAF2]" />
                          <span>{g}</span>
                        </li>
                      ))}
                    </ul>

                    <p className="rounded-lg bg-white/[0.03] p-2 text-[10px] text-[#9FB0C7]">
                      <AlertTriangle className="mr-1 inline h-3 w-3 text-amber-300" />
                      {latestUrlResult.safety_caveat}
                    </p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onStartDetailedAnalysis(
                            `Suspicious link check on domain ${latestUrlResult.domain}: ${latestUrlResult.ai_explanation}`,
                          )
                        }
                        className="rounded-lg bg-[#002970] px-2.5 py-1.5 text-[11px] font-semibold text-[#00BAF2] hover:bg-[#003792]"
                      >
                        Start Detailed Analysis
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('evidence')}
                        className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-[#F7FAFC]"
                      >
                        Inspect Evidence
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('alerts')}
                        className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-[#F7FAFC]"
                      >
                        View Related Alert
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Compact SwapBot-Inspired Floating Widget Button */}
      <button
        type="button"
        onClick={() => {
          dismissBubble();
          setIsOpen(!isOpen);
        }}
        aria-label="Toggle TrustBot AI Financial Guardian"
        aria-expanded={isOpen}
        className={`trust-glass-card group flex items-center gap-3 rounded-2xl border px-3 py-2 text-left transition duration-200 hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] ${
          safetyState === 'red'
            ? 'border-red-500/55 shadow-[0_12px_36px_rgba(239,68,68,0.22)]'
            : safetyState === 'amber'
              ? 'border-amber-400/50 shadow-[0_12px_36px_rgba(245,158,11,0.18)]'
              : safetyState === 'green'
                ? 'border-emerald-400/45 shadow-[0_12px_36px_rgba(16,185,129,0.18)]'
                : 'border-[#00BAF2]/40 shadow-[0_14px_38px_rgba(0,186,242,0.22)]'
        }`}
      >
        <TrustBotAvatar safetyState={safetyState} activity={activity} size={54} />
        <div className="pr-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold tracking-tight text-[#F7FAFC]">TrustBot</span>
            {proactiveBubble && (
              <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
            )}
          </div>
          <p className="text-[11px] font-medium text-[#CBD5E1]">Your AI Financial Guardian</p>
          <p className={`text-[11px] font-semibold ${STATE_TEXT_COLOR[safetyState]}`}>
            {statusLabel}
          </p>
        </div>
      </button>
    </div>
  );
}
