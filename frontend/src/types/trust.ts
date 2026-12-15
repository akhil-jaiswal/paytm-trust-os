export type NavTab =
  | 'dashboard'
  | 'analyses'
  | 'intent-firewall'
  | 'evidence'
  | 'alerts'
  | 'resolution';

export type IntendedAction =
  | 'pay_merchant'
  | 'receive_refund'
  | 'receive_prize'
  | 'kyc_update'
  | 'peer_transfer'
  | 'account_verification'
  | 'unknown';

export type IntendedDirection = 'outgoing' | 'incoming' | 'none' | 'unknown';
export type RiskLevel = 'low' | 'medium' | 'high' | 'uncertain';
export type ProposedFlowType = 'pay_intent' | 'collect_request' | 'qr_scan' | 'mandate' | 'unknown';
export type LanguageCode = 'en' | 'hi' | 'hinglish' | 'kn';
export type ChannelType = 'text' | 'conversation' | 'context';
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
  stated_amount_inr: number | null;
  stated_counterparty: string | null;
  stated_upi_id: string | null;
  urgency_pressure_detected: boolean;
  authority_impersonation_detected: boolean;
  secrecy_or_screen_share_detected: boolean;
  manipulation_tactics: string[];
  supporting_evidence_quotes: string[];
  uncertainty_notes: string[];
  confidence_score: number;
  risk_level: RiskLevel;
  verification_guidance: string[];
  summary: string;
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
  safety_disclaimer: string;
  sandbox_user_decision: SandboxDecision | null;
  created_at: string | null;
}

export interface AnalysisRecord {
  id: string | null;
  persisted: boolean;
  channel: ChannelType;
  language: LanguageCode;
  redaction_applied: boolean;
  redacted_fields: string[];
  input_excerpt: string;
  ai_provider: string;
  ai_model: string;
  ai_latency_ms: number;
  extracted_intent: ExtractedFinancialIntent;
  risk_level: RiskLevel;
  flagged: boolean;
  reconciliation: ReconciliationRecord | null;
  created_at: string;
}

export interface RiskAlert {
  id: string;
  analysis_id: string | null;
  reconciliation_id: string | null;
  severity: AlertSeverity;
  title: string;
  summary: string;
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
  created_at: string;
  updated_at: string;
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
  language: LanguageCode;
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
