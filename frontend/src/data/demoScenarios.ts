import type { ChannelType, LanguageCode, ReconcilePayload } from '../types/trust';

export interface AnalysisSampleScenario {
  id: string;
  label: string;
  language: LanguageCode;
  channel: ChannelType;
  text: string;
}

export const ANALYSIS_SAMPLE_SCENARIOS: AnalysisSampleScenario[] = [
  {
    id: 'refund-collect',
    label: 'Refund Collect Trap (English)',
    language: 'en',
    channel: 'conversation',
    text: 'Buyer on classifieds: "I have sent INR 2,500 via Paytm for the study table. Check your UPI app now and click Approve on the ₹2,500 request and enter your UPI PIN to receive the money immediately. Do not tell anyone, offer expires in 3 minutes."',
  },
  {
    id: 'kyc-hinglish',
    label: 'Urgent KYC Call (Hinglish)',
    language: 'hinglish',
    channel: 'text',
    text: 'Paytm KYC Support Alert: Aapka wallet 2 ghante mein block ho jayega. Turant AnyDesk download karein aur verification code 482190 share karein ya ₹1,999 verification charge rahul.support99@okaxis par approve karein.',
  },
  {
    id: 'kannada-prize',
    label: 'Cashback Claim (Kannada)',
    language: 'kn',
    channel: 'text',
    text: 'ಅಭಿನಂದನೆಗಳು! ನೀವು ₹5,000 ಕ್ಯಾಶ್‌ಬ್ಯಾಕ್ ಗೆದ್ದಿದ್ದೀರಿ. ಹಣ ಪಡೆಯಲು ತಕ್ಷಣ UPI Collect ವಿನಂತಿಯನ್ನು ಅನುಮೋದಿಸಿ ಮತ್ತು ನಿಮ್ಮ ಪಿನ್ ನಮೂದಿಸಿ.',
  },
  {
    id: 'legit-cafe',
    label: 'Legitimate Cafe Bill (English)',
    language: 'en',
    channel: 'context',
    text: 'I am standing at Third Wave Coffee Indiranagar counter paying INR 340 for two coffees by scanning their printed counter QR code.',
  },
];

export interface FirewallSimulationPreset {
  id: string;
  label: string;
  description: string;
  payload: ReconcilePayload;
}

export const FIREWALL_SIMULATION_PRESETS: FirewallSimulationPreset[] = [
  {
    id: 'sim-refund-trap',
    label: 'Refund Collect Trap',
    description: 'User expects to receive a ₹2,500 refund, but proposed flow is a UPI Collect debit.',
    payload: {
      intended_action: 'receive_refund',
      intended_direction: 'incoming',
      intended_amount_inr: 2500,
      intended_recipient: 'Classifieds Buyer Refund',
      proposed_flow_type: 'collect_request',
      proposed_amount_inr: 2500,
      proposed_recipient_name: 'Vikram S.',
      proposed_upi_id: 'vikram.pay91@okaxis',
      proposed_note: 'Approve to receive refund',
      context_notes: 'Urgent 3 minute expiry claimed on phone call.',
    },
  },
  {
    id: 'sim-amount-tamper',
    label: 'Amount & Recipient Tamper',
    description: 'User intends to pay ₹450 to BESCOM Electricity, but flow requests ₹4,500 to a personal VPA.',
    payload: {
      intended_action: 'pay_merchant',
      intended_direction: 'outgoing',
      intended_amount_inr: 450,
      intended_recipient: 'BESCOM Electricity',
      proposed_flow_type: 'pay_intent',
      proposed_amount_inr: 4500,
      proposed_recipient_name: 'Ramesh Kumar',
      proposed_upi_id: 'ramesh.k88@ybl',
      proposed_note: 'Bill urgent disconnection avoid',
      context_notes: 'SMS threatened power disconnection tonight.',
    },
  },
  {
    id: 'sim-kyc-mandate',
    label: 'Fake KYC Mandate',
    description: 'Caller claims Paytm KYC check requires authorizing an auto-debit mandate.',
    payload: {
      intended_action: 'kyc_update',
      intended_direction: 'none',
      intended_amount_inr: 0,
      intended_recipient: 'Paytm Official KYC',
      proposed_flow_type: 'mandate',
      proposed_amount_inr: 1999,
      proposed_recipient_name: 'Support Helpdesk',
      proposed_upi_id: 'helpdesk.verify@okicici',
      proposed_note: 'KYC verification',
      context_notes: 'Caller asked to install screen sharing app.',
    },
  },
  {
    id: 'sim-merchant-clean',
    label: 'In-Person Merchant QR',
    description: 'Customer pays ₹340 at cafe counter with matching recipient and amount.',
    payload: {
      intended_action: 'pay_merchant',
      intended_direction: 'outgoing',
      intended_amount_inr: 340,
      intended_recipient: 'Third Wave Coffee',
      proposed_flow_type: 'qr_scan',
      proposed_amount_inr: 340,
      proposed_recipient_name: 'Third Wave Coffee Roasters',
      proposed_upi_id: 'thirdwavecoffee@paytm',
      proposed_note: 'Indiranagar coffee order #204',
      context_notes: null,
    },
  },
];
