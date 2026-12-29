import { auth } from '../lib/firebase';
import type { CurrencyCode, ExpenseCategory } from '../types';
import type {
  AssistantKeyFigure,
  CompactWorkspaceContext,
  NaturalLanguageReportSpec,
  SpendingAnomaly,
  VendorIntelligenceMetrics,
} from '../types/intelligence';
import { GeminiClientError } from './geminiService';

async function buildHeaders(workspaceId?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  if (workspaceId) {
    headers['X-Workspace-Id'] = workspaceId;
  }
  return headers;
}

async function postJson<T>(url: string, body: unknown, workspaceId?: string): Promise<T> {
  const headers = await buildHeaders(workspaceId);
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new GeminiClientError(
      data?.error?.code || 'INTELLIGENCE_ERROR',
      data?.error?.message || 'Unable to complete AI intelligence request.',
      res.status,
      Boolean(data?.error?.retryable)
    );
  }
  return data as T;
}

export interface AssistantApiResponse {
  answer: string;
  dateRange: string;
  keyFigures: AssistantKeyFigure[];
  supportingDocumentIds: string[];
  limitations: string;
  suggestedFollowUps: string[];
  model: string;
  generatedAt: string;
  cached?: boolean;
  usage?: {
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    cached?: boolean;
  };
}

export function askFinancialAssistant(params: {
  workspaceId?: string;
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  context: CompactWorkspaceContext;
}) {
  return postJson<AssistantApiResponse>(
    '/api/intelligence/assistant',
    {
      question: params.question,
      history: params.history,
      context: params.context,
    },
    params.workspaceId
  );
}

export function explainAnomaliesRemote(params: {
  workspaceId?: string;
  anomalies: SpendingAnomaly[];
}) {
  return postJson<{
    summary: string;
    explanations: { id: string; explanation: string; suggestedAction: string }[];
    model: string;
    generatedAt: string;
  }>(
    '/api/intelligence/anomalies/explain',
    {
      anomalies: params.anomalies.slice(0, 20).map((a) => ({
        id: a.id,
        type: a.type,
        severity: a.severity,
        title: a.title,
        currency: a.currency,
        amount: a.amount,
        baselineAmount: a.baselineAmount,
        deviationPct: a.deviationPct,
        dateRange: a.dateRange,
      })),
    },
    params.workspaceId
  );
}

export function summarizeVendorRemote(params: {
  workspaceId?: string;
  vendorMetrics: VendorIntelligenceMetrics;
}) {
  return postJson<{
    summary: string;
    keyObservations: string[];
    limitations: string;
    model: string;
    generatedAt: string;
  }>(
    '/api/intelligence/vendor/summary',
    { vendorMetrics: params.vendorMetrics },
    params.workspaceId
  );
}

export function classifyCategoryRemote(params: {
  workspaceId?: string;
  vendorName: string;
  fileName: string;
  notes?: string;
  lineItemDescriptions: string[];
}) {
  return postJson<{
    category: ExpenseCategory;
    confidence: number;
    reason: string;
    source: 'gemini_api';
    model: string;
    generatedAt: string;
  }>(
    '/api/intelligence/categorize',
    {
      vendorName: params.vendorName,
      fileName: params.fileName,
      notes: params.notes,
      lineItemDescriptions: params.lineItemDescriptions,
    },
    params.workspaceId
  );
}

export function generateReportSpecRemote(params: {
  workspaceId?: string;
  requestText: string;
  defaultCurrency: CurrencyCode;
  availableFromMonth: string;
  availableToMonth: string;
}) {
  return postJson<{
    spec: NaturalLanguageReportSpec;
    model: string;
    generatedAt: string;
  }>(
    '/api/intelligence/report/generate',
    {
      requestText: params.requestText,
      defaultCurrency: params.defaultCurrency,
      availableFromMonth: params.availableFromMonth,
      availableToMonth: params.availableToMonth,
    },
    params.workspaceId
  );
}
