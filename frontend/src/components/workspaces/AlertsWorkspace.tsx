import { useState } from 'react';
import { Bell, CheckCircle2, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { trustApi } from '../../lib/api';
import type { AlertReviewStatus, AlertSeverity, NavTab, RiskAlert } from '../../types/trust';

interface AlertsWorkspaceProps {
  alerts: RiskAlert[];
  onAlertUpdated: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

export function AlertsWorkspace({ alerts, onAlertUpdated, onNavigate }: AlertsWorkspaceProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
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
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-[1380px] space-y-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-500/12 px-3 py-1 text-xs font-semibold text-amber-300">
            <Bell className="h-3.5 w-3.5" />
            Session Risk Alerts
          </span>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-3xl">
            Flagged Risk Alerts from Your Analyses
          </h2>
          <p className="mt-1 text-sm text-[#9FB0C7]">
            Alerts appear strictly from your current session’s flagged AI analyses or Intent Firewall
            mismatches — never fabricated streams.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', 'high', 'medium', 'low'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
                severityFilter === sev
                  ? 'border-[#00BAF2]/50 bg-[#002970]/70 text-[#F7FAFC]'
                  : 'border-white/12 bg-white/[0.03] text-[#9FB0C7] hover:text-[#F7FAFC]'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>
      </div>

      {visibleAlerts.length === 0 ? (
        <div className="trust-glass-card rounded-2xl p-10 text-center">
          <CheckCircle2 className="mx-auto h-9 w-9 text-[#00BAF2]/70" />
          <h3 className="mt-3 text-base font-semibold text-[#F7FAFC]">
            No risk alerts in this session
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9FB0C7]">
            Run an AI text analysis or an Intent Firewall simulation check to see real session-derived
            risk alerts appear here.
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
        </div>
      ) : (
        <div className="space-y-3">
          {visibleAlerts.map((alert) => (
            <div
              key={alert.id}
              className="trust-glass-card flex flex-col justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center"
            >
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
                  <span className="text-[11px] text-[#9FB0C7]">
                    {new Date(alert.created_at).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#CBD5E1]">{alert.summary}</p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <label className="text-[11px] text-[#9FB0C7]">
                  Status
                  <select
                    disabled={updatingId === alert.id}
                    value={alert.review_status}
                    onChange={(e) =>
                      handleStatusChange(alert.id, e.target.value as AlertReviewStatus)
                    }
                    className="ml-2 rounded-xl border border-white/15 bg-[#060D1C] px-2.5 py-1.5 text-xs text-[#F7FAFC]"
                  >
                    <option value="unreviewed">Unreviewed</option>
                    <option value="acknowledged">Acknowledged</option>
                    <option value="escalated">Escalated</option>
                    <option value="dismissed">Dismissed</option>
                  </select>
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}
