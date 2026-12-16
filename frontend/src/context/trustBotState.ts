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
  UrlCheckResponse,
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
  isExpanded: boolean;
  setIsExpanded: (expanded: boolean) => void;
  panelTab: 'chat' | 'url';
  setPanelTab: (tab: 'chat' | 'url') => void;

  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => void;
  soundMuted: boolean;
  setSoundMuted: (muted: boolean) => void;

  proactiveBubble: ProactiveBubble | null;
  dismissBubble: () => void;

  messages: TrustBotChatMessage[];
  appendMessages: (items: TrustBotChatMessage[]) => void;
  clearMessages: () => void;

  urlInput: string;
  setUrlInput: (val: string) => void;
  latestUrlResult: UrlCheckResponse | null;
  setLatestUrlResult: (res: UrlCheckResponse | null) => void;

  botStatus: TrustBotStatus | null;
  setBotStatus: (status: TrustBotStatus | null) => void;

  openWithPrefilledUrl: (url: string) => void;
  notifyAnalysisStarted: () => void;
  notifyAnalysisCompleted: (record: AnalysisRecord) => void;
  notifyAnalysisFailed: (message: string) => void;
  notifyReconciliationCompleted: (rec: ReconciliationRecord) => void;
  notifySandboxDecision: (rec: ReconciliationRecord) => void;
  notifyResolutionUpdated: (res: ResolutionCase) => void;
}

export const TRUSTBOT_STATE_LABELS: Record<TrustBotSafetyState, string> = {
  cyan: 'Ready to assist',
  blue: 'Analysing your request',
  green: 'No known risk detected',
  amber: 'Verification recommended',
  red: 'Potential danger detected',
  grey: 'Unable to verify',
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
