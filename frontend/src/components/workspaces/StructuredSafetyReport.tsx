import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Info,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { formatDirectionLabel, formatInrAmount } from '../../lib/formatters';
import type { AnalysisRecord, AssessmentState } from '../../types/trust';

interface StructuredSafetyReportProps {
  record: AnalysisRecord;
  assessmentState: AssessmentState;
}

type SectionKey = 'identified' | 'why' | 'risks' | 'next' | 'recommendation';

function dedupeStrings(items: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const val = (raw ?? '').trim();
    if (!val) continue;
    const norm = val.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(val);
  }
  return out;
}

export function StructuredSafetyReport({
  record,
  assessmentState,
}: StructuredSafetyReportProps) {
  const intent = record.extracted_intent;
  const recon = record.reconciliation;

  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    identified: true,
    why: true,
    risks: true,
    next: true,
    recommendation: true,
  });

  const allExpanded = Object.values(openSections).every(Boolean);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAll = () => {
    const next = !allExpanded;
    setOpenSections({
      identified: next,
      why: next,
      risks: next,
      next: next,
      recommendation: next,
    });
  };

  // A. What We Identified
  const identifiedBullets = dedupeStrings([
    `Payment context: ${intent.claimed_purpose}.`,
    intent.intended_direction !== 'unknown'
      ? `Expected direction: ${formatDirectionLabel(intent.intended_direction)}.`
      : null,
    formatInrAmount(intent.stated_amount_inr)
      ? `Amount mentioned: ${formatInrAmount(intent.stated_amount_inr)}.`
      : null,
    intent.stated_counterparty || intent.stated_upi_id
      ? `Counterparty / handle noted: ${[intent.stated_counterparty, intent.stated_upi_id]
          .filter(Boolean)
          .join(' — ')}.`
      : null,
    ...(intent.observed_facts ?? []),
  ]);

  // B. Why This Result Was Generated
  const whyBullets = dedupeStrings([
    ...(intent.ai_interpretations ?? []),
    ...(intent.manipulation_tactics ?? []).map(
      (tactic) => `Suspicious pattern observed: ${tactic}.`,
    ),
    intent.urgency_pressure_detected
      ? 'Confirmed indicator: Urgency or time-pressure language is used to rush your decision.'
      : null,
    intent.authority_impersonation_detected
      ? 'Confirmed indicator: The message claims official bank, company, or authority status that is not independently verified.'
      : null,
    intent.secrecy_or_screen_share_detected
      ? 'Confirmed indicator: Sensitive credential sharing (PIN/OTP) or remote screen-sharing is requested.'
      : null,
    recon?.mismatch_detected
      ? 'Confirmed conflict: The requested payment flow conflicts with your expected payment direction or amount.'
      : null,
    ...(intent.missing_information ?? []).map((gap) => `Needs verification: ${gap}`),
    ...(intent.uncertainty_notes ?? []).map((note) => `Uncertainty noted: ${note}`),
    assessmentState === 'no_discrepancy_detected' &&
    !intent.urgency_pressure_detected &&
    !intent.authority_impersonation_detected &&
    !intent.secrecy_or_screen_share_detected
      ? 'No coercive urgency, impersonation, or credential-sharing indicators were detected in the supplied details.'
      : null,
  ]);

  // C. Potential Risks
  const fallbackRisks: string[] = [];
  if (intent.potential_risks && intent.potential_risks.length > 0) {
    fallbackRisks.push(...intent.potential_risks);
  } else {
    if (recon?.mismatch_detected && intent.intended_direction === 'incoming') {
      fallbackRisks.push(
        'Approving this request could debit money from your account instead of crediting funds.',
      );
    }
    if (intent.secrecy_or_screen_share_detected) {
      fallbackRisks.push(
        'Sharing an OTP, UPI PIN, or screen access can expose your account to unauthorized transactions.',
      );
    }
    if (intent.authority_impersonation_detected) {
      fallbackRisks.push(
        'Acting on unverified caller or support claims could lead to sending money to an impersonator.',
      );
    }
    if (intent.urgency_pressure_detected) {
      fallbackRisks.push(
        'Rushing under artificial deadlines increases the chance of overlooking recipient or amount mismatches.',
      );
    }
    if ((intent.missing_information?.length ?? 0) > 0 || assessmentState === 'insufficient_information') {
      fallbackRisks.push(
        'Proceeding with incomplete counterparty or payment details makes it harder to confirm legitimacy.',
      );
    }
    if (fallbackRisks.length === 0) {
      fallbackRisks.push(
        'Even when no red flags appear in text or screenshots, unverified recipients or altered QR codes can still pose financial risk.',
      );
    }
  }
  const riskBullets = dedupeStrings(fallbackRisks);

  // D. What You Should Do Next
  const nextBullets = dedupeStrings(intent.verification_guidance);

  // E. Final Recommendation
  const finalRecommendation =
    intent.final_recommendation?.trim() ||
    (assessmentState === 'significant_discrepancy'
      ? 'Avoid proceeding with this payment request. Independently verify the counterparty and payment direction through your official banking or Paytm app before taking any action.'
      : assessmentState === 'no_discrepancy_detected'
        ? 'No major warning signs were found in the provided details. You may proceed only after confirming the recipient name and exact amount directly inside your official payment app.'
        : 'Pause and verify the missing or unclear details through an official channel before approving any payment or sharing any information.');

  const sections: {
    key: SectionKey;
    title: string;
    icon: typeof Info;
    accentClass: string;
    borderClass: string;
    bullets?: string[];
    paragraph?: string;
  }[] = [
    {
      key: 'identified',
      title: 'A. What We Identified',
      icon: FileSearch,
      accentClass: 'text-[#00BAF2]',
      borderClass: 'border-white/12',
      bullets: identifiedBullets,
    },
    {
      key: 'why',
      title: 'B. Why This Result Was Generated',
      icon: Info,
      accentClass: 'text-sky-300',
      borderClass: 'border-white/12',
      bullets: whyBullets,
    },
    {
      key: 'risks',
      title: 'C. Potential Risks',
      icon: AlertTriangle,
      accentClass:
        assessmentState === 'significant_discrepancy'
          ? 'text-red-300'
          : assessmentState === 'no_discrepancy_detected'
            ? 'text-slate-300'
            : 'text-amber-300',
      borderClass:
        assessmentState === 'significant_discrepancy'
          ? 'border-red-500/35'
          : assessmentState === 'no_discrepancy_detected'
            ? 'border-white/12'
            : 'border-amber-400/30',
      bullets: riskBullets,
    },
    {
      key: 'next',
      title: 'D. What You Should Do Next',
      icon: CheckCircle2,
      accentClass: 'text-emerald-300',
      borderClass: 'border-white/12',
      bullets: nextBullets,
    },
    {
      key: 'recommendation',
      title: 'E. Final Recommendation',
      icon: assessmentState === 'significant_discrepancy' ? ShieldAlert : ShieldCheck,
      accentClass:
        assessmentState === 'significant_discrepancy'
          ? 'text-red-300'
          : assessmentState === 'no_discrepancy_detected'
            ? 'text-[#00BAF2]'
            : 'text-amber-200',
      borderClass:
        assessmentState === 'significant_discrepancy'
          ? 'border-red-500/40'
          : assessmentState === 'no_discrepancy_detected'
            ? 'border-[#00BAF2]/35'
            : 'border-amber-400/35',
      paragraph: finalRecommendation,
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Detailed Safety Breakdown
        </p>
        <button
          type="button"
          onClick={toggleAll}
          className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#00BAF2]/40 hover:text-[#F8FAFC]"
        >
          <span>{allExpanded ? 'Collapse all' : 'Expand all'}</span>
          {allExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {sections.map((section) => {
        const Icon = section.icon;
        const isOpen = openSections[section.key];
        return (
          <div
            key={section.key}
            className={`rounded-xl border bg-[#070B14]/75 ${section.borderClass}`}
          >
            <button
              type="button"
              onClick={() => toggleSection(section.key)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-white/[0.02]"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9] sm:text-[13px]">
                <Icon className={`h-4 w-4 shrink-0 ${section.accentClass}`} />
                <span>{section.title}</span>
              </span>
              {isOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-[#94A3B8]" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[#94A3B8]" />
              )}
            </button>

            {isOpen && (
              <div className="border-t border-white/8 px-4 py-3 text-xs leading-relaxed text-[#CBD5E1]">
                {section.paragraph ? (
                  <p className="font-medium text-[#F1F5F9]">{section.paragraph}</p>
                ) : section.bullets && section.bullets.length > 0 ? (
                  <ul className="space-y-2">
                    {section.bullets.map((bullet, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span
                          className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                            section.key === 'risks' && assessmentState === 'significant_discrepancy'
                              ? 'bg-red-400'
                              : section.key === 'next'
                                ? 'bg-emerald-400'
                                : 'bg-[#00BAF2]'
                          }`}
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[#94A3B8]">No additional items noted for this section.</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
