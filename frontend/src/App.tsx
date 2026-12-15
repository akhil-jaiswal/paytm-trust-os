import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { CinematicBackground } from './components/CinematicBackground';
import { DashboardHero } from './components/DashboardHero';
import { TopNav } from './components/TopNav';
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
import { ApiError, trustApi } from './lib/api';
import type {
  AnalysisRecord,
  DashboardStats,
  NavTab,
  ReconciliationRecord,
  ResolutionCase,
  RiskAlert,
  SessionStatus,
} from './types/trust';

const WorkspaceFallback = (
  <div className="mx-auto max-w-[1380px] px-6 py-16 text-center text-sm text-[#9FB0C7]">
    Loading Trust OS workspace...
  </div>
);

function TrustOSApplication() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [reconciliations, setReconciliations] = useState<ReconciliationRecord[]>([]);
  const [alerts, setAlerts] = useState<RiskAlert[]>([]);
  const [resolutions, setResolutions] = useState<ResolutionCase[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);

  const [firewallAnalysis, setFirewallAnalysis] = useState<AnalysisRecord | null>(null);
  const [evidenceAnalysis, setEvidenceAnalysis] = useState<AnalysisRecord | null>(null);
  const { triggerDashboardReplay } = useMotionSettings();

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

  const handleSelectTab = (tab: NavTab) => {
    if (tab === 'dashboard') {
      triggerDashboardReplay();
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    setActiveTab(tab);
  };

  const handleResetSession = async () => {
    const newSession = await trustApi.resetSession();
    setSession(newSession);
    setFirewallAnalysis(null);
    setEvidenceAnalysis(null);
    await refreshWorkspace();
  };

  const handleClearSessionData = async () => {
    await trustApi.clearSessionData();
    setFirewallAnalysis(null);
    setEvidenceAnalysis(null);
    await refreshWorkspace();
  };

  const handleOpenAnalysisFromAlert = (analysisId: string) => {
    const found = analyses.find((a) => a.id === analysisId) ?? null;
    if (found) setEvidenceAnalysis(found);
    handleSelectTab('evidence');
  };

  return (
    <div className="relative isolate min-h-screen w-full text-[#F7FAFC]">
      <CinematicBackground dimmed={activeTab !== 'dashboard'} />

      <TopNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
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

      <main className="relative z-10">
        <AnimatePresence mode="wait">
          {activeTab === 'dashboard' && (
            <DashboardHero
              key="dashboard"
              stats={stats}
              analyses={analyses}
              loading={loadingInitial}
              onNavigate={handleSelectTab}
            />
          )}

          {activeTab === 'analyses' && (
            <Suspense key="analyses" fallback={WorkspaceFallback}>
              <AnalysesWorkspace
                analyses={analyses}
                session={session}
                onAnalysisCreated={async () => {
                  await refreshWorkspace();
                }}
                onAnalysisDeleted={async () => {
                  await refreshWorkspace();
                }}
                onSendToFirewall={(record) => {
                  setFirewallAnalysis(record);
                  handleSelectTab('intent-firewall');
                }}
                onInspectEvidence={(record) => {
                  setEvidenceAnalysis(record);
                  handleSelectTab('evidence');
                }}
              />
            </Suspense>
          )}

          {activeTab === 'intent-firewall' && (
            <Suspense key={`intent-firewall-${firewallAnalysis?.id ?? 'default'}`} fallback={WorkspaceFallback}>
              <IntentFirewallWorkspace
                linkedAnalysis={firewallAnalysis}
                reconciliations={reconciliations}
                onReconciliationChanged={refreshWorkspace}
              />
            </Suspense>
          )}

          {activeTab === 'evidence' && (
            <Suspense key="evidence" fallback={WorkspaceFallback}>
              <EvidenceWorkspace
                key={evidenceAnalysis?.id ?? 'evidence-default'}
                analyses={analyses}
                selectedAnalysis={evidenceAnalysis}
                stats={stats}
                onSelectAnalysis={setEvidenceAnalysis}
                onAnalysisConfirmed={refreshWorkspace}
                onNavigate={handleSelectTab}
              />
            </Suspense>
          )}

          {activeTab === 'alerts' && (
            <Suspense key="alerts" fallback={WorkspaceFallback}>
              <AlertsWorkspace
                alerts={alerts}
                onAlertUpdated={refreshWorkspace}
                onOpenAnalysis={handleOpenAnalysisFromAlert}
                onNavigate={handleSelectTab}
              />
            </Suspense>
          )}

          {activeTab === 'resolution' && (
            <Suspense key="resolution" fallback={WorkspaceFallback}>
              <ResolutionWorkspace
                resolutions={resolutions}
                onResolutionsChanged={refreshWorkspace}
              />
            </Suspense>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <MotionSettingsProvider>
      <TrustOSApplication />
    </MotionSettingsProvider>
  );
}
