import type {
  AlertReviewStatus,
  AlertSeverity,
  AnalysisRecord,
  AnalyzeMultimodalPayload,
  AnalyzeTextPayload,
  DashboardStats,
  ReconcilePayload,
  ReconciliationRecord,
  ResolutionCase,
  ResolutionStatus,
  RiskAlert,
  SandboxDecision,
  SessionStatus,
  TrustBotChatResponse,
  TrustBotStatus,
  UserConfirmedDetails,
} from '../types/trust';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;

  constructor(status: number, code: string, message: string, retryable = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${path}`;
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: {
        ...(!isFormData && init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the Paytm Trust OS backend API. Verify the backend server is running and retry.',
      true,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const errObj = data?.error ?? data?.detail ?? {};
    throw new ApiError(
      response.status,
      String(errObj.code ?? `HTTP_${response.status}`),
      String(errObj.message ?? `Request failed with status ${response.status}`),
      Boolean(errObj.retryable ?? response.status >= 500),
    );
  }

  return data as T;
}

export const trustApi = {
  getSession: () => request<SessionStatus>('/api/v1/session'),
  resetSession: () => request<SessionStatus>('/api/v1/session/reset', { method: 'POST' }),
  clearSessionData: () => request<void>('/api/v1/session/data', { method: 'DELETE' }),
  getDashboardStats: () => request<DashboardStats>('/api/v1/dashboard/stats'),

  analyzeText: (payload: AnalyzeTextPayload) =>
    request<AnalysisRecord>('/api/v1/analyses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  analyzeMultimodal: (payload: AnalyzeMultimodalPayload) => {
    const form = new FormData();
    form.append('text', payload.text);
    form.append('input_mode', payload.input_mode);
    form.append('channel', payload.channel);
    form.append('language', payload.language);
    form.append('response_language', payload.response_language);
    form.append('consent_ai', String(payload.consent_ai));
    form.append('consent_persist', String(payload.consent_persist));
    form.append('synthetic_screenshot_confirmed', String(payload.synthetic_screenshot_confirmed));
    if (payload.proposed_transaction) {
      form.append('proposed_transaction_json', JSON.stringify(payload.proposed_transaction));
    }
    if (payload.screenshot) {
      form.append('screenshot', payload.screenshot);
    }
    return request<AnalysisRecord>('/api/v1/analyses/multimodal', {
      method: 'POST',
      body: form,
    });
  },
  confirmAnalysisDetails: (id: string, details: UserConfirmedDetails) =>
    request<AnalysisRecord>(`/api/v1/analyses/${id}/confirm`, {
      method: 'PATCH',
      body: JSON.stringify(details),
    }),
  listAnalyses: (params?: { search?: string; risk_level?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.risk_level) qs.set('risk_level', params.risk_level);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AnalysisRecord[]>(`/api/v1/analyses${suffix}`);
  },
  deleteAnalysis: (id: string) =>
    request<void>(`/api/v1/analyses/${id}`, { method: 'DELETE' }),
  getAnalysisExportUrl: (id: string) => `${API_BASE}/api/v1/analyses/${id}/export`,

  evaluateReconciliationStateless: (payload: ReconcilePayload) =>
    request<ReconciliationRecord>('/api/v1/reconciliations/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runReconciliation: (payload: ReconcilePayload) =>
    request<ReconciliationRecord>('/api/v1/reconciliations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listReconciliations: () => request<ReconciliationRecord[]>('/api/v1/reconciliations'),
  updateSandboxDecision: (id: string, decision: SandboxDecision) =>
    request<ReconciliationRecord>(`/api/v1/reconciliations/${id}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ decision }),
    }),

  listAlerts: (severity?: AlertSeverity) => {
    const suffix = severity ? `?severity=${severity}` : '';
    return request<RiskAlert[]>(`/api/v1/alerts${suffix}`);
  },
  updateAlertStatus: (id: string, review_status: AlertReviewStatus) =>
    request<RiskAlert>(`/api/v1/alerts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ review_status }),
    }),

  listResolutions: () => request<ResolutionCase[]>('/api/v1/resolutions'),
  createResolution: (payload: {
    incident_description: string;
    complaint_draft?: string;
    analysis_id?: string | null;
    reconciliation_id?: string | null;
  }) =>
    request<ResolutionCase>('/api/v1/resolutions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateResolution: (
    id: string,
    payload: {
      incident_description?: string;
      complaint_draft?: string;
      status?: ResolutionStatus;
      workflow_stage?: number;
      confirm_review?: boolean;
    },
  ) =>
    request<ResolutionCase>(`/api/v1/resolutions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteResolution: (id: string) =>
    request<void>(`/api/v1/resolutions/${id}`, { method: 'DELETE' }),
  getResolutionExportUrl: (id: string) => `${API_BASE}/api/v1/resolutions/${id}/export`,
  prepareReportEmail: (payload: import('../types/trust').ReportEmailPreparePayload) =>
    request<import('../types/trust').ReportEmailPrepareResponse>('/api/v1/resolutions/prepare-email', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTrustBotStatus: () => request<TrustBotStatus>('/api/v1/trustbot/status'),
  trustBotChat: (payload: {
    message: string;
    active_workspace: string;
    response_language: string;
    consent_ai: boolean;
    include_session_context: boolean;
    history: { role: 'user' | 'assistant'; content: string }[];
    latest_url_summary?: string | null;
    analysis_id?: string | null;
    reconciliation_id?: string | null;
  }) =>
    request<TrustBotChatResponse>('/api/v1/trustbot/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
