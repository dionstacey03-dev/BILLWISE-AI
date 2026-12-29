import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { GeminiServiceError, getConfiguredModel } from './geminiService.ts';

const REQUEST_TIMEOUT_MS = 45_000;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CACHE_MAX_ENTRIES = 120;

const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Transportation',
  'Office Supplies',
  'Software & Technology',
  'Utilities',
  'Healthcare',
  'Travel',
  'Marketing',
  'Education',
  'Equipment',
  'Other',
] as const;

let cachedClient: GoogleGenAI | null = null;
let cachedKeyRef: string | undefined;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      503,
      'GEMINI_NOT_CONFIGURED',
      'AI financial intelligence is unavailable because GEMINI_API_KEY is not configured on the server.',
      false
    );
  }
  if (!cachedClient || cachedKeyRef !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKeyRef = apiKey;
  }
  return cachedClient;
}

// Tenant-scoped in-memory response cache & token usage tracker
const responseCache = new Map<string, { createdAt: number; payload: unknown }>();
const usageTracker = new Map<
  string,
  { requests: number; estimatedInputTokens: number; estimatedOutputTokens: number; lastRequestAt: string }
>();

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function recordUsage(scopeKey: string, inputTokens: number, outputTokens: number) {
  const current = usageTracker.get(scopeKey) ?? {
    requests: 0,
    estimatedInputTokens: 0,
    estimatedOutputTokens: 0,
    lastRequestAt: new Date().toISOString(),
  };
  current.requests += 1;
  current.estimatedInputTokens += inputTokens;
  current.estimatedOutputTokens += outputTokens;
  current.lastRequestAt = new Date().toISOString();
  usageTracker.set(scopeKey, current);
  if (usageTracker.size > 2000) {
    const firstKey = usageTracker.keys().next().value;
    if (firstKey) usageTracker.delete(firstKey);
  }
}

export function getIntelligenceUsage(ownerUid: string, workspaceId?: string) {
  const scopeKey = `${ownerUid}:${workspaceId ?? 'personal'}`;
  return (
    usageTracker.get(scopeKey) ?? {
      requests: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      lastRequestAt: null,
    }
  );
}

function cacheKey(ownerUid: string, workspaceId: string | undefined, namespace: string, content: string): string {
  const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 24);
  return `${ownerUid}:${workspaceId ?? 'personal'}:${namespace}:${getConfiguredModel()}:${hash}`;
}

function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
    responseCache.delete(key);
    return null;
  }
  return entry.payload as T;
}

function setCached(key: string, payload: unknown) {
  if (responseCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  responseCache.set(key, { createdAt: Date.now(), payload });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new GeminiServiceError(504, 'AI_TIMEOUT', 'AI analysis timed out. Please retry shortly.', true));
    }, ms);
    promise.then(
      (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function mapGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return new GeminiServiceError(429, 'AI_RATE_LIMITED', 'AI service quota temporarily reached. Please retry in a moment.', true);
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return new GeminiServiceError(503, 'AI_AUTH_ERROR', 'Server AI configuration could not authorize this request.', false);
  }
  return new GeminiServiceError(502, 'AI_UPSTREAM_ERROR', 'Unable to complete AI analysis right now. Please try again.', true);
}

function extractJsonText(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

const AssistantResponseSchema = z.object({
  answer: z.string().min(1).max(3500),
  dateRange: z.string().max(120).default('All authorized workspace records'),
  keyFigures: z
    .array(z.object({ label: z.string().max(80), value: z.string().max(80) }))
    .max(8)
    .default([]),
  supportingDocumentIds: z.array(z.string().max(128)).max(10).default([]),
  limitations: z.string().max(500).default('Based solely on uploaded workspace expense records.'),
  suggestedFollowUps: z.array(z.string().max(120)).max(4).default([]),
});

export async function askFinancialAssistantWithGemini(params: {
  ownerUid: string;
  workspaceId?: string;
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  context: Record<string, unknown>;
}) {
  const model = getConfiguredModel();
  const scopeKey = `${params.ownerUid}:${params.workspaceId ?? 'personal'}`;
  const validDocIds = new Set<string>();
  const ctxDocs = params.context.relevantDocuments;
  if (Array.isArray(ctxDocs)) {
    for (const d of ctxDocs) {
      if (d && typeof d === 'object' && 'id' in d && typeof (d as { id?: unknown }).id === 'string') {
        validDocIds.add((d as { id: string }).id);
      }
    }
  }
  const overdue = params.context.overdueInvoices;
  if (Array.isArray(overdue)) {
    for (const d of overdue) {
      if (d && typeof d === 'object' && 'id' in d && typeof (d as { id?: unknown }).id === 'string') {
        validDocIds.add((d as { id: string }).id);
      }
    }
  }

  const serializedContext = JSON.stringify(params.context);
  const recentHistory = params.history.slice(-6).map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 600)}`).join('\n');

  const prompt = [
    'Authorized Workspace Financial Context (JSON, strictly scoped to the signed-in user workspace):',
    serializedContext,
    recentHistory ? `\nRecent Conversation:\n${recentHistory}` : '',
    `\nUser Question:\n${params.question}`,
    '\nRespond ONLY with valid JSON matching the schema.',
  ].join('\n');

  const systemInstruction = [
    'You are the BILLWISE AI Financial Assistant.',
    'Answer strictly using the provided authorized workspace JSON context.',
    'Never invent documents, vendors, invoices, totals, or income figures.',
    'Clearly separate calculated facts from interpretations.',
    'If hasIncomeData is false and the user asks about income/profit, explicitly state that income records are not yet tracked.',
    'Always specify currencies (LKR or USD) and never silently add mixed currencies without noting the reference exchange rate.',
    'Only include document IDs in supportingDocumentIds that appear verbatim in the context.',
    'Keep answers concise, clear, and actionable for finance teams and individuals.',
  ].join(' ');

  const cKey = cacheKey(params.ownerUid, params.workspaceId, 'assistant', `${recentHistory}|${params.question}|${serializedContext}`);
  const hit = getCached<Record<string, unknown>>(cKey);
  if (hit) {
    return { ...hit, cached: true };
  }

  try {
    const ai = getClient();
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string' },
              dateRange: { type: 'string' },
              keyFigures: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { label: { type: 'string' }, value: { type: 'string' } },
                  required: ['label', 'value'],
                },
              },
              supportingDocumentIds: { type: 'array', items: { type: 'string' } },
              limitations: { type: 'string' },
              suggestedFollowUps: { type: 'array', items: { type: 'string' } },
            },
            required: ['answer', 'dateRange', 'keyFigures', 'supportingDocumentIds', 'limitations', 'suggestedFollowUps'],
          },
        },
      }),
      REQUEST_TIMEOUT_MS
    );

    const rawText = extractJsonText(interaction.output_text);
    const parsedJson = JSON.parse(rawText || '{}');
    const validated = AssistantResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new GeminiServiceError(502, 'INVALID_AI_RESPONSE', 'AI returned an unexpected response format. Please retry.', true);
    }

    // Filter out any hallucinated document IDs not present in the authorized context
    const safeDocIds = validated.data.supportingDocumentIds.filter((id) => validDocIds.has(id));
    const estIn = estimateTokens(systemInstruction + prompt);
    const estOut = estimateTokens(rawText);
    recordUsage(scopeKey, estIn, estOut);

    const payload = {
      ...validated.data,
      supportingDocumentIds: safeDocIds,
      model,
      generatedAt: new Date().toISOString(),
      usage: { estimatedInputTokens: estIn, estimatedOutputTokens: estOut, cached: false },
    };
    setCached(cKey, payload);
    return payload;
  } catch (err) {
    throw mapGeminiError(err);
  }
}

const AnomalyExplainSchema = z.object({
  explanations: z
    .array(
      z.object({
        id: z.string().max(160),
        explanation: z.string().max(600),
        suggestedAction: z.string().max(300),
      })
    )
    .max(20),
  summary: z.string().max(500),
});

export async function explainAnomaliesWithGemini(params: {
  ownerUid: string;
  workspaceId?: string;
  anomalies: {
    id: string;
    type: string;
    severity: string;
    title: string;
    currency: string;
    amount: number;
    baselineAmount: number;
    deviationPct: number | null;
    dateRange: string;
  }[];
}) {
  const model = getConfiguredModel();
  const scopeKey = `${params.ownerUid}:${params.workspaceId ?? 'personal'}`;
  const serialized = JSON.stringify(params.anomalies);
  const cKey = cacheKey(params.ownerUid, params.workspaceId, 'anomaly-explain', serialized);
  const hit = getCached<Record<string, unknown>>(cKey);
  if (hit) return { ...hit, cached: true };

  const systemInstruction = [
    'You are a careful financial analyst explaining statistically flagged expense patterns.',
    'NEVER label any transaction as fraudulent or illegal without proof.',
    'Use clear, objective language referencing exact numbers and baselines supplied.',
    'Provide practical next review steps for a finance team.',
  ].join(' ');

  try {
    const ai = getClient();
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: `Explain these statistically flagged spending anomalies in plain English:\n${serialized}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              explanations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    explanation: { type: 'string' },
                    suggestedAction: { type: 'string' },
                  },
                  required: ['id', 'explanation', 'suggestedAction'],
                },
              },
            },
            required: ['summary', 'explanations'],
          },
        },
      }),
      REQUEST_TIMEOUT_MS
    );

    const rawText = extractJsonText(interaction.output_text);
    const parsed = AnomalyExplainSchema.safeParse(JSON.parse(rawText || '{}'));
    if (!parsed.success) {
      throw new GeminiServiceError(502, 'INVALID_AI_RESPONSE', 'Unable to validate anomaly explanation response.', true);
    }

    const estIn = estimateTokens(systemInstruction + serialized);
    const estOut = estimateTokens(rawText);
    recordUsage(scopeKey, estIn, estOut);

    const payload = {
      ...parsed.data,
      model,
      generatedAt: new Date().toISOString(),
      usage: { estimatedInputTokens: estIn, estimatedOutputTokens: estOut },
    };
    setCached(cKey, payload);
    return payload;
  } catch (err) {
    throw mapGeminiError(err);
  }
}

const VendorSummarySchema = z.object({
  summary: z.string().max(700),
  keyObservations: z.array(z.string().max(220)).max(5),
  limitations: z.string().max(300),
});

export async function summarizeVendorWithGemini(params: {
  ownerUid: string;
  workspaceId?: string;
  vendorMetrics: Record<string, unknown>;
}) {
  const model = getConfiguredModel();
  const scopeKey = `${params.ownerUid}:${params.workspaceId ?? 'personal'}`;
  const serialized = JSON.stringify(params.vendorMetrics);
  const cKey = cacheKey(params.ownerUid, params.workspaceId, 'vendor-summary', serialized);
  const hit = getCached<Record<string, unknown>>(cKey);
  if (hit) return { ...hit, cached: true };

  const systemInstruction = [
    'Summarize the supplied vendor spending metrics accurately.',
    'Only make claims directly supported by the provided JSON figures.',
    'Specify currencies clearly and note any limitations when transaction count is small.',
  ].join(' ');

  try {
    const ai = getClient();
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: `Write a concise business vendor spending summary from these metrics:\n${serialized}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              keyObservations: { type: 'array', items: { type: 'string' } },
              limitations: { type: 'string' },
            },
            required: ['summary', 'keyObservations', 'limitations'],
          },
        },
      }),
      REQUEST_TIMEOUT_MS
    );

    const rawText = extractJsonText(interaction.output_text);
    const parsed = VendorSummarySchema.safeParse(JSON.parse(rawText || '{}'));
    if (!parsed.success) {
      throw new GeminiServiceError(502, 'INVALID_AI_RESPONSE', 'Unable to validate vendor summary response.', true);
    }

    const estIn = estimateTokens(systemInstruction + serialized);
    const estOut = estimateTokens(rawText);
    recordUsage(scopeKey, estIn, estOut);

    const payload = {
      ...parsed.data,
      model,
      generatedAt: new Date().toISOString(),
      usage: { estimatedInputTokens: estIn, estimatedOutputTokens: estOut },
    };
    setCached(cKey, payload);
    return payload;
  } catch (err) {
    throw mapGeminiError(err);
  }
}

const CategoryClassifySchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  confidence: z.number().min(0).max(100),
  reason: z.string().max(300),
});

export async function classifyCategoryWithGemini(params: {
  ownerUid: string;
  workspaceId?: string;
  document: {
    vendorName: string;
    fileName: string;
    notes?: string;
    lineItemDescriptions: string[];
  };
}) {
  const model = getConfiguredModel();
  const scopeKey = `${params.ownerUid}:${params.workspaceId ?? 'personal'}`;
  const serialized = JSON.stringify(params.document);
  const cKey = cacheKey(params.ownerUid, params.workspaceId, 'categorize', serialized);
  const hit = getCached<Record<string, unknown>>(cKey);
  if (hit) return { ...hit, cached: true };

  const systemInstruction = [
    `Classify this business expense into exactly one of: ${EXPENSE_CATEGORIES.join(', ')}.`,
    'Provide a numeric confidence estimate from 0 to 100 and a short reason referencing the supplied descriptions.',
  ].join(' ');

  try {
    const ai = getClient();
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: serialized,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              category: { type: 'string', enum: [...EXPENSE_CATEGORIES] },
              confidence: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['category', 'confidence', 'reason'],
          },
        },
      }),
      REQUEST_TIMEOUT_MS
    );

    const rawText = extractJsonText(interaction.output_text);
    const parsed = CategoryClassifySchema.safeParse(JSON.parse(rawText || '{}'));
    if (!parsed.success) {
      throw new GeminiServiceError(502, 'INVALID_AI_RESPONSE', 'Unable to validate category suggestion response.', true);
    }

    const estIn = estimateTokens(systemInstruction + serialized);
    const estOut = estimateTokens(rawText);
    recordUsage(scopeKey, estIn, estOut);

    const payload = {
      ...parsed.data,
      source: 'gemini_api' as const,
      model,
      generatedAt: new Date().toISOString(),
    };
    setCached(cKey, payload);
    return payload;
  } catch (err) {
    throw mapGeminiError(err);
  }
}

const ReportSpecSchema = z.object({
  reportType: z.enum([
    'expense_summary',
    'invoice_report',
    'receipt_report',
    'vendor_spending',
    'tax_report',
    'category_comparison',
  ]),
  title: z.string().min(1).max(120),
  currency: z.enum(['LKR', 'USD']),
  fromMonth: z.string().regex(/^\d{4}-\d{2}$/),
  toMonth: z.string().regex(/^\d{4}-\d{2}$/),
  paymentStatusFilter: z.enum(['all', 'paid', 'unpaid', 'partially_paid', 'overdue']).default('all'),
  categoryFilter: z.enum(['all', ...EXPENSE_CATEGORIES]).default('all'),
  explanation: z.string().max(400),
  limitations: z.string().max(300),
});

export async function generateNaturalLanguageReportSpec(params: {
  ownerUid: string;
  workspaceId?: string;
  requestText: string;
  defaultCurrency: 'LKR' | 'USD';
  availableFromMonth: string;
  availableToMonth: string;
}) {
  const model = getConfiguredModel();
  const scopeKey = `${params.ownerUid}:${params.workspaceId ?? 'personal'}`;
  const inputPayload = JSON.stringify({
    request: params.requestText,
    defaultCurrency: params.defaultCurrency,
    availableDateRange: { from: params.availableFromMonth, to: params.availableToMonth },
    referenceDate: new Date().toISOString().slice(0, 10),
  });

  const cKey = cacheKey(params.ownerUid, params.workspaceId, 'nl-report', inputPayload);
  const hit = getCached<Record<string, unknown>>(cKey);
  if (hit) return { ...hit, cached: true };

  const systemInstruction = [
    'Translate a user natural-language financial report request into a structured report specification.',
    'Use YYYY-MM format for fromMonth and toMonth grounded inside availableDateRange unless the user asks for a narrower period.',
    'If the user asks for unpaid/outstanding invoices, use reportType=invoice_report and paymentStatusFilter=unpaid (or overdue).',
    'If the user asks about categories, use reportType=category_comparison.',
    'If the user asks about tax/VAT, use reportType=tax_report.',
    'Keep explanation transparent and mention any assumption about currency or period.',
  ].join(' ');

  try {
    const ai = getClient();
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: inputPayload,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reportType: {
                type: 'string',
                enum: [
                  'expense_summary',
                  'invoice_report',
                  'receipt_report',
                  'vendor_spending',
                  'tax_report',
                  'category_comparison',
                ],
              },
              title: { type: 'string' },
              currency: { type: 'string', enum: ['LKR', 'USD'] },
              fromMonth: { type: 'string' },
              toMonth: { type: 'string' },
              paymentStatusFilter: {
                type: 'string',
                enum: ['all', 'paid', 'unpaid', 'partially_paid', 'overdue'],
              },
              categoryFilter: { type: 'string', enum: ['all', ...EXPENSE_CATEGORIES] },
              explanation: { type: 'string' },
              limitations: { type: 'string' },
            },
            required: [
              'reportType',
              'title',
              'currency',
              'fromMonth',
              'toMonth',
              'paymentStatusFilter',
              'categoryFilter',
              'explanation',
              'limitations',
            ],
          },
        },
      }),
      REQUEST_TIMEOUT_MS
    );

    const rawText = extractJsonText(interaction.output_text);
    const parsed = ReportSpecSchema.safeParse(JSON.parse(rawText || '{}'));
    if (!parsed.success) {
      throw new GeminiServiceError(502, 'INVALID_AI_RESPONSE', 'Could not interpret that report request cleanly. Try specifying a type and date range.', true);
    }

    const estIn = estimateTokens(systemInstruction + inputPayload);
    const estOut = estimateTokens(rawText);
    recordUsage(scopeKey, estIn, estOut);

    const payload = {
      spec: parsed.data,
      model,
      generatedAt: new Date().toISOString(),
      usage: { estimatedInputTokens: estIn, estimatedOutputTokens: estOut },
    };
    setCached(cKey, payload);
    return payload;
  } catch (err) {
    throw mapGeminiError(err);
  }
}
