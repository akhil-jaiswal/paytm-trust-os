export type NavTab =
  | 'dashboard'
  | 'analyses'
  | 'intent-firewall'
  | 'evidence'
  | 'alerts'
  | 'resolution';

export type IntendedAction =
  | 'pay_merchant'
  | 'receive_payment'
  | 'receive_refund'
  | 'receive_prize'
  | 'kyc_update'
  | 'peer_transfer'
  | 'account_verification'
  | 'unknown';

export type VerdictLabel = 'SAFE' | 'CAUTION' | 'HOLD';

export type IntendedDirection = 'outgoing' | 'incoming' | 'none' | 'unknown';
export type RiskLevel = 'low' | 'medium' | 'high' | 'uncertain';
export type AssessmentState =
  | 'significant_discrepancy'
  | 'verification_recommended'
  | 'insufficient_information'
  | 'no_discrepancy_detected';
export type UncertaintyStatus = 'clear' | 'partial' | 'insufficient';
export type ProposedFlowType = 'pay_intent' | 'collect_request' | 'qr_scan' | 'mandate' | 'unknown';

export const PROPOSED_FLOW_LABELS: Record<ProposedFlowType, string> = {
  qr_scan: 'QR Payment',
  pay_intent: 'Payment Link',
  collect_request: 'Outgoing Payment Request',
  mandate: 'AutoPay Mandate',
  unknown: 'Payment Request',
};

export function formatProposedFlowLabel(flow: ProposedFlowType): string {
  return PROPOSED_FLOW_LABELS[flow] ?? 'Payment Request';
}
export type InputMode = 'text' | 'screenshot' | 'voice_transcript' | 'manual';
export type LanguageCode = 'auto' | 'en' | 'hi' | 'hinglish' | 'kn';
export type ResponseLanguage = 'auto' | 'en' | 'hi' | 'hinglish' | 'kn';
export type ChannelType = 'auto' | 'text' | 'conversation' | 'context';
export type AlertSeverity = 'high' | 'medium' | 'low';
export type AlertReviewStatus = 'unreviewed' | 'acknowledged' | 'escalated' | 'dismissed';
export type ResolutionStatus =
  | 'open'
  | 'verified_safe'
  | 'avoided_unsafe_payment'
  | 'reported_by_user'
  | 'closed';
export type SandboxDecision =
  | 'paused_to_verify'
  | 'cancelled_payment'
  | 'proceeded_in_simulation'
  | 'pending';

export interface ExtractedFinancialIntent {
  intended_action: IntendedAction;
  intended_direction: IntendedDirection;
  claimed_purpose: string;
  expected_outcome?: string | null;
  stated_amount_inr: number | null;
  stated_counterparty: string | null;
  stated_upi_id: string | null;
  detected_language?: string;
  urgency_pressure_detected: boolean;
  authority_impersonation_detected: boolean;
  secrecy_or_screen_share_detected: boolean;
  observed_facts?: string[];
  ai_interpretations?: string[];
  manipulation_tactics: string[];
  supporting_evidence_quotes: string[];
  missing_information?: string[];
  uncertainty_notes: string[];
  uncertainty_status?: UncertaintyStatus;
  confidence_score?: number;
  risk_level: RiskLevel;
  assessment_state?: AssessmentState;
  potential_risks?: string[];
  verification_guidance: string[];
  final_recommendation?: string | null;
  summary: string;
}

export interface TokenUsage {
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
}

export interface StageTimings {
  validation_ms: number;
  minimization_ms: number;
  ai_inference_ms: number;
  reconciliation_ms: number;
  total_ms: number;
}

export interface UserConfirmedDetails {
  confirmed_action?: IntendedAction | null;
  confirmed_direction?: IntendedDirection | null;
  confirmed_amount_inr?: number | null;
  confirmed_recipient?: string | null;
  confirmed_purpose?: string | null;
  user_notes?: string | null;
  confirmed_at?: string | null;
}

export interface MismatchItem {
  rule_code: string;
  category:
    | 'direction_mismatch'
    | 'amount_inconsistency'
    | 'recipient_inconsistency'
    | 'ambiguous_purpose'
    | 'missing_verification'
    | 'manipulation_signal';
  severity: AlertSeverity;
  title: string;
  explanation: string;
}

export interface ProposedTransactionInput {
  proposed_flow_type: ProposedFlowType;
  proposed_amount_inr: number | null;
  proposed_recipient_name: string | null;
  proposed_upi_id: string | null;
  proposed_note: string | null;
}

export interface ReconciliationRecord {
  id: string | null;
  analysis_id: string | null;
  intended_action: IntendedAction;
  intended_direction: IntendedDirection;
  intended_amount_inr: number | null;
  intended_recipient: string | null;
  proposed_flow_type: ProposedFlowType;
  proposed_amount_inr: number | null;
  proposed_recipient_name: string | null;
  proposed_upi_id: string | null;
  proposed_note: string | null;
  mismatch_detected: boolean;
  mismatches: MismatchItem[];
  overall_verdict:
    | 'mismatch_detected'
    | 'verification_required'
    | 'caution_incomplete'
    | 'no_rule_conflict_detected';
  assessment_state?: AssessmentState;
  verdict_label?: VerdictLabel | null;
  safety_disclaimer: string;
  sandbox_user_decision: SandboxDecision | null;
  created_at: string | null;
}

export interface AnalysisRecord {
  id: string | null;
  persisted: boolean;
  input_mode?: InputMode;
  channel: ChannelType;
  language: LanguageCode;
  detected_language?: string;
  response_language?: ResponseLanguage;
  redaction_applied: boolean;
  redacted_fields: string[];
  input_excerpt: string;
  has_image?: boolean;
  image_mime_type?: string | null;
  image_sha256?: string | null;
  ai_provider: string;
  ai_model: string;
  ai_latency_ms: number;
  token_usage?: TokenUsage | null;
  stage_timings_ms?: StageTimings | null;
  extracted_intent: ExtractedFinancialIntent;
  user_confirmed_details?: UserConfirmedDetails | null;
  risk_level: RiskLevel;
  assessment_state?: AssessmentState;
  verdict_label?: VerdictLabel | null;
  assessment_authority?: 'ai_assessment' | 'deterministic_firewall';
  flagged: boolean;
  detected_urls?: string[];
  reconciliation: ReconciliationRecord | null;
  created_at: string;
}

export interface RiskAlert {
  id: string;
  analysis_id: string | null;
  reconciliation_id: string | null;
  severity: AlertSeverity;
  discrepancy_category?: string;
  title: string;
  summary: string;
  evidence_reference?: string | null;
  verification_guidance?: string[];
  review_status: AlertReviewStatus;
  created_at: string;
  updated_at: string;
}

export interface ResolutionCase {
  id: string;
  analysis_id: string | null;
  reconciliation_id: string | null;
  incident_description: string;
  complaint_draft: string;
  status: ResolutionStatus;
  workflow_stage?: number;
  draft_reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type ScamCategory =
  | 'pay_to_receive'
  | 'investment'
  | 'digital_arrest'
  | 'accidental_transfer'
  | 'other';

export interface ReportEmailPreparePayload {
  source_type: 'session_analysis' | 'manual_real';
  analysis_id?: string | null;
  reconciliation_id?: string | null;
  scam_category: ScamCategory;
  story: string;
  money_lost: boolean;
  amount_inr?: string | null;
  transaction_date?: string | null;
  transaction_reference?: string | null;
  payment_app?: string | null;
  recipient_details?: string | null;
  sender_name?: string | null;
  additional_context?: string | null;
  confirmed_attachments?: string[];
  consent_ai: boolean;
}

export interface ChecklistCategoryStatus {
  category: string;
  provided: string[];
  missing: string[];
  optional_or_na: string[];
}

export interface ReportEmailPrepareResponse {
  detected_language: string;
  incident_type?: string | null;
  recommended_recipient?: string | null;
  auto_populated_fields?: string[];
  extracted_facts: string[];
  missing_information: string[];
  information_checklist?: ChecklistCategoryStatus[];
  important_next_steps?: string[];
  email_subject: string;
  email_body: string;
  official_recipient_guidance: string;
  firewall_verdict_preserved: string | null;
  ai_provider: string;
  ai_model: string;
  ai_latency_ms: number;
}

export interface DashboardStats {
  workspace_code: string;
  total_analyses: number;
  flagged_cases: number;
  intent_mismatches: number;
  total_reconciliations: number;
  resolved_cases: number;
  resolvable_cases: number;
  resolution_rate: number | null;
  unreviewed_alerts: number;
}

export interface SessionStatus {
  workspace_code: string;
  ai_configured: boolean;
  ai_provider: string;
  ai_model: string;
  prototype_label: string;
  disclaimer: string;
}

export interface AnalyzeTextPayload {
  text: string;
  channel: ChannelType;
  input_mode?: InputMode;
  language: LanguageCode;
  response_language?: ResponseLanguage;
  consent_ai: boolean;
  consent_persist: boolean;
  proposed_transaction?: ProposedTransactionInput | null;
}

export interface AnalyzeMultimodalPayload {
  text: string;
  screenshot: File | null;
  synthetic_screenshot_confirmed: boolean;
  input_mode: InputMode;
  channel: ChannelType;
  language: LanguageCode;
  response_language: ResponseLanguage;
  consent_ai: boolean;
  consent_persist: boolean;
  proposed_transaction?: ProposedTransactionInput | null;
}

export interface ReconcilePayload {
  analysis_id?: string | null;
  intended_action: IntendedAction;
  intended_direction: IntendedDirection;
  intended_amount_inr: number | null;
  intended_recipient: string | null;
  proposed_flow_type: ProposedFlowType;
  proposed_amount_inr: number | null;
  proposed_recipient_name: string | null;
  proposed_upi_id: string | null;
  proposed_note: string | null;
  context_notes?: string | null;
}

export type TrustBotSafetyState = 'cyan' | 'blue' | 'green' | 'amber' | 'red' | 'grey';
export type TrustBotActivity = 'idle' | 'listening' | 'processing' | 'speaking';

export interface PendingComplaintHandoff {
  id: string;
  draft: string;
  analysis_id: string | null;
  reconciliation_id: string | null;
  created_at: string;
}

export interface TrustBotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  safety_state?: TrustBotSafetyState;
  suggested_workspace?: NavTab | null;
  verification_steps?: string[];
  uncertainty_note?: string | null;
  analysis_id?: string | null;
  reconciliation_id?: string | null;
  ai_latency_ms?: number;
  created_at: string;
}

export interface TrustBotChatResponse {
  reply: string;
  safety_state: TrustBotSafetyState;
  status_label: string;
  suggested_workspace: NavTab | null;
  verification_steps: string[];
  uncertainty_note: string | null;
  ai_provider: string;
  ai_model: string;
  ai_latency_ms: number;
}

export interface TrustBotStatus {
  ai_configured: boolean;
  ai_provider: string;
  ai_model: string;
  reputation_configured: boolean;
  reputation_provider: string;
  workspace_code: string;
}
