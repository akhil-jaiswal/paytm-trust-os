import { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import { trustApi } from '../../lib/api';
import type { AlertReviewStatus, AlertSeverity, NavTab, RiskAlert } from '../../types/trust';
import { AnimatedNumber } from '../AnimatedNumber';

interface AlertsWorkspaceProps {
  alerts: RiskAlert[];
  onAlertUpdated: () => Promise<void>;
  onOpenAnalysis: (analysisId: string) => void;
  onNavigate: (tab: NavTab) => void;
}

export function AlertsWorkspace({
  alerts,
  onAlertUpdated,
  onOpenAnalysis,
  onNavigate,
}: AlertsWorkspaceProps) {
  const { effectivelyPaused } = useMotionSettings();
  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
  const [expandedId, setExpandedId] = useState<string | null>(alerts[0]?.id ?? null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const visibleAlerts = alerts.filter((a) =>
    severityFilter === 'all' ? true : a.severity === severityFilter,
  );

  const handleStatusChange = async (id: string, status: AlertReviewStatus) => {
    setUpdatingId(id);
    try {
      await trustApi.updateAlertStatus(id, status);
      await onAlertUpdated();
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.32 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-500/12 px-3 py-1 text-xs font-semibold text-amber-300">
              <Bell className="h-3.5 w-3.5" />
              Real Session Risk Signals
            </span>
            <span className="rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-[#F7FAFC]">
              <AnimatedNumber value={alerts.length} /> recorded
            </span>
          </div>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Alerts Derived from Completed Assessments
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Every alert links to an actual analysis or Intent Firewall mismatch in your current
            session — zero artificial alerts or transaction feeds.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-full border border-white/10 bg-[#060D1C]/75 p-1">
          {(['all', 'high', 'medium', 'low'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`relative z-10 rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors ${
                severityFilter === sev
                  ? 'text-[#F7FAFC]'
                  : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
              }`}
            >
              {severityFilter === sev && (
                <motion.span
                  layoutId="alerts-filter-pill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 -z-10 rounded-full border border-[#00BAF2]/50 bg-[#002970]/75"
                />
              )}
              {sev}
            </button>
          ))}
        </div>
      </div>

      {visibleAlerts.length === 0 ? (
        <motion.div
          initial={effectivelyPaused ? false : { opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="trust-glass-card rounded-2xl p-10 text-center"
        >
          <div className="relative mx-auto flex h-14 w-14 items-center justify-center">
            {!effectivelyPaused && (
              <span className="ambient-animated absolute inset-0 rounded-full border border-[#00BAF2]/40 animate-ping" />
            )}
            <CheckCircle2 className="h-9 w-9 text-[#00BAF2]/80" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#F7FAFC]">
            No risk alerts in this session
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9FB0C7]">
            Run a multimodal AI analysis or Intent Firewall simulation check to see real session
            alerts appear here.
          </p>
          <div className="mt-4 flex justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('analyses')}
              className="rounded-xl bg-gradient-to-r from-[#00BAF2] to-[#079FF2] px-4 py-2 text-xs font-semibold text-[#F7FAFC]"
            >
              Run Analysis
            </button>
            <button
              type="button"
              onClick={() => onNavigate('intent-firewall')}
              className="rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#F7FAFC]"
            >
              Open Intent Firewall
            </button>
          </div>
        </motion.div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence>
            {visibleAlerts.map((alert) => {
              const expanded = expandedId === alert.id;
              return (
                <motion.div
                  key={alert.id}
                  layout={!effectivelyPaused}
                  initial={effectivelyPaused ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className={`trust-glass-card rounded-2xl border p-5 transition ${
                    alert.severity === 'high'
                      ? 'border-red-500/30'
                      : 'border-amber-400/25'
                  }`}
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <ShieldAlert
                          className={`h-4 w-4 ${
                            alert.severity === 'high' ? 'text-red-400' : 'text-amber-400'
                          }`}
                        />
                        <span className="text-sm font-semibold text-[#F7FAFC]">{alert.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            alert.severity === 'high'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {alert.severity}
                        </span>
                        {alert.discrepancy_category && (
                          <span className="rounded-full border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#00BAF2]">
                            {alert.discrepancy_category.replace(/_/g, ' ')}
                          </span>
                        )}
                        <span className="text-[11px] text-[#9FB0C7]">
                          {new Date(alert.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#CBD5E1]">{alert.summary}</p>
                    </div>

                    <div className="flex flex-wrap shrink-0 items-center gap-2">
                      {alert.review_status === 'unreviewed' && (
                        <button
                          type="button"
                          disabled={updatingId === alert.id}
                          onClick={() => handleStatusChange(alert.id, 'acknowledged')}
                          className="rounded-xl border border-[#00BAF2]/40 bg-[#002970]/60 px-3 py-1.5 text-xs font-semibold text-[#00BAF2] hover:bg-[#002970]"
                        >
                          Mark as Reviewed
                        </button>
                      )}

                      <select
                        aria-label="Alert review status"
                        disabled={updatingId === alert.id}
                        value={alert.review_status}
                        onChange={(e) =>
                          handleStatusChange(alert.id, e.target.value as AlertReviewStatus)
                        }
                        className="rounded-xl border border-white/15 bg-[#060D1C] px-2.5 py-1.5 text-xs text-[#F7FAFC]"
                      >
                        <option value="unreviewed">Unreviewed</option>
                        <option value="acknowledged">Reviewed</option>
                        <option value="escalated">Escalated</option>
                        <option value="dismissed">Dismissed</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : alert.id)}
                        className="rounded-xl border border-white/12 bg-white/[0.04] p-1.5 text-[#CBD5E1]"
                        aria-label="Toggle alert details"
                      >
                        {expanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <AnimatePresence>
                    {expanded && (
                      <motion.div
                        initial={effectivelyPaused ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="mt-4 space-y-3 overflow-hidden border-t border-white/10 pt-3.5 text-xs"
                      >
                        {alert.evidence_reference && (
                          <div className="rounded-xl bg-black/30 p-3 text-[#CBD5E1]">
                            <span className="font-semibold text-[#9FB0C7]">Evidence Reference: </span>
                            {alert.evidence_reference}
                          </div>
                        )}
                        {alert.verification_guidance && alert.verification_guidance.length > 0 && (
                          <div>
                            <p className="font-semibold text-[#00BAF2]">Verification Guidance</p>
                            <ul className="mt-1 space-y-1 text-[#CBD5E1]">
                              {alert.verification_guidance.map((g, idx) => (
                                <li key={idx}>• {g}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {alert.analysis_id && (
                          <button
                            type="button"
                            onClick={() => onOpenAnalysis(alert.analysis_id!)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F7FAFC] hover:border-[#00BAF2]/45"
                          >
                            <span>Open Associated Analysis</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  );
}
