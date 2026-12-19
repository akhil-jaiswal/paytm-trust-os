import { AlertTriangle, Layers, ShieldCheck, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import type { DashboardStats, NavTab } from '../types/trust';
import { AnimatedNumber } from './AnimatedNumber';

interface StatsStripProps {
  stats: DashboardStats | null;
  loading: boolean;
  onNavigate?: (tab: NavTab) => void;
}

export function StatsStrip({ stats, loading, onNavigate }: StatsStripProps) {
  const totalAnalyses = stats?.total_analyses ?? 0;
  const flaggedCases = stats?.flagged_cases ?? 0;
  const intentMismatches = stats?.intent_mismatches ?? 0;
  const resolutionRate = stats?.resolution_rate ?? null;
  const resolvable = stats?.resolvable_cases ?? 0;
  const resolved = stats?.resolved_cases ?? 0;

  const cards: {
    id: string;
    targetTab: NavTab;
    label: string;
    value: number | null;
    suffix: string;
    decimals: number;
    emptyText: string;
    note: string;
    noteTone: string;
    icon: typeof Layers;
    iconWrap: string;
  }[] = [
    {
      id: 'total-analyses',
      targetTab: 'analyses',
      label: 'Total Analyses',
      value: totalAnalyses,
      suffix: '',
      decimals: 0,
      emptyText: '0',
      note: totalAnalyses === 0 ? 'Session awaiting first scan' : 'Session-scoped AI scans',
      noteTone: 'text-[#9FB0C7]',
      icon: Layers,
      iconWrap: 'bg-[#00BAF2]/12 border-[#00BAF2]/25 text-[#00BAF2]',
    },
    {
      id: 'flagged-cases',
      targetTab: 'alerts',
      label: 'Flagged Cases',
      value: flaggedCases,
      suffix: '',
      decimals: 0,
      emptyText: '0',
      note: flaggedCases === 0 ? 'No risk flags yet' : 'High / medium risk signals',
      noteTone: flaggedCases > 0 ? 'text-amber-300' : 'text-[#9FB0C7]',
      icon: AlertTriangle,
      iconWrap: 'bg-amber-500/12 border-amber-400/25 text-amber-400',
    },
    {
      id: 'intent-mismatches',
      targetTab: 'intent-firewall',
      label: 'Intent Mismatches',
      value: intentMismatches,
      suffix: '',
      decimals: 0,
      emptyText: '0',
      note:
        (stats?.total_reconciliations ?? 0) === 0
          ? 'Firewall checks: 0 run'
          : `${stats?.total_reconciliations ?? 0} firewall checks run`,
      noteTone: intentMismatches > 0 ? 'text-[#00BAF2]' : 'text-[#9FB0C7]',
      icon: ShieldCheck,
      iconWrap: 'bg-[#079FF2]/14 border-[#079FF2]/28 text-[#079FF2]',
    },
    {
      id: 'resolution-rate',
      targetTab: 'resolution',
      label: 'Resolution Rate',
      value: resolutionRate,
      suffix: '%',
      decimals: 1,
      emptyText: '—',
      note:
        resolvable === 0
          ? 'Insufficient case data'
          : `${resolved} of ${resolvable} cases resolved`,
      noteTone: resolutionRate !== null && resolutionRate > 0 ? 'text-emerald-400' : 'text-[#9FB0C7]',
      icon: Zap,
      iconWrap: 'bg-indigo-500/15 border-indigo-400/25 text-indigo-300',
    },
  ];

  return (
    <motion.section
      data-tour="dashboard-stats"
      aria-label="Session Trust Telemetry"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay: 0.28, ease: 'easeOut' }}
      className="trust-glass-strip w-full rounded-[22px] px-4 py-4 sm:px-6 sm:py-5"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-white/[0.08]">
        {cards.map((card) => {
          const Icon = card.icon;
          const content = (
            <>
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border ${card.iconWrap}`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 text-left">
                <p className="text-[0.8rem] font-medium text-[#CBD5E1]">{card.label}</p>
                <div className="mt-0.5 flex items-baseline gap-2.5">
                  <span className="text-2xl font-bold tracking-tight text-[#F7FAFC] sm:text-[1.7rem]">
                    {loading && stats === null ? (
                      <span className="text-[#9FB0C7]">…</span>
                    ) : (
                      <AnimatedNumber
                        value={card.value}
                        suffix={card.suffix}
                        emptyText={card.emptyText}
                        decimals={card.decimals}
                      />
                    )}
                  </span>
                </div>
                <p className={`mt-0.5 truncate text-[11px] font-medium ${card.noteTone}`}>
                  {card.note}
                </p>
              </div>
            </>
          );

          if (!onNavigate) {
            return (
              <div
                key={card.id}
                data-testid={`stat-${card.id}`}
                className="flex items-center gap-4 lg:px-6 first:lg:pl-1 last:lg:pr-1"
              >
                {content}
              </div>
            );
          }

          return (
            <button
              key={card.id}
              type="button"
              data-testid={`stat-${card.id}`}
              onClick={() => onNavigate(card.targetTab)}
              className="flex items-center gap-4 rounded-xl py-1 text-left transition hover:bg-white/[0.04] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00BAF2] lg:px-6 first:lg:pl-1 last:lg:pr-1"
            >
              {content}
            </button>
          );
        })}
      </div>
    </motion.section>
  );
}
