import { createContext, useContext } from 'react';
import type {
  AnalysisRecord,
  NavTab,
  ReconciliationRecord,
  ResolutionCase,
  TrustBotActivity,
  TrustBotChatMessage,
  TrustBotSafetyState,
  TrustBotStatus,
} from '../types/trust';

export interface ProactiveBubble {
  id: string;
  state: TrustBotSafetyState;
  title: string;
  message: string;
  actionLabel?: string;
  targetTab?: NavTab;
}

export interface TrustBotContextValue {
  safetyState: TrustBotSafetyState;
  statusLabel: string;
  activity: TrustBotActivity;
  setActivity: (act: TrustBotActivity) => void;
  setSafetyOverride: (state: TrustBotSafetyState, customLabel?: string) => void;

  isOpen: boolean;
  setIsOpen: (open: boolean) => void;

  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => void;
  soundMuted: boolean;
  setSoundMuted: (muted: boolean) => void;

  proactiveBubble: ProactiveBubble | null;
  dismissBubble: () => void;

  messages: TrustBotChatMessage[];
  appendMessages: (items: TrustBotChatMessage[]) => void;
  clearMessages: () => void;

  botStatus: TrustBotStatus | null;
  setBotStatus: (status: TrustBotStatus | null) => void;

  notifyAnalysisStarted: () => void;
  notifyAnalysisCompleted: (record: AnalysisRecord) => void;
  notifyAnalysisFailed: (message: string) => void;
  notifyReconciliationCompleted: (rec: ReconciliationRecord) => void;
  notifySandboxDecision: (rec: ReconciliationRecord) => void;
  notifyResolutionUpdated: (res: ResolutionCase) => void;
}

export const TRUSTBOT_STATE_LABELS: Record<TrustBotSafetyState, string> = {
  cyan: 'Ready to help',
  blue: 'Thinking...',
  green: 'Safe (limited check)',
  amber: 'Caution',
  red: 'Hold — risk detected',
  grey: 'Unable to check',
};

export const TrustBotContext = createContext<TrustBotContextValue | null>(null);

export function useOptionalTrustBot(): TrustBotContextValue | null {
  return useContext(TrustBotContext);
}

export function useTrustBot() {
  const ctx = useContext(TrustBotContext);
  if (!ctx) throw new Error('useTrustBot must be used inside TrustBotProvider');
  return ctx;
}
