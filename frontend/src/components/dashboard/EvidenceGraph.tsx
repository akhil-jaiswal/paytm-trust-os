import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import type { AssessmentState } from '../../types/trust';

export interface EvidenceGraphNodeData {
  id: 'evidence' | 'intent' | 'transaction' | 'discrepancy' | 'guidance';
  label: string;
  subtitle: string;
  detail: string;
  items: string[];
  tone: 'cyan' | 'ice' | 'amber' | 'red';
}

interface EvidenceGraphProps {
  nodes: EvidenceGraphNodeData[];
  assessmentState: AssessmentState;
  inView?: boolean;
  visitKey?: number;
  showZoomControls?: boolean;
  isSyntheticDemo?: boolean;
}

const NODE_POSITIONS: Record<EvidenceGraphNodeData['id'], { x: number; y: number }> = {
  evidence: { x: 95, y: 145 },
  intent: { x: 280, y: 78 },
  transaction: { x: 280, y: 212 },
  discrepancy: { x: 485, y: 145 },
  guidance: { x: 675, y: 145 },
};

const EDGES: [EvidenceGraphNodeData['id'], EvidenceGraphNodeData['id']][] = [
  ['evidence', 'intent'],
  ['evidence', 'transaction'],
  ['intent', 'discrepancy'],
  ['transaction', 'discrepancy'],
  ['discrepancy', 'guidance'],
];

const TONE_STYLES: Record<EvidenceGraphNodeData['tone'], { stroke: string; bg: string; badge: string }> = {
  cyan: {
    stroke: '#00BAF2',
    bg: 'rgba(0, 41, 112, 0.72)',
    badge: 'text-[#00BAF2] border-[#00BAF2]/40 bg-[#00BAF2]/12',
  },
  ice: {
    stroke: '#CBD5E1',
    bg: 'rgba(15, 30, 58, 0.85)',
    badge: 'text-[#F7FAFC] border-white/25 bg-white/[0.06]',
  },
  amber: {
    stroke: '#F59E0B',
    bg: 'rgba(69, 40, 8, 0.72)',
    badge: 'text-amber-300 border-amber-400/40 bg-amber-500/15',
  },
  red: {
    stroke: '#EF4444',
    bg: 'rgba(72, 16, 22, 0.78)',
    badge: 'text-red-300 border-red-500/45 bg-red-500/15',
  },
};

export function EvidenceGraph({
  nodes,
  assessmentState,
  inView = true,
  visitKey = 1,
  showZoomControls = false,
  isSyntheticDemo = false,
}: EvidenceGraphProps) {
  const { effectivelyPaused } = useMotionSettings();
  const [selectedId, setSelectedId] = useState<EvidenceGraphNodeData['id']>('discrepancy');
  const [zoom, setZoom] = useState(1);

  const selectedNode = nodes.find((n) => n.id === selectedId) ?? nodes[0];

  const getIcon = (id: EvidenceGraphNodeData['id']) => {
    if (id === 'evidence') return FileSearch;
    if (id === 'intent') return HelpCircle;
    if (id === 'transaction') return ShieldCheck;
    if (id === 'discrepancy') return assessmentState === 'significant_discrepancy' ? ShieldAlert : AlertTriangle;
    return CheckCircle2;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-[#00BAF2]/35 bg-[#002970]/60 px-3 py-1 font-medium text-[#00BAF2]">
            Evidence Relationship Map
          </span>
          {isSyntheticDemo && (
            <span className="rounded-full border border-amber-400/35 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              Synthetic Demonstration (no saved session record selected)
            </span>
          )}
        </div>
        {showZoomControls && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Zoom out graph"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
              className="rounded-lg border border-white/12 bg-white/[0.04] p-1.5 text-[#CBD5E1] hover:text-[#F7FAFC]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset graph zoom"
              onClick={() => setZoom(1)}
              className="rounded-lg border border-white/12 bg-white/[0.04] p-1.5 text-[#CBD5E1] hover:text-[#F7FAFC]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom in graph"
              onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
              className="rounded-lg border border-white/12 bg-white/[0.04] p-1.5 text-[#CBD5E1] hover:text-[#F7FAFC]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Interactive SVG Relationship Graph */}
      <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#060D1C]/85 p-3">
        <div
          className="min-w-[660px] transition-transform duration-200 origin-center"
          style={{ transform: `scale(${zoom})` }}
        >
          <svg
            key={visitKey}
            viewBox="0 0 770 290"
            className="h-[245px] w-full select-none"
            role="img"
            aria-label="Evidence to verification guidance relationship graph"
          >
            {/* Connections */}
            {EDGES.map(([fromId, toId], idx) => {
              const p1 = NODE_POSITIONS[fromId];
              const p2 = NODE_POSITIONS[toId];
              const pathD = `M ${p1.x} ${p1.y} C ${(p1.x + p2.x) / 2} ${p1.y}, ${(p1.x + p2.x) / 2} ${p2.y}, ${p2.x} ${p2.y}`;
              const highlighted = selectedId === fromId || selectedId === toId;
              return (
                <g key={`${fromId}-${toId}`}>
                  <motion.path
                    d={pathD}
                    fill="none"
                    stroke={highlighted ? '#00BAF2' : 'rgba(159, 176, 199, 0.28)'}
                    strokeWidth={highlighted ? 2.4 : 1.5}
                    initial={effectivelyPaused ? false : { pathLength: 0, opacity: 0.2 }}
                    animate={inView ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.2 }}
                    transition={{ duration: 0.65, delay: idx * 0.1, ease: 'easeOut' }}
                  />
                  {!effectivelyPaused && inView && (
                    <circle r="3.2" fill="#00BAF2" opacity={highlighted ? 0.95 : 0.55}>
                      <animateMotion dur={`${2.1 + idx * 0.25}s`} repeatCount="indefinite" path={pathD} />
                    </circle>
                  )}
                </g>
              );
            })}

            {/* Interactive Nodes */}
            {nodes.map((node, idx) => {
              const pos = NODE_POSITIONS[node.id];
              const style = TONE_STYLES[node.tone];
              const isSelected = selectedId === node.id;
              return (
                <motion.g
                  key={node.id}
                  initial={effectivelyPaused ? false : { opacity: 0, scale: 0.86 }}
                  animate={inView ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.86 }}
                  transition={{ duration: 0.4, delay: 0.1 + idx * 0.08 }}
                  onClick={() => setSelectedId(node.id)}
                  className="cursor-pointer"
                >
                  <rect
                    x={pos.x - 66}
                    y={pos.y - 30}
                    width="132"
                    height="60"
                    rx="14"
                    fill={style.bg}
                    stroke={isSelected ? '#00BAF2' : style.stroke}
                    strokeWidth={isSelected ? 2.4 : 1.3}
                  />
                  <text
                    x={pos.x}
                    y={pos.y - 5}
                    textAnchor="middle"
                    fill="#F7FAFC"
                    fontSize="12"
                    fontWeight="600"
                  >
                    {node.label}
                  </text>
                  <text
                    x={pos.x}
                    y={pos.y + 13}
                    textAnchor="middle"
                    fill="#9FB0C7"
                    fontSize="10"
                  >
                    {node.subtitle.slice(0, 20)}
                  </text>
                </motion.g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Selected Node Detail Panel */}
      {selectedNode && (
        <motion.div
          key={selectedNode.id}
          initial={effectivelyPaused ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {(() => {
                const Icon = getIcon(selectedNode.id);
                return <Icon className="h-4 w-4 text-[#00BAF2]" />;
              })()}
              <span className="text-sm font-semibold text-[#F7FAFC]">{selectedNode.label}</span>
            </div>
            <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${TONE_STYLES[selectedNode.tone].badge}`}>
              {selectedNode.subtitle}
            </span>
          </div>
          <p className="mt-2 leading-relaxed text-[#CBD5E1]">{selectedNode.detail}</p>
          {selectedNode.items.length > 0 && (
            <ul className="mt-2.5 space-y-1 text-[#9FB0C7]">
              {selectedNode.items.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00BAF2]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      )}
    </div>
  );
}
