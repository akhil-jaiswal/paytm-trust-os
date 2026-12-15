import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  HelpCircle,
  Layers,
  List,
  Network,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMotionSettings } from '../../context/motionState';
import type { AssessmentState } from '../../types/trust';

export type EvidenceNodeId =
  | 'evidence'
  | 'context'
  | 'intent'
  | 'transaction'
  | 'discrepancy'
  | 'guidance';

export interface EvidenceGraphNodeData {
  id: EvidenceNodeId;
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

const POSITIONS_6: Record<EvidenceNodeId, { x: number; y: number }> = {
  evidence: { x: 86, y: 155 },
  context: { x: 254, y: 155 },
  intent: { x: 432, y: 78 },
  transaction: { x: 432, y: 232 },
  discrepancy: { x: 618, y: 155 },
  guidance: { x: 804, y: 155 },
};

const POSITIONS_5: Record<EvidenceNodeId, { x: number; y: number }> = {
  evidence: { x: 105, y: 155 },
  context: { x: 245, y: 155 },
  intent: { x: 315, y: 78 },
  transaction: { x: 315, y: 232 },
  discrepancy: { x: 545, y: 155 },
  guidance: { x: 775, y: 155 },
};

const TONE_STYLES: Record<EvidenceGraphNodeData['tone'], { stroke: string; bg: string; badge: string }> = {
  cyan: {
    stroke: '#00BAF2',
    bg: 'rgba(0, 41, 112, 0.78)',
    badge: 'text-[#00BAF2] border-[#00BAF2]/40 bg-[#00BAF2]/12',
  },
  ice: {
    stroke: '#CBD5E1',
    bg: 'rgba(15, 30, 58, 0.88)',
    badge: 'text-[#F7FAFC] border-white/25 bg-white/[0.06]',
  },
  amber: {
    stroke: '#F59E0B',
    bg: 'rgba(69, 40, 8, 0.78)',
    badge: 'text-amber-300 border-amber-400/40 bg-amber-500/15',
  },
  red: {
    stroke: '#EF4444',
    bg: 'rgba(72, 16, 22, 0.82)',
    badge: 'text-red-300 border-red-500/45 bg-red-500/15',
  },
};

function truncateLabel(value: string, maxLen = 19): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

export function EvidenceGraph({
  nodes,
  assessmentState,
  inView = true,
  visitKey = 1,
  showZoomControls = false,
  isSyntheticDemo = false,
}: EvidenceGraphProps) {
  const { effectivelyPaused } = useMotionSettings();
  const [selectedId, setSelectedId] = useState<EvidenceNodeId>('discrepancy');
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );

  const hasContextNode = nodes.some((n) => n.id === 'context');
  const positions = hasContextNode ? POSITIONS_6 : POSITIONS_5;
  const edges: [EvidenceNodeId, EvidenceNodeId][] = hasContextNode
    ? [
        ['evidence', 'context'],
        ['context', 'intent'],
        ['context', 'transaction'],
        ['intent', 'discrepancy'],
        ['transaction', 'discrepancy'],
        ['discrepancy', 'guidance'],
      ]
    : [
        ['evidence', 'intent'],
        ['evidence', 'transaction'],
        ['intent', 'discrepancy'],
        ['transaction', 'discrepancy'],
        ['discrepancy', 'guidance'],
      ];

  const validEdges = edges.filter(
    ([a, b]) => nodes.some((n) => n.id === a) && nodes.some((n) => n.id === b),
  );
  const selectedNode = nodes.find((n) => n.id === selectedId) ?? nodes[0];

  const getIcon = (id: EvidenceNodeId) => {
    if (id === 'evidence') return FileSearch;
    if (id === 'context') return Layers;
    if (id === 'intent') return HelpCircle;
    if (id === 'transaction') return ShieldCheck;
    if (id === 'discrepancy')
      return assessmentState === 'significant_discrepancy' ? ShieldAlert : AlertTriangle;
    return CheckCircle2;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!showZoomControls || (e.target as HTMLElement).closest('g[data-graph-node="true"]')) {
      return;
    }
    setDragging(true);
    setDragOrigin({ x: e.clientX, y: e.clientY, px: pan.x, py: pan.y });
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragOrigin) return;
    const dx = Math.max(-120, Math.min(120, dragOrigin.px + (e.clientX - dragOrigin.x)));
    const dy = Math.max(-70, Math.min(70, dragOrigin.py + (e.clientY - dragOrigin.y)));
    setPan({ x: dx, y: dy });
  };

  const handlePointerUp = () => {
    setDragging(false);
    setDragOrigin(null);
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

        <div className="flex flex-wrap items-center gap-2">
          {/* Accessible List View Toggle */}
          <div className="inline-flex rounded-xl border border-white/12 bg-[#060D1C]/80 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('graph')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                viewMode === 'graph'
                  ? 'bg-[#002970] text-[#00BAF2]'
                  : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
              }`}
            >
              <Network className="h-3 w-3" />
              <span>Graph</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                viewMode === 'list'
                  ? 'bg-[#002970] text-[#00BAF2]'
                  : 'text-[#9FB0C7] hover:text-[#F7FAFC]'
              }`}
            >
              <List className="h-3 w-3" />
              <span>List View</span>
            </button>
          </div>

          {showZoomControls && viewMode === 'graph' && (
            <div className="flex items-center gap-1">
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
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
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
      </div>

      {viewMode === 'graph' ? (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={`overflow-x-auto rounded-2xl border border-white/10 bg-[#060D1C]/85 p-3 ${
            showZoomControls ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          <div
            className="min-w-[740px] origin-center transition-transform duration-150"
            style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}
          >
            <svg
              key={visitKey}
              viewBox="0 0 895 310"
              className="h-[260px] w-full select-none"
              role="img"
              aria-label="Submitted evidence to verification guidance relationship graph"
            >
              {/* Connections */}
              {validEdges.map(([fromId, toId], idx) => {
                const p1 = positions[fromId];
                const p2 = positions[toId];
                const pathD = `M ${p1.x} ${p1.y} C ${(p1.x + p2.x) / 2} ${p1.y}, ${(p1.x + p2.x) / 2} ${p2.y}, ${p2.x} ${p2.y}`;
                const highlighted = selectedId === fromId || selectedId === toId;
                return (
                  <g key={`${fromId}-${toId}`}>
                    <motion.path
                      d={pathD}
                      fill="none"
                      stroke={highlighted ? '#00BAF2' : 'rgba(159, 176, 199, 0.25)'}
                      strokeWidth={highlighted ? 2.5 : 1.5}
                      initial={effectivelyPaused ? false : { pathLength: 0, opacity: 0.2 }}
                      animate={inView ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.2 }}
                      transition={{ duration: 0.6, delay: idx * 0.08, ease: 'easeOut' }}
                    />
                    {!effectivelyPaused && inView && (
                      <circle r={highlighted ? 3.6 : 2.6} fill="#00BAF2" opacity={highlighted ? 0.95 : 0.48}>
                        <animateMotion
                          dur={`${2.0 + idx * 0.22}s`}
                          repeatCount="indefinite"
                          path={pathD}
                        />
                      </circle>
                    )}
                  </g>
                );
              })}

              {/* Interactive Nodes (w=148 so sublabels never clip) */}
              {nodes.map((node, idx) => {
                const pos = positions[node.id];
                const style = TONE_STYLES[node.tone];
                const isSelected = selectedId === node.id;
                const isConnected = validEdges.some(
                  ([a, b]) =>
                    (a === selectedId && b === node.id) || (b === selectedId && a === node.id),
                );
                return (
                  <motion.g
                    key={node.id}
                    data-graph-node="true"
                    tabIndex={0}
                    role="button"
                    aria-label={`${node.label}: ${node.subtitle}`}
                    initial={effectivelyPaused ? false : { opacity: 0, scale: 0.86 }}
                    animate={inView ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.86 }}
                    transition={{ duration: 0.38, delay: 0.08 + idx * 0.07 }}
                    onClick={() => setSelectedId(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(node.id);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <rect
                      x={pos.x - 74}
                      y={pos.y - 31}
                      width="148"
                      height="62"
                      rx="14"
                      fill={style.bg}
                      stroke={isSelected ? '#00BAF2' : isConnected ? '#38BDF8' : style.stroke}
                      strokeWidth={isSelected ? 2.5 : isConnected ? 1.8 : 1.25}
                    />
                    <text
                      x={pos.x}
                      y={pos.y - 5}
                      textAnchor="middle"
                      fill="#F7FAFC"
                      fontSize="11.5"
                      fontWeight="600"
                    >
                      {node.label}
                    </text>
                    <text
                      x={pos.x}
                      y={pos.y + 13}
                      textAnchor="middle"
                      fill="#9FB0C7"
                      fontSize="9.8"
                    >
                      {truncateLabel(node.subtitle, 19)}
                    </text>
                  </motion.g>
                );
              })}
            </svg>
          </div>
        </div>
      ) : (
        <div
          role="list"
          aria-label="Evidence relationship accessible hierarchy list"
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {nodes.map((node, idx) => {
            const Icon = getIcon(node.id);
            const isSelected = selectedId === node.id;
            return (
              <button
                key={node.id}
                type="button"
                role="listitem"
                onClick={() => setSelectedId(node.id)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  isSelected
                    ? 'border-[#00BAF2] bg-[#002970]/60'
                    : 'border-white/10 bg-[#060D1C]/80 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-[#F7FAFC]">
                    <Icon className="h-3.5 w-3.5 text-[#00BAF2]" />
                    <span>
                      0{idx + 1}. {node.label}
                    </span>
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] ${TONE_STYLES[node.tone].badge}`}>
                    {node.subtitle}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11px] text-[#9FB0C7]">{node.detail}</p>
              </button>
            );
          })}
        </div>
      )}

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
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                TONE_STYLES[selectedNode.tone].badge
              }`}
            >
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
