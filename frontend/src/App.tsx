import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CinematicBackground } from './components/CinematicBackground';
import { DashboardHero } from './components/DashboardHero';
import { TopNav } from './components/TopNav';
import { TrustBotWidget } from './components/trustbot/TrustBotWidget';
import { TourInvitation } from './components/tour/TourInvitation';
import { TourOverlay } from './components/tour/TourOverlay';
import { TourProvider } from './components/tour/TourProvider';
import { useProductTour } from './components/tour/tourState';
import { ToastBanner, WorkspaceSkeleton, type ToastMessage } from './components/ui/SystemFeedback';
const AnalysesWorkspace = lazy(() =>
  import('./components/workspaces/AnalysesWorkspace').then((m) => ({
    default: m.AnalysesWorkspace,
  })),
);
const IntentFirewallWorkspace = lazy(() =>
  import('./components/workspaces/IntentFirewallWorkspace').then((m) => ({
    default: m.IntentFirewallWorkspace,
  })),
);
const AlertsWorkspace = lazy(() =>
  import('./components/workspaces/AlertsWorkspace').then((m) => ({
    default: m.AlertsWorkspace,
  })),
);
const ResolutionWorkspace = lazy(() =>
  import('./components/workspaces/ResolutionWorkspace').then((m) => ({
    default: m.ResolutionWorkspace,
  })),
);
const EvidenceWorkspace = lazy(() =>
  import('./components/workspaces/EvidenceWorkspace').then((m) => ({
    default: m.EvidenceWorkspace,
  })),
);

import { MotionSettingsProvider } from './context/MotionContext';
import { useMotionSettings } from './context/motionState';
import { TrustBotProvider } from './context/TrustBotContext';
import { ApiError, trustApi } from './lib/api';
import type {
  AlertSeverity,
  AnalysisRecord,
  DashboardStats,
  NavTab,
  PendingComplaintHandoff,
  ReconciliationRecord,
  ResolutionCase,
  RiskAlert,
  SessionStatus,
} from './types/trust';

const VALID_TABS: NavTab[] = [
  'dashboard',
  'analyses',
  'intent-firewall',
  'evidence',
  'alerts',
  'resolution',
];

function getInitialTabFromHash(): NavTab {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#/, '') as NavTab;
  return VALID_TABS.includes(raw) ? raw : 'dashboard';
}

function TrustOSInner({
  activeTab,
  onSelectTab,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}) {
  const { handleDashboardCardNavigation, notifyAppReady } = useProductTour();
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [reconciliations, setReconciliations] = useState<ReconciliationRecord[]>([]);
  const [alerts, setAlerts] = useState<RiskAlert[]>([]);
  const [resolutions, setResolutions] = useState<ResolutionCase[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [firewallAnalysis, setFirewallAnalysis] = useState<AnalysisRecord | null>(null);
  const [activeFirewallRec, setActiveFirewallRec] = useState<ReconciliationRecord | null>(null);
  const [evidenceAnalysis, setEvidenceAnalysis] = useState<AnalysisRecord | null>(null);
  const [pendingComplaintHandoff, setPendingComplaintHandoff] =
    useState<PendingComplaintHandoff | null>(null);
  const [prefillAnalysisText, setPrefillAnalysisText] = useState<string | null>(null);
  const [preferredAlertFilter, setPreferredAlertFilter] = useState<'all' | AlertSeverity>('all');
  const { effectivelyPaused } = useMotionSettings();

  const showToast = useCallback((tone: ToastMessage['tone'], message: string) => {
    setToast({ id: Date.now(), tone, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadWorkspacePayload = useCallback(async () => {
    const [sessionData, statsData, analysesData, reconData, alertsData, resolutionData] =
      await Promise.all([
        trustApi.getSession(),
        trustApi.getDashboardStats(),
        trustApi.listAnalyses(),
        trustApi.listReconciliations(),
        trustApi.listAlerts(),
        trustApi.listResolutions(),
      ]);
    return { sessionData, statsData, analysesData, reconData, alertsData, resolutionData };
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setBackendError(null);
    try {
      const data = await loadWorkspacePayload();
      setSession(data.sessionData);
      setStats(data.statsData);
      setAnalyses(data.analysesData);
      setReconciliations(data.reconData);
      setAlerts(data.alertsData);
      setResolutions(data.resolutionData);
    } catch (err) {
      setBackendError(
        err instanceof ApiError
          ? err.message
          : 'Unable to sync session workspace with the backend API.',
      );
    } finally {
      setLoadingInitial(false);
    }
  }, [loadWorkspacePayload]);

  useEffect(() => {
    let active = true;
    loadWorkspacePayload()
      .then((data) => {
        if (!active) return;
        setSession(data.sessionData);
        setStats(data.statsData);
        setAnalyses(data.analysesData);
        setReconciliations(data.reconData);
        setAlerts(data.alertsData);
        setResolutions(data.resolutionData);
        setBackendError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBackendError(
          err instanceof ApiError
            ? err.message
            : 'Unable to sync session workspace with the backend API.',
        );
      })
      .finally(() => {
        if (active) setLoadingInitial(false);
      });
    return () => {
      active = false;
    };
  }, [loadWorkspacePayload]);

  useEffect(() => {
    if (!loadingInitial) {
      notifyAppReady(activeTab);
    }
  }, [activeTab, loadingInitial, notifyAppReady]);

  const handleResetSession = async () => {
    const newSession = await trustApi.resetSession();
    setSession(newSession);
    setFirewallAnalysis(null);
    setActiveFirewallRec(null);
    setEvidenceAnalysis(null);
    setPendingComplaintHandoff(null);
    await refreshWorkspace();
    showToast('info', `Started fresh isolated session ${newSession.workspace_code}.`);
  };

  const handleClearSessionData = async () => {
    await trustApi.clearSessionData();
    setFirewallAnalysis(null);
    setActiveFirewallRec(null);
    setEvidenceAnalysis(null);
    setPendingComplaintHandoff(null);
    await refreshWorkspace();
    showToast('success', 'All persisted records cleared from this session.');
  };

  const handleOpenAnalysisFromAlert = (analysisId: string) => {
    const found = analyses.find((a) => a.id === analysisId) ?? null;
    if (found) setEvidenceAnalysis(found);
    onSelectTab('evidence');
  };

  const handleDashboardStatCardClick = (tab: NavTab) => {
    if (tab === 'alerts') {
      const hasHigh = alerts.some((a) => a.severity === 'high');
      setPreferredAlertFilter(hasHigh ? 'high' : 'all');
    }
    handleDashboardCardNavigation(tab);
  };

  const trustBotSelectedAnalysisId =
    activeTab === 'intent-firewall'
      ? (activeFirewallRec?.analysis_id ?? firewallAnalysis?.id ?? null)
      : activeTab === 'evidence'
        ? (evidenceAnalysis?.id ?? null)
        : null;
  const trustBotSelectedReconciliationId =
    activeTab === 'intent-firewall' ? (activeFirewallRec?.id ?? null) : null;

  return (
    <div className="relative isolate min-h-screen w-full text-[#F7FAFC]">
      <CinematicBackground dimmed={activeTab !== 'dashboard'} />

      <TopNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setToast(null);
          if (tab !== 'alerts') setPreferredAlertFilter('all');
          onSelectTab(tab);
        }}
        session={session}
        stats={stats}
        alerts={alerts}
        onResetSession={handleResetSession}
        onClearSessionData={handleClearSessionData}
      />

      {backendError && (
        <div className="mx-auto mt-3 max-w-[1380px] px-4 sm:px-6 lg:px-8">
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-100 backdrop-blur-md"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{backendError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshWorkspace()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-300/35 bg-amber-500/20 px-2.5 py-1 font-semibold hover:bg-amber-500/30"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        </div>
      )}

      <main className={activeTab === 'dashboard' ? 'relative z-10' : 'relative z-10 pb-36 sm:pb-40'}>
        <AnimatePresence mode="wait">
          {activeTab === 'dashboard' && (
            <motion.div
              key="view-dashboard"
              initial={effectivelyPaused ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={effectivelyPaused ? undefined : { opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <DashboardHero
                key="dashboard"
                stats={stats}
                analyses={analyses}
                loading={loadingInitial}
                onNavigate={onSelectTab}
                onCardNavigate={handleDashboardStatCardClick}
              />
            </motion.div>
          )}

          {activeTab === 'analyses' && (
            <Suspense key="analyses" fallback={<WorkspaceSkeleton />}>
              <AnalysesWorkspace
                analyses={analyses}
                session={session}
                prefillText={prefillAnalysisText}
                onAnalysisCreated={async () => {
                  setPrefillAnalysisText(null);
                  await refreshWorkspace();
                  showToast('success', 'Payment check complete. Review your safety result and next steps.');
                }}
                onAnalysisDeleted={async () => {
                  await refreshWorkspace();
                  showToast('info', 'Analysis record removed from your isolated session.');
                }}
                onSendToFirewall={(record) => {
                  setFirewallAnalysis(record);
                  setActiveFirewallRec(record.reconciliation ?? null);
                  onSelectTab('intent-firewall');
                }}
                onInspectEvidence={(record) => {
                  setEvidenceAnalysis(record);
                  onSelectTab('evidence');
                }}
              />
            </Suspense>
          )}

          {activeTab === 'intent-firewall' && (
            <Suspense key={`intent-firewall-${firewallAnalysis?.id ?? 'default'}`} fallback={<WorkspaceSkeleton />}>
              <IntentFirewallWorkspace
                linkedAnalysis={firewallAnalysis}
                reconciliations={reconciliations}
                onReconciliationChanged={refreshWorkspace}
                onActiveReconciliationChange={setActiveFirewallRec}
              />
            </Suspense>
          )}

          {activeTab === 'evidence' && (
            <Suspense key="evidence" fallback={<WorkspaceSkeleton />}>
              <EvidenceWorkspace
                key={evidenceAnalysis?.id ?? 'evidence-default'}
                analyses={analyses}
                selectedAnalysis={evidenceAnalysis}
                stats={stats}
                onSelectAnalysis={setEvidenceAnalysis}
                onAnalysisConfirmed={refreshWorkspace}
                onNavigate={onSelectTab}
              />
            </Suspense>
          )}

          {activeTab === 'alerts' && (
            <Suspense key="alerts" fallback={<WorkspaceSkeleton />}>
              <AlertsWorkspace
                key={`alerts-${preferredAlertFilter}`}
                alerts={alerts}
                initialSeverityFilter={preferredAlertFilter}
                onAlertUpdated={refreshWorkspace}
                onOpenAnalysis={handleOpenAnalysisFromAlert}
                onNavigate={onSelectTab}
              />
            </Suspense>
          )}

          {activeTab === 'resolution' && (
            <Suspense key="resolution" fallback={<WorkspaceSkeleton />}>
              <ResolutionWorkspace
                resolutions={resolutions}
                analyses={analyses}
                onResolutionsChanged={refreshWorkspace}
                pendingComplaintHandoff={pendingComplaintHandoff}
                onConsumeComplaintHandoff={() => setPendingComplaintHandoff(null)}
              />
            </Suspense>
          )}
        </AnimatePresence>
      </main>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      <TourInvitation />
      <TourOverlay />
      <TrustBotWidget
        activeTab={activeTab}
        onNavigate={onSelectTab}
        selectedAnalysisId={trustBotSelectedAnalysisId}
        selectedReconciliationId={trustBotSelectedReconciliationId}
        onOpenComplaintInResolution={(handoff) => {
          setPendingComplaintHandoff(handoff);
        }}
        onStartDetailedAnalysis={(text) => {
          setPrefillAnalysisText(text);
          onSelectTab('analyses');
        }}
      />
    </div>
  );
}

function TrustOSApplication() {
  const [activeTab, setActiveTab] = useState<NavTab>(getInitialTabFromHash);
  const { triggerDashboardReplay } = useMotionSettings();
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const activeTabRef = useRef<NavTab>(activeTab);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const nextTab = getInitialTabFromHash();
      scrollPositionsRef.current[activeTabRef.current] = window.scrollY;
      if (nextTab === 'dashboard') {
        triggerDashboardReplay();
      }
      setActiveTab(nextTab);
      const savedY = scrollPositionsRef.current[nextTab] ?? 0;
      window.requestAnimationFrame(() => window.scrollTo({ top: savedY, behavior: 'auto' }));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [triggerDashboardReplay]);

  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      scrollPositionsRef.current[activeTabRef.current] = window.scrollY;
      if (tab !== activeTabRef.current) {
        const targetHash = tab === 'dashboard' ? '' : `#${tab}`;
        if (window.location.hash !== targetHash) {
          window.history.pushState(
            { tab },
            '',
            `${window.location.pathname}${window.location.search}${targetHash}`,
          );
        }
      }
      if (tab === 'dashboard') {
        triggerDashboardReplay();
      }
      setActiveTab(tab);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [triggerDashboardReplay],
  );

  return (
    <TourProvider activeTab={activeTab} onNavigate={handleSelectTab}>
      <TrustOSInner activeTab={activeTab} onSelectTab={handleSelectTab} />
    </TourProvider>
  );
}

export default function App() {
  return (
    <MotionSettingsProvider>
      <TrustBotProvider>
        <TrustOSApplication />
      </TrustBotProvider>
    </MotionSettingsProvider>
  );
}
