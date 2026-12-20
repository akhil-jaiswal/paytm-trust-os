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
    id: 'pay-to-receive',
    label: 'Pay-to-Receive QR / Link Trap (English)',
    language: 'en',
    channel: 'conversation',
    text: 'Buyer on classifieds: "I have sent INR 2,500 for the study table. Scan this QR code or open the payment link and enter your UPI PIN to receive your ₹2,500 payment immediately. Offer expires in 3 minutes."',
  },
  {
    id: 'digital-arrest-hinglish',
    label: 'Digital Arrest / KYC Pressure (Hinglish)',
    language: 'hinglish',
    channel: 'text',
    text: 'Paytm KYC & Cyber Alert: Aapka account 2 ghante mein suspend aur digital arrest notice issue hoga. Turant ₹1,999 verification transfer personal ID rahul.support99@okaxis par approve karein.',
  },
  {
    id: 'investment-kannada',
    label: 'Cashback Payment-Link Trap (Kannada)',
    language: 'kn',
    channel: 'text',
    text: 'ಅಭಿನಂದನೆಗಳು! ನೀವು ₹5,000 ಕ್ಯಾಶ್‌ಬ್ಯಾಕ್ ಗೆದ್ದಿದ್ದೀರಿ. ಹಣ ಪಡೆಯಲು ತಕ್ಷಣ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಅನುಮೋದಿಸಿ ಮತ್ತು ನಿಮ್ಮ ಪಿನ್ ನಮೂದಿಸಿ.',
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
    label: 'Pay-to-Receive QR / Link',
    description: 'User expects money IN (₹2,500 sale payment), but the QR code or payment link charges money OUT.',
    payload: {
      intended_action: 'receive_payment',
      intended_direction: 'incoming',
      intended_amount_inr: 2500,
      intended_recipient: 'Classifieds Buyer',
      proposed_flow_type: 'qr_scan',
      proposed_amount_inr: 2500,
      proposed_recipient_name: 'Vikram S.',
      proposed_upi_id: 'vikram.pay91@okaxis',
      proposed_note: 'Approve QR payment to receive sale payment',
      context_notes: 'Urgent 3 minute expiry claimed on phone call.',
    },
  },
  {
    id: 'sim-investment-trap',
    label: 'Investment / Personal Account',
    description: 'Victim pressured to send ₹4,500 to a personal account promising guaranteed investment returns.',
    payload: {
      intended_action: 'pay_merchant',
      intended_direction: 'outgoing',
      intended_amount_inr: 450,
      intended_recipient: 'SEBI Registered Desk',
      proposed_flow_type: 'pay_intent',
      proposed_amount_inr: 4500,
      proposed_recipient_name: 'Arjun Trades',
      proposed_upi_id: 'arjun.trades88@ybl',
      proposed_note: 'Guaranteed return VIP investment deposit',
      context_notes: 'Caller promised guaranteed returns and pressured urgent payment to personal account.',
    },
  },
  {
    id: 'sim-digital-arrest',
    label: 'Digital Arrest / Fake KYC',
    description: 'Caller threatens digital arrest or KYC block unless money is paid to an individual handle.',
    payload: {
      intended_action: 'kyc_update',
      intended_direction: 'none',
      intended_amount_inr: 0,
      intended_recipient: 'Paytm Official KYC',
      proposed_flow_type: 'pay_intent',
      proposed_amount_inr: 1999,
      proposed_recipient_name: 'Support Officer',
      proposed_upi_id: 'officer.verify@okicici',
      proposed_note: 'Urgent verification clearance',
      context_notes: 'Caller threatened digital arrest and asked for urgent transfer.',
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
