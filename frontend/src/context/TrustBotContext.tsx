import { useCallback, useRef, useState, type ReactNode } from 'react';
import type {
  AnalysisRecord,
  ReconciliationRecord,
  ResolutionCase,
  TrustBotActivity,
  TrustBotChatMessage,
  TrustBotSafetyState,
  TrustBotStatus,
} from '../types/trust';
import {
  TRUSTBOT_STATE_LABELS,
  TrustBotContext,
  type ProactiveBubble,
} from './trustBotState';

function playSoftChime(state: TrustBotSafetyState) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = state === 'red' ? 520 : state === 'amber' ? 620 : 740;
    gain.gain.setValueAtTime(0.03, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
  } catch {
    // Audio playback may be restricted without user gesture
  }
}

export function TrustBotProvider({ children }: { children: ReactNode }) {
  const [safetyState, setSafetyState] = useState<TrustBotSafetyState>('cyan');
  const [statusLabel, setStatusLabel] = useState<string>(TRUSTBOT_STATE_LABELS.cyan);
  const [activity, setActivity] = useState<TrustBotActivity>('idle');
  const [isOpen, setIsOpen] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [soundMuted, setSoundMuted] = useState(true);
  const [proactiveBubble, setProactiveBubble] = useState<ProactiveBubble | null>(null);
  const [messages, setMessages] = useState<TrustBotChatMessage[]>([]);
  const [botStatus, setBotStatus] = useState<TrustBotStatus | null>(null);

  const lastSignatureRef = useRef<string>('');
  const lastBubbleTimeRef = useRef<number>(0);

  const setSafetyOverride = useCallback((state: TrustBotSafetyState, customLabel?: string) => {
    setSafetyState(state);
    setStatusLabel(customLabel ?? TRUSTBOT_STATE_LABELS[state]);
  }, []);

  const emitBubble = useCallback(
    (signature: string, bubble: Omit<ProactiveBubble, 'id'>) => {
      if (!notificationsEnabled) return;
      const now = Date.now();
      // Deduplicate identical consecutive signatures and enforce quiet cooldown window
      if (signature === lastSignatureRef.current && now - lastBubbleTimeRef.current < 8000) {
        return;
      }
      if (now - lastBubbleTimeRef.current < 2500) {
        return;
      }
      // Do not interrupt user while typing in an external form input
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const isExternalInput =
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
        !activeEl.closest('[data-trustbot-panel="true"]');
      if (isExternalInput) return;

      lastSignatureRef.current = signature;
      lastBubbleTimeRef.current = now;
      setProactiveBubble({ ...bubble, id: `${signature}-${now}` });
      if (!soundMuted) {
        playSoftChime(bubble.state);
      }
    },
    [notificationsEnabled, soundMuted],
  );

  const dismissBubble = useCallback(() => setProactiveBubble(null), []);

  const appendMessages = useCallback((items: TrustBotChatMessage[]) => {
    setMessages((prev) => [...prev, ...items].slice(-16));
  }, []);

  const clearMessages = useCallback(() => setMessages([]), []);

  const notifyAnalysisStarted = useCallback(() => {
    setActivity('processing');
    setSafetyOverride('blue');
  }, [setSafetyOverride]);

  const notifyAnalysisCompleted = useCallback(
    (record: AnalysisRecord) => {
      setActivity('idle');
      const hasFirewallVerdict = Boolean(
        record.reconciliation ||
          record.verdict_label ||
          record.assessment_authority === 'deterministic_firewall',
      );
      const state: TrustBotSafetyState =
        record.assessment_state === 'significant_discrepancy' || record.risk_level === 'high'
          ? 'red'
          : record.assessment_state === 'no_discrepancy_detected'
            ? 'green'
            : 'amber';

      setSafetyOverride(state);

      if (state === 'red') {
        emitBubble(`analysis-red-${record.id ?? record.created_at}`, {
          state: 'red',
          title: hasFirewallVerdict ? 'Hold — risk detected' : 'AI risk signal: high',
          message: hasFirewallVerdict
            ? 'Deterministic conflict or manipulation risk found in your latest check.'
            : 'AI spotted risk cues — compare actual payment details in Intent Firewall.',
          actionLabel: 'Compare in Firewall',
          targetTab: 'intent-firewall',
        });
      } else if (state === 'amber') {
        emitBubble(`analysis-amber-${record.id ?? record.created_at}`, {
          state: 'amber',
          title: hasFirewallVerdict ? 'Caution' : 'AI check: review recommended',
          message: hasFirewallVerdict
            ? 'Uncertain or incomplete payment details detected. Review guidance.'
            : 'AI flagged uncertain details — verify recipient and run Intent Firewall.',
          actionLabel: 'View Warning',
          targetTab: 'evidence',
        });
      } else {
        emitBubble(`analysis-green-${record.id ?? record.created_at}`, {
          state: 'green',
          title: hasFirewallVerdict ? 'Safe (limited check)' : 'AI screen: no red flags noted',
          message: hasFirewallVerdict
            ? 'No rule conflict found — always confirm the recipient directly before paying.'
            : 'AI spotted no text red flags; compare proposed payment in Intent Firewall before paying.',
          actionLabel: 'Compare in Firewall',
          targetTab: 'intent-firewall',
        });
      }
    },
    [emitBubble, setSafetyOverride],
  );

  const notifyAnalysisFailed = useCallback(
    (message: string) => {
      setActivity('idle');
      setSafetyOverride('grey');
      emitBubble(`analysis-err-${message.slice(0, 24)}`, {
        state: 'grey',
        title: 'Unable to check',
        message: 'Safety check could not complete — never assume an unchecked payment is safe.',
      });
    },
    [emitBubble, setSafetyOverride],
  );

  const notifyReconciliationCompleted = useCallback(
    (rec: ReconciliationRecord) => {
      setActivity('idle');
      if (rec.mismatch_detected) {
        setSafetyOverride('red');
        emitBubble(`recon-red-${rec.id ?? rec.overall_verdict}`, {
          state: 'red',
          title: 'Hold — payment mismatch',
          message: rec.mismatches[0]?.title ?? 'Direction, amount, or recipient conflict detected.',
          actionLabel: 'Open Alerts',
          targetTab: 'alerts',
        });
      } else if (rec.overall_verdict === 'no_rule_conflict_detected') {
        setSafetyOverride('green');
      } else {
        setSafetyOverride('amber');
        emitBubble(`recon-amber-${rec.id ?? rec.overall_verdict}`, {
          state: 'amber',
          title: 'Caution',
          message: 'Incomplete or ambiguous details need independent confirmation.',
          actionLabel: 'Compare Details',
          targetTab: 'intent-firewall',
        });
      }
    },
    [emitBubble, setSafetyOverride],
  );

  const notifySandboxDecision = useCallback(
    (rec: ReconciliationRecord) => {
      if (rec.sandbox_user_decision === 'paused_to_verify' || rec.sandbox_user_decision === 'cancelled_payment') {
        setSafetyOverride('amber', 'Caution — paused to check');
      } else if (rec.mismatch_detected) {
        setSafetyOverride('red');
      }
    },
    [setSafetyOverride],
  );

  const notifyResolutionUpdated = useCallback(
    (res: ResolutionCase) => {
      if (res.status === 'avoided_unsafe_payment' || res.status === 'reported_by_user') {
        setSafetyOverride('cyan', 'Case recorded locally');
      }
    },
    [setSafetyOverride],
  );

  return (
    <TrustBotContext.Provider
      value={{
        safetyState,
        statusLabel,
        activity,
        setActivity,
        setSafetyOverride,
        isOpen,
        setIsOpen,
        notificationsEnabled,
        setNotificationsEnabled,
        soundMuted,
        setSoundMuted,
        proactiveBubble,
        dismissBubble,
        messages,
        appendMessages,
        clearMessages,
        botStatus,
        setBotStatus,
        notifyAnalysisStarted,
        notifyAnalysisCompleted,
        notifyAnalysisFailed,
        notifyReconciliationCompleted,
        notifySandboxDecision,
        notifyResolutionUpdated,
      }}
    >
      {children}
    </TrustBotContext.Provider>
  );
}
