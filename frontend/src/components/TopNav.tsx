import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Compass,
  Menu,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../context/motionState';
import { useOptionalProductTour } from './tour/tourState';
import type { DashboardStats, NavTab, RiskAlert, SessionStatus } from '../types/trust';
import { TrustShieldLogo } from './TrustShieldLogo';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  session: SessionStatus | null;
  stats: DashboardStats | null;
  alerts: RiskAlert[];
  onResetSession: () => Promise<void>;
  onClearSessionData: () => Promise<void>;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'analyses', label: 'Analyses' },
  { id: 'intent-firewall', label: 'Intent Firewall' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'resolution', label: 'Resolution' },
];

export function TopNav({
  activeTab,
  onSelectTab,
  session,
  stats,
  alerts,
  onResetSession,
  onClearSessionData,
}: TopNavProps) {
  const { effectivelyPaused, userPaused, togglePaused, triggerDashboardReplay } = useMotionSettings();
  const productTour = useOptionalProductTour();
  const [notifOpen, setNotifOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<'reset' | 'clear' | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setWorkspaceOpen(false);
        setStatusOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const unreviewedCount = stats?.unreviewed_alerts ?? 0;

  const handleNavigate = (tab: NavTab) => {
    setNotifOpen(false);
    setWorkspaceOpen(false);
    setStatusOpen(false);
    setMobileMenuOpen(false);
    if (tab === 'dashboard') {
      triggerDashboardReplay();
    }
    onSelectTab(tab);
  };

  const handleReset = async () => {
    setBusyAction('reset');
    try {
      await onResetSession();
      setWorkspaceOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClear = async () => {
    setBusyAction('clear');
    try {
      await onClearSessionData();
      setWorkspaceOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <motion.header
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: 'easeOut' }}
      className="relative z-40 mx-auto w-full max-w-[1380px] px-4 pt-4 sm:px-6 lg:px-8"
    >
      <nav
        aria-label="Primary Trust OS Navigation"
        className="trust-glass-nav flex items-center justify-between gap-2 rounded-full px-3 py-2 sm:px-5"
      >
        {/* Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNavigate('dashboard')}
          className="group flex shrink-0 items-center gap-2.5 rounded-full py-1 pl-1 pr-2 text-left transition hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
        >
          <TrustShieldLogo size={29} />
          <span className="text-[1.06rem] font-semibold tracking-tight whitespace-nowrap">
            <span className="text-[#F7FAFC]">Paytm </span>
            <span className="text-[#00BAF2]">Trust OS</span>
          </span>
        </button>

        {/* Center Navigation Links (Desktop) */}
        <div className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`relative rounded-full px-3.5 py-1.5 text-[0.875rem] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] ${
                  isActive ? 'text-[#F7FAFC]' : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="trust-active-nav-pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-full border border-[#00BAF2]/35 bg-[#002970]/70 shadow-[0_0_20px_rgba(0,186,242,0.2)]"
                  />
                )}
                <span className="relative flex items-center gap-1.5 whitespace-nowrap">
                  {item.label}
                  {item.id === 'alerts' && unreviewedCount > 0 && (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/90 px-1 text-[10px] font-bold text-[#060D1C]">
                      {unreviewedCount}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Honest Prototype Status Indicator */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => {
                setStatusOpen((v) => !v);
                setNotifOpen(false);
                setWorkspaceOpen(false);
              }}
              className="flex items-center gap-2 rounded-full border border-[#00BAF2]/30 bg-[#002970]/45 px-3 py-1.5 text-xs font-medium text-[#00BAF2] transition hover:border-[#00BAF2]/55 hover:bg-[#002970]/65 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
              title="View Prototype & AI Provider Status"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  session?.ai_configured ? 'bg-[#00BAF2]' : 'bg-amber-400'
                } ${effectivelyPaused ? '' : 'animate-pulse'}`}
              />
              <span className="whitespace-nowrap">
                {session?.prototype_label ?? 'Prototype Status'}
              </span>
            </button>

            <AnimatePresence>
              {statusOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  className="trust-glass-card absolute right-0 mt-3 w-80 rounded-2xl p-4 text-left shadow-2xl"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
                        Prototype Status
                      </p>
                      <p className="mt-1 text-sm font-medium text-[#F7FAFC]">
                        {session?.ai_configured
                          ? 'Gemini AI Provider Configured'
                          : 'Gemini API Key Not Set'}
                      </p>
                    </div>
                    <ShieldCheck className="h-4 w-4 text-[#00BAF2]" />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#9FB0C7]">
                    {session?.ai_configured
                      ? `Live structured AI inference uses ${session.ai_model} on the backend. Deterministic firewall rules work offline and online.`
                      : 'Deterministic Intent Firewall & Sandbox work immediately. Add GEMINI_API_KEY to backend/.env to run live AI text analysis.'}
                  </p>
                  <p className="mt-3 border-t border-white/10 pt-2.5 text-[11px] text-[#9FB0C7]">
                    {session?.disclaimer ??
                      'Independent hackathon prototype designed for the Paytm ecosystem.'}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Animation Pause / Resume Control */}
          <button
            type="button"
            onClick={togglePaused}
            aria-label={userPaused ? 'Resume animations' : 'Pause animations'}
            aria-pressed={userPaused}
            title={userPaused ? 'Resume ambient motion & video' : 'Pause ambient motion & video'}
            className={`flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] ${
              effectivelyPaused
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-300'
                : 'border-white/12 bg-white/[0.04] text-[#CBD5E1] hover:border-[#00BAF2]/40 hover:text-[#F7FAFC]'
            }`}
          >
            {effectivelyPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            <span className="hidden md:inline">{effectivelyPaused ? 'Paused' : 'Motion'}</span>
          </button>

          {/* Unobtrusive Replay Tour Control */}
          {productTour && (
            <button
              type="button"
              onClick={() => productTour.replayTour(activeTab)}
              aria-label="Replay guided tour for current page"
              title="Replay guided tour for this page"
              className="hidden h-9 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-2.5 text-xs font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/45 hover:text-[#F7FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] sm:flex"
            >
              <Compass className="h-3.5 w-3.5 text-[#00BAF2]" />
              <span className="hidden xl:inline">Tour</span>
            </button>
          )}

          {/* Notification Control */}
          <div className="relative">
            <button
              type="button"
              aria-label="Session notifications"
              onClick={() => {
                setNotifOpen((v) => !v);
                setWorkspaceOpen(false);
                setStatusOpen(false);
              }}
              className="relative flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#CBD5E1] transition hover:border-[#00BAF2]/40 hover:text-[#F7FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2]"
            >
              <Bell className="h-4 w-4" />
              {unreviewedCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-[#060D1C]" />
              )}
            </button>

            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  className="trust-glass-card absolute right-0 mt-3 w-80 rounded-2xl p-4 text-left shadow-2xl"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#F7FAFC]">
                      Session Notifications
                    </span>
                    <span className="text-[11px] text-[#9FB0C7]">
                      {alerts.length} recorded
                    </span>
                  </div>
                  {alerts.length === 0 ? (
                    <div className="py-5 text-center text-xs text-[#9FB0C7]">
                      <CheckCircle2 className="mx-auto mb-2 h-5 w-5 text-[#00BAF2]/70" />
                      No risk alerts yet in this anonymous workspace.
                    </div>
                  ) : (
                    <ul className="mt-2.5 max-h-60 space-y-2 overflow-y-auto pr-1">
                      {alerts.slice(0, 4).map((alert) => (
                        <li
                          key={alert.id}
                          className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#F7FAFC]">{alert.title}</span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                alert.severity === 'high'
                                  ? 'bg-red-500/20 text-red-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {alert.severity}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-[#9FB0C7]">{alert.summary}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavigate('alerts')}
                    className="mt-3 w-full rounded-xl border border-[#00BAF2]/30 bg-[#002970]/40 py-2 text-xs font-semibold text-[#00BAF2] transition hover:bg-[#002970]/70"
                  >
                    Open Alerts Workspace
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Anonymous Demo Workspace Indicator */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setWorkspaceOpen((v) => !v);
                setNotifOpen(false);
                setStatusOpen(false);
              }}
              className="flex h-9 w-9 items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.05] text-xs font-medium text-[#F7FAFC] transition hover:border-[#00BAF2]/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] sm:w-auto sm:justify-start sm:pl-2 sm:pr-3"
              title="Anonymous Isolated Demo Workspace"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#00BAF2]/20 text-[#00BAF2]">
                <UserCheck className="h-3.5 w-3.5" />
              </span>
              <span className="hidden whitespace-nowrap sm:inline">
                {session?.workspace_code ?? 'DEMO'}
              </span>
            </button>

            <AnimatePresence>
              {workspaceOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  className="trust-glass-card absolute right-0 mt-3 w-80 rounded-2xl p-4 text-left shadow-2xl"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#00BAF2]">
                    <ShieldAlert className="h-4 w-4" />
                    Anonymous Demo Workspace
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
                    Session ID <span className="font-mono text-[#F7FAFC]">{session?.workspace_code}</span>{' '}
                    is isolated via an HttpOnly cookie. No login is required and other visitors
                    cannot view your records.
                  </p>
                  <div className="mt-3.5 flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleClear}
                      className="flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#F7FAFC] transition hover:border-amber-400/40 hover:bg-amber-500/10 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-amber-300" />
                      {busyAction === 'clear' ? 'Clearing records...' : 'Clear Session Records'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleReset}
                      className="flex items-center justify-center gap-2 rounded-xl border border-[#00BAF2]/35 bg-[#002970]/50 px-3 py-2 text-xs font-medium text-[#00BAF2] transition hover:bg-[#002970]/80 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {busyAction === 'reset' ? 'Rotating session...' : 'New Isolated Session'}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Mobile Hamburger Toggle */}
          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open navigation menu'}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#F7FAFC] lg:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </nav>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="trust-glass-card mt-2.5 rounded-2xl p-3 lg:hidden"
          >
            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                      isActive
                        ? 'border border-[#00BAF2]/40 bg-[#002970]/70 text-[#F7FAFC]'
                        : 'bg-white/[0.03] text-[#9FB0C7] hover:text-[#F7FAFC]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.id === 'alerts' && unreviewedCount > 0 && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-[#060D1C]">
                        {unreviewedCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-[11px] text-[#9FB0C7]">
              <span>{session?.prototype_label ?? 'Prototype Mode'}</span>
              <div className="flex items-center gap-2">
                {productTour && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      productTour.replayTour(activeTab);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#00BAF2]/35 bg-[#002970]/60 px-2.5 py-1 text-[11px] font-medium text-[#00BAF2]"
                  >
                    <Compass className="h-3 w-3" />
                    Replay Tour
                  </button>
                )}
                <span className="font-mono">{session?.workspace_code ?? 'DEMO'}</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
}
