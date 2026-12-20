import type { TourDefinition, TourId } from './tourState';

export const TOUR_DEFINITIONS: Record<TourId, TourDefinition> = {
  dashboard: {
    id: 'dashboard',
    label: 'Dashboard Tour',
    steps: [
      {
        id: 'dash-overview',
        targetSelector: '[data-tour="dashboard-hero"]',
        title: 'Protect the decision',
        description:
          'Check suspicious payment messages, screenshots, and QR prompts before sending money.',
        placement: 'right',
      },
      {
        id: 'dash-start',
        targetSelector: '[data-tour="dashboard-new-analysis"]',
        title: 'Start a quick check',
        description:
          'Tap New Analysis anytime to check a message, screenshot, voice note, or payment details.',
        placement: 'bottom',
      },
      {
        id: 'dash-stats',
        targetSelector: '[data-tour="dashboard-stats"]',
        title: 'Click any live card',
        description:
          'Each stat card opens its matching checks, safety alerts, payment comparison, or report page.',
        placement: 'top',
      },
      {
        id: 'dash-trustbot',
        targetSelector: '[data-tour="trustbot-launcher"]',
        title: 'Ask TrustBot anytime',
        description:
          'Tap TrustBot in this corner whenever you want quick payment safety help.',
        placement: 'top',
      },
    ],
  },
  analyses: {
    id: 'analyses',
    label: 'Payment Check Tour',
    steps: [
      {
        id: 'ana-modes',
        targetSelector: '[data-tour="analyses-modes"]',
        title: 'Choose how to share details',
        description:
          'Pick Message, Screenshot, Voice, or Manual Context to share what happened.',
        placement: 'bottom',
      },
      {
        id: 'ana-input',
        targetSelector: '[data-tour="analyses-input"]',
        title: 'Enter details safely',
        description:
          'Add your message, photo, or spoken words and confirm AI consent without sharing PINs or OTPs.',
        placement: 'top',
      },
      {
        id: 'ana-submit',
        targetSelector: '[data-tour="analyses-submit"]',
        title: 'Check before paying',
        description:
          'Press Check Payment to spot pay-to-receive or pressure traps before you approve anything.',
        placement: 'top',
      },
      {
        id: 'ana-result',
        targetSelector: '[data-tour="analyses-result"]',
        title: 'Read your safety result',
        description:
          'See a clear Safe, Caution, or Hold result along with why it appeared and what to do next.',
        emptyStateDescription:
          'Run a check when you finish the tour to view your result right here.',
        placement: 'left',
      },
    ],
  },
  'intent-firewall': {
    id: 'intent-firewall',
    label: 'Payment Comparison Tour',
    steps: [
      {
        id: 'fw-expected',
        targetSelector: '[data-tour="firewall-expected"]',
        title: 'What you expected',
        description:
          'Choose whether you expected money IN or money OUT and enter your expected amount and recipient.',
        placement: 'right',
      },
      {
        id: 'fw-proposed',
        targetSelector: '[data-tour="firewall-proposed"]',
        title: 'What the payment screen shows',
        description:
          'Enter the QR or payment request type, amount, and recipient name shown on screen.',
        placement: 'right',
      },
      {
        id: 'fw-compare',
        targetSelector: '[data-tour="firewall-comparison"]',
        title: 'Spot mismatches quickly',
        description:
          'Click Compare Payment Details to catch pay-to-receive conflicts, altered amounts, or personal accounts.',
        placement: 'bottom',
      },
      {
        id: 'fw-decisions',
        targetSelector: '[data-tour="firewall-sandbox"]',
        title: 'Practice a safe choice',
        description:
          'Practice pausing to verify or cancelling in this simulation where no real money moves.',
        placement: 'left',
      },
    ],
  },
  evidence: {
    id: 'evidence',
    label: 'Evidence Tour',
    steps: [
      {
        id: 'ev-select',
        targetSelector: '[data-tour="evidence-list"]',
        fallbackSelector: '[data-tour="evidence-empty"]',
        title: 'Pick a saved check',
        description:
          'Select any saved check here to see why its warning appeared.',
        emptyStateDescription:
          'Save a payment check first to inspect detailed reasons here.',
        placement: 'right',
      },
      {
        id: 'ev-graph',
        targetSelector: '[data-tour="evidence-graph"]',
        fallbackSelector: '[data-tour="evidence-empty"]',
        title: 'Trace the warning map',
        description:
          'Tap any node or switch to List View to follow your message to the verdict.',
        emptyStateDescription:
          'Once a check is saved, this visual map connects the message and warning reasons.',
        placement: 'top',
      },
      {
        id: 'ev-confirm',
        targetSelector: '[data-tour="evidence-confirm"]',
        fallbackSelector: '[data-tour="evidence-empty"]',
        title: 'Correct details if needed',
        description:
          'Save any confirmed direction, amount, or recipient corrections below.',
        emptyStateDescription:
          'Confirmation controls appear here once a check has been saved.',
        placement: 'top',
      },
    ],
  },
  alerts: {
    id: 'alerts',
    label: 'Alerts Tour',
    steps: [
      {
        id: 'al-filter',
        targetSelector: '[data-tour="alerts-header"]',
        title: 'Filter warnings by urgency',
        description:
          'Filter alerts to focus on urgent warnings from your payment checks.',
        placement: 'bottom',
      },
      {
        id: 'al-list',
        targetSelector: '[data-tour="alerts-list"]',
        title: 'Read what needs attention',
        description:
          'Expand an alert to see what happened, recommended steps, and the original check.',
        emptyStateDescription:
          'New warnings from your checks will appear in this list.',
        placement: 'top',
      },
      {
        id: 'al-reviewed',
        targetSelector: '[data-tour="alerts-mark-reviewed"]',
        fallbackSelector: '[data-tour="alerts-list"]',
        title: 'Track what you checked',
        description:
          'Marking an alert reviewed records locally that you saw it without touching bank systems.',
        emptyStateDescription:
          'Each alert lets you mark when you have reviewed it.',
        placement: 'left',
      },
    ],
  },
  resolution: {
    id: 'resolution',
    label: 'Case Report Tour',
    steps: [
      {
        id: 'res-stage-1',
        targetSelector: '[data-tour="resolution-stage-1"]',
        title: 'Stage 1 & 2: Describe & check',
        description:
          'Describe the issue to create a case and review any linked evidence in Stage 2.',
        placement: 'bottom',
      },
      {
        id: 'res-stage-3',
        targetSelector: '[data-tour="resolution-stage-3"]',
        fallbackSelector: '[data-tour="resolution-timeline"]',
        title: 'Stage 3: Prepare your report',
        description:
          'Edit your personal report draft cleanly and click Review My Report.',
        emptyStateDescription:
          'Create or select a case to prepare your personal report draft.',
        placement: 'top',
      },
      {
        id: 'res-stage-4',
        targetSelector: '[data-tour="resolution-stage-4"]',
        fallbackSelector: '[data-tour="resolution-timeline"]',
        title: 'Stage 4: Review & confirm',
        description:
          'Verify all report details and click Confirm Review & Save to unlock final status.',
        emptyStateDescription:
          'Confirm your reviewed report here before setting a final case status.',
        placement: 'top',
      },
      {
        id: 'res-stage-5',
        targetSelector: '[data-tour="resolution-stage-5"]',
        fallbackSelector: '[data-tour="resolution-timeline"]',
        title: 'Stage 5: Save & download',
        description:
          'Save the outcome locally or download your redacted report for 1930 or cybercrime.gov.in.',
        emptyStateDescription:
          'After confirming Stage 4 review, save your outcome and download the draft here.',
        placement: 'top',
      },
    ],
  },
  trustbot: {
    id: 'trustbot',
    label: 'TrustBot Guide',
    steps: [
      {
        id: 'bot-ask',
        targetSelector: '[data-tour="trustbot-launcher"]',
        title: 'Ask TrustBot anytime',
        description:
          'Open TrustBot to ask about suspicious payment requests or unclear warnings.',
        placement: 'top',
      },
      {
        id: 'bot-colors',
        targetSelector: '[data-tour="trustbot-launcher"]',
        title: 'Understand TrustBot states',
        description:
          'Blue checks your question, Amber advises caution, Red signals Hold, and Green shows no mismatch found.',
        placement: 'top',
      },
    ],
  },
};
