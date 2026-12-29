import { GoogleGenAI } from '@google/genai';
import type {
  ClassifiedDocumentType,
  DocumentValidationReport,
  StructuredExtractionPayload,
} from '../../../src/types/extraction.ts';
import type { SupportedMimeType } from '../middleware/uploadValidation.ts';
import {
  GEMINI_CLASSIFICATION_JSON_SCHEMA,
  GEMINI_EXTRACTION_JSON_SCHEMA,
  safeParseClassificationJson,
  safeParseExtractionJson,
} from '../schemas/extractionSchema.ts';
import { validateStructuredExtraction } from './validationService.ts';

const DEFAULT_MODEL = 'gemini-helium';
const REQUEST_TIMEOUT_MS = 60_000;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const CACHE_MAX_ENTRIES = 100;

export class GeminiServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false
  ) {
    super(message);
    this.name = 'GeminiServiceError';
  }
}

interface CacheEntry {
  createdAt: number;
  data: {
    extraction: StructuredExtractionPayload;
    validation: DocumentValidationReport;
    model: string;
    documentHash: string;
  };
}

const extractionCache = new Map<string, CacheEntry>();

export function getConfiguredModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_MODEL;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

let cachedClient: GoogleGenAI | null = null;
let cachedKeyRef: string | undefined;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      503,
      'GEMINI_NOT_CONFIGURED',
      'Live Gemini AI processing is unavailable because GEMINI_API_KEY is not configured on the server.',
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

function buildContentBlock(mimeType: SupportedMimeType, base64Data: string) {
  if (mimeType === 'application/pdf') {
    return {
      type: 'document' as const,
      mime_type: 'application/pdf',
      data: base64Data,
    };
  }
  return {
    type: 'image' as const,
    mime_type: mimeType,
    data: base64Data,
  };
}

function classifyUpstreamError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;

  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new GeminiServiceError(
      504,
      'GEMINI_TIMEOUT',
      'Document analysis timed out. Please retry with a smaller or clearer file.',
      true
    );
  }

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return new GeminiServiceError(
      403,
      'GEMINI_AUTH_FAILED',
      'Gemini API authentication failed. Please check GEMINI_API_KEY in Settings > Secrets.',
      false
    );
  }

  if (lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('429')) {
    return new GeminiServiceError(
      429,
      'GEMINI_QUOTA_EXCEEDED',
      'Gemini API quota or rate limit exceeded. Wait briefly or review your API tier in Settings > Secrets.',
      true
    );
  }

  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiServiceError(
      404,
      'GEMINI_MODEL_NOT_FOUND',
      `Configured Gemini model "${getConfiguredModel()}" was not found or is unavailable.`,
      false
    );
  }

  if (lower.includes('503') || lower.includes('502') || lower.includes('unavailable')) {
    return new GeminiServiceError(
      503,
      'GEMINI_UNAVAILABLE',
      'Gemini service is temporarily unavailable. Please retry in a moment.',
      true
    );
  }

  return new GeminiServiceError(
    502,
    'GEMINI_PROCESSING_ERROR',
    'Unable to extract document data right now. Please retry or review manually.',
    true
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Gemini request timeout exceeded')),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: GeminiServiceError | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const classified = classifyUpstreamError(err);
      lastError = classified;
      if (!classified.retryable || attempt === maxRetries) {
        throw classified;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError ?? new GeminiServiceError(500, 'UNKNOWN_ERROR', 'Unexpected processing failure.');
}

const EXTRACTION_SYSTEM_INSTRUCTION = `You are a precision financial document extraction engine for BILLWISE AI.
Analyse the provided document image or PDF carefully and return ONLY valid JSON matching the requested schema.

Strict extraction rules:
1. Classify documentType accurately as one of: "invoice", "receipt", "credit_note", "purchase_order", "other", or "unknown".
2. If the file is NOT a financial document (for example a random photo, blank page, unreadable blur, or unrelated form), set isSupportedFinancialDocument to false, explain clearly in unsupportedReason, and keep numeric/string fields null rather than inventing values.
3. NEVER invent, guess, or fabricate values not visibly present on the document.
4. For unavailable fields, return null. Strictly distinguish null (missing/not shown) from 0 (genuinely printed as zero).
5. Preserve exact printed numbers and do NOT alter subtotal, tax, discount, or totalAmount to force reconciliation.
6. Use ISO YYYY-MM-DD for all dates when legible.
7. Use ISO 4217 3-letter uppercase currency codes (e.g., "LKR", "USD", "EUR", "GBP").
8. Populate purchaseCategory with one of: "Food & Dining", "Transportation", "Office Supplies", "Software & Technology", "Utilities", "Healthcare", "Travel", or "Other" when inferable from line items or merchant.
9. Provide honest confidence estimates between 0.0 and 1.0 (overall and per field). Clearly note these reflect reading clarity, not certainty.
10. List missing critical field names in missingFields and any legibility, language, or reconciliation caveats in warnings.`;

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of extractionCache.entries()) {
    if (now - v.createdAt > CACHE_TTL_MS) {
      extractionCache.delete(k);
    }
  }
  while (extractionCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = extractionCache.keys().next().value;
    if (!oldestKey) break;
    extractionCache.delete(oldestKey);
  }
}

export async function extractDocumentWithGemini(params: {
  buffer: Buffer;
  mimeType: SupportedMimeType;
  fileName: string;
  documentHash: string;
  ownerUid: string;
  workspaceId?: string;
  requestedType?: 'auto' | 'invoice' | 'receipt';
  forceReprocess?: boolean;
}) {
  const model = getConfiguredModel();
  const scope = `${params.ownerUid}:${params.workspaceId ?? 'personal'}`;
  const cacheKey = `${scope}:${params.documentHash}:${params.requestedType ?? 'auto'}:${model}`;

  if (!params.forceReprocess) {
    const cached = extractionCache.get(cacheKey);
    if (cached && Date.now() - cached.createdAt < CACHE_TTL_MS) {
      return {
        ...cached.data,
        cached: true,
      };
    }
  }

  const ai = getClient();
  const base64Data = params.buffer.toString('base64');
  const hint =
    params.requestedType && params.requestedType !== 'auto'
      ? `The user indicated this document is likely a "${params.requestedType}". Verify against the actual document contents.`
      : 'Automatically detect whether this document is an invoice, receipt, credit note, purchase order, other, or unknown.';

  const rawText = await callWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction: EXTRACTION_SYSTEM_INSTRUCTION,
        input: [
          buildContentBlock(params.mimeType, base64Data),
          {
            type: 'text',
            text: `Extract all structured financial information from this uploaded document (${params.fileName.replace(/[^\w.\- ]/g, '').slice(0, 80)}). ${hint}`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: GEMINI_EXTRACTION_JSON_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      }),
      REQUEST_TIMEOUT_MS
    );

    if (!interaction.output_text) {
      throw new GeminiServiceError(
        502,
        'EMPTY_AI_RESPONSE',
        'Gemini returned no structured output for this document.',
        true
      );
    }

    return interaction.output_text;
  }, 2);

  let extraction: StructuredExtractionPayload;
  try {
    extraction = safeParseExtractionJson(rawText);
  } catch (parseErr) {
    throw new GeminiServiceError(
      502,
      'INVALID_JSON_RESPONSE',
      parseErr instanceof Error ? parseErr.message : 'Invalid structured response from Gemini.',
      true
    );
  }

  const validation = validateStructuredExtraction(extraction);

  const payload = {
    extraction,
    validation,
    model,
    documentHash: params.documentHash,
    cached: false,
  };

  pruneCache();
  extractionCache.set(cacheKey, {
    createdAt: Date.now(),
    data: {
      extraction,
      validation,
      model,
      documentHash: params.documentHash,
    },
  });

  return payload;
}

export async function classifyDocumentWithGemini(params: {
  buffer: Buffer;
  mimeType: SupportedMimeType;
  fileName: string;
}): Promise<{
  documentType: ClassifiedDocumentType;
  isSupportedFinancialDocument: boolean;
  confidence: number;
  reason: string | null;
  model: string;
}> {
  const ai = getClient();
  const model = getConfiguredModel();
  const base64Data = params.buffer.toString('base64');

  const rawText = await callWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        system_instruction:
          'Classify the uploaded document into exactly one type: invoice, receipt, credit_note, purchase_order, other, or unknown. Return valid JSON only.',
        input: [
          buildContentBlock(params.mimeType, base64Data),
          {
            type: 'text',
            text: `Classify this uploaded file (${params.fileName.replace(/[^\w.\- ]/g, '').slice(0, 80)}).`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: GEMINI_CLASSIFICATION_JSON_SCHEMA,
        },
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      }),
      30_000
    );

    if (!interaction.output_text) {
      throw new GeminiServiceError(502, 'EMPTY_AI_RESPONSE', 'Gemini returned no classification.', true);
    }
    return interaction.output_text;
  }, 1);

  const parsed = safeParseClassificationJson(rawText);
  return { ...parsed, model };
}
