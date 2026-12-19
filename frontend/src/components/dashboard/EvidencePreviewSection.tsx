import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useViewportReplay } from '../../hooks/useViewportReplay';
import { useOptionalProductTour } from '../tour/tourState';
import type { AnalysisRecord, NavTab } from '../../types/trust';
import { EvidenceGraph, type EvidenceGraphNodeData } from './EvidenceGraph';

function buildNodesFromAnalysis(analysis: AnalysisRecord): EvidenceGraphNodeData[] {
  const intent = analysis.extracted_intent;
  return [
    {
      id: 'evidence',
      label: 'Submitted Evidence',
      subtitle: analysis.has_image ? 'Screenshot + Text' : 'Minimized Text',
      detail: analysis.input_excerpt,
      items: intent.supporting_evidence_quotes,
      tone: 'ice',
    },
    {
      id: 'context',
      label: 'Extracted Context',
      subtitle: `Lang: ${intent.detected_language ?? analysis.language}`,
      detail: intent.claimed_purpose,
      items: intent.observed_facts?.length
        ? intent.observed_facts
        : (intent.ai_interpretations ?? []),
      tone: 'ice',
    },
    {
      id: 'intent',
      label: 'Customer Intent',
      subtitle: intent.intended_action.replace(/_/g, ' '),
      detail: intent.expected_outcome ?? intent.claimed_purpose,
      items: [
        `Expected direction: ${intent.intended_direction}`,
        `Language detected: ${intent.detected_language ?? analysis.language}`,
      ],
      tone: 'cyan',
    },
    {
      id: 'transaction',
      label: 'Proposed Transaction',
      subtitle:
        intent.stated_amount_inr !== null
          ? `INR ${intent.stated_amount_inr.toLocaleString('en-IN')}`
          : 'Amount unstated',
      detail: `Counterparty: ${intent.stated_counterparty ?? 'Unstated'} (${intent.stated_upi_id ?? 'No UPI handle'})`,
      items: intent.missing_information ?? intent.uncertainty_notes,
      tone: 'ice',
    },
    {
      id: 'discrepancy',
      label: 'Discrepancies',
      subtitle: (analysis.assessment_state ?? 'verification_recommended').replace(/_/g, ' '),
      detail: intent.summary,
      items: intent.manipulation_tactics.length ? intent.manipulation_tactics : ['Review uncertainty notes'],
      tone: analysis.risk_level === 'high' ? 'red' : 'amber',
    },
    {
      id: 'guidance',
      label: 'Verification Guidance',
      subtitle: `${intent.verification_guidance.length} steps`,
      detail: 'Recommended safe verification steps prior to any payment decision.',
      items: intent.verification_guidance,
      tone: 'cyan',
    },
  ];
}

const SYNTHETIC_DEMO_NODES: EvidenceGraphNodeData[] = [
  {
    id: 'evidence',
    label: 'Submitted Evidence',
    subtitle: 'Synthetic Demo',
    detail:
      'Synthetic scenario: "Buyer claims ₹2,500 refund sent; scan QR or open payment link and enter PIN to receive ₹2,500."',
    items: ['Redacted synthetic quote', 'Urgency deadline (3 minutes)'],
    tone: 'ice',
  },
  {
    id: 'context',
    label: 'Extracted Context',
    subtitle: 'Pay-to-Receive Cue',
    detail: 'Extracted claim promises an incoming refund while asking the user to authorize an outgoing QR or payment link.',
    items: ['PII scrubbing verified', 'Language detected: en'],
    tone: 'ice',
  },
  {
    id: 'intent',
    label: 'Customer Intent',
    subtitle: 'Receive Refund',
    detail: 'Customer believes they are receiving INR 2,500 back from a marketplace buyer.',
    items: ['Expected money flow: incoming', 'No outflow intended'],
    tone: 'cyan',
  },
  {
    id: 'transaction',
    label: 'Proposed Transaction',
    subtitle: 'Outgoing QR / Link',
    detail: 'Proposed payment sends INR 2,500 OUT to vikram.pay91@okaxis.',
    items: ['Flow type: outgoing QR/link payment', 'Requires UPI PIN entry'],
    tone: 'amber',
  },
  {
    id: 'discrepancy',
    label: 'Discrepancies',
    subtitle: 'Direction Conflict',
    detail: 'Hold: expecting incoming refund while authorizing an outgoing QR/link payment.',
    items: ['DIRECTION_MISMATCH (Hold)', 'PAY_TO_RECEIVE_TRAP (Hold)'],
    tone: 'red',
  },
  {
    id: 'guidance',
    label: 'Verification Guidance',
    subtitle: '3 Safe Checks',
    detail: 'Pause transaction and verify through official channels before acting.',
    items: [
      'Never scan a QR code or enter UPI PIN to receive money.',
      'Decline unknown payment links claiming to send refunds.',
      'Check account credit directly in your banking app.',
    ],
    tone: 'cyan',
  },
];

export function EvidencePreviewSection({
  analyses,
  onNavigate,
}: {
  analyses: AnalysisRecord[];
  onNavigate: (tab: NavTab) => void;
}) {
  const { ref, inView, visitKey } = useViewportReplay<HTMLElement>(0.16);
  const productTour = useOptionalProductTour();
  const [useSyntheticPreview, setUseSyntheticPreview] = useState(true);
  const navigateCard = (tab: NavTab) =>
    productTour ? productTour.handleDashboardCardNavigation(tab) : onNavigate(tab);

  const latestAnalysis = analyses[0] ?? null;
  const nodes = latestAnalysis
    ? buildNodesFromAnalysis(latestAnalysis)
    : useSyntheticPreview
      ? SYNTHETIC_DEMO_NODES
      : null;

  return (
    <section
      ref={ref}
      className="relative mx-auto w-full max-w-[1380px] px-4 py-14 sm:px-6 sm:py-20 lg:px-8"
    >
      <div className="trust-glass-card rounded-[28px] p-6 sm:p-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#00BAF2]/35 bg-[#002970]/55 px-3 py-1 text-xs font-semibold text-[#00BAF2]">
              Section 04 — Evidence Intelligence
            </span>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#F7FAFC] sm:text-4xl">
              Traceable reasoning from evidence to verification
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!latestAnalysis && (
              <button
                type="button"
                onClick={() => setUseSyntheticPreview((v) => !v)}
                className="rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#F7FAFC]"
              >
                {useSyntheticPreview ? 'Show Empty Session State' : 'Preview Synthetic Graph'}
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateCard('evidence')}
              className="inline-flex items-center gap-2 rounded-xl border border-[#00BAF2]/45 bg-[#002970]/65 px-5 py-2.5 text-sm font-semibold text-[#F7FAFC] hover:bg-[#002970]"
            >
              <span>Open Evidence Workspace</span>
              <ArrowRight className="h-4 w-4 text-[#00BAF2]" />
            </button>
          </div>
        </div>

        <div className="mt-6">
          {nodes ? (
            <EvidenceGraph
              nodes={nodes}
              assessmentState={
                latestAnalysis?.assessment_state ?? 'significant_discrepancy'
              }
              inView={inView}
              visitKey={visitKey}
              isSyntheticDemo={!latestAnalysis}
            />
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#060D1C]/75 p-10 text-center text-sm text-[#9FB0C7]">
              No consented analyses exist in this anonymous session yet. Submit an analysis or
              preview the synthetic relationship graph.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
