import {
  AiBackendHealth,
  ClassifiedDocumentType,
  CurrencyCode,
  DocumentType,
  DocumentValidationReport,
  ExpenseCategory,
  ExtractionHistoryEntry,
  FieldConfidenceMap,
  FinancialDocument,
  GeminiExtractionResult,
  InvoicePaymentStatus,
  LiveProcessingStage,
  PaymentMethod,
  StructuredExtractionPayload,
} from '../types';
import { auth } from '../lib/firebase';
import {
  normalizeConfidencePercent,
  validateStructuredExtraction,
} from './documentValidationService';

async function buildAuthHeaders(workspaceId?: string, extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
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

export async function authorizeExportRemote(
  format: 'csv' | 'xlsx' | 'pdf',
  workspaceId?: string
): Promise<void> {
  const headers = await buildAuthHeaders(workspaceId, { 'Content-Type': 'application/json' });
  const res = await fetch('/api/exports/authorize', {
    method: 'POST',
    headers,
    body: JSON.stringify({ format }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new GeminiClientError(
      body?.error?.code || 'EXPORT_DENIED',
      body?.error?.message || 'Unable to authorize export right now.',
      res.status,
      res.status === 429
    );
  }
}

export interface ExtractionProgressEvent {
  stage: LiveProcessingStage;
  stageLabel: string;
  progress: number; // 0..100 used ONLY in demo mode; 0 (indeterminate) in live API mode
}

export class GeminiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly retryable = false
  ) {
    super(message);
    this.name = 'GeminiClientError';
  }
}

export interface GeminiDocumentService {
  readonly mode: 'demo_mock' | 'live_backend';
  extractDocument(
    input: {
      file?: File;
      fileName: string;
      mimeType: string;
      requestedType: 'auto' | DocumentType;
      workspaceId?: string;
      sampleKey?: 'synergy_invoice' | 'daily_grind_receipt';
      forceReprocess?: boolean;
      signal?: AbortSignal;
    },
    onProgress?: (event: ExtractionProgressEvent) => void
  ): Promise<GeminiExtractionResult>;
}

const VALID_CATEGORIES: ExpenseCategory[] = [
  'Food & Dining',
  'Transportation',
  'Office Supplies',
  'Software & Technology',
  'Utilities',
  'Healthcare',
  'Travel',
  'Other',
];

function normalizeCategory(raw: string | null | undefined): ExpenseCategory {
  if (!raw) return 'Other';
  const match = VALID_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  return match ?? 'Other';
}

function normalizePaymentMethod(raw: string | null | undefined): PaymentMethod {
  const lower = (raw ?? '').toLowerCase();
  if (lower.includes('bank') || lower.includes('wire') || lower.includes('ach')) return 'Bank Transfer';
  if (lower.includes('corp')) return 'Corporate Card';
  if (lower.includes('debit')) return 'Debit Card';
  if (lower.includes('credit') || lower.includes('visa') || lower.includes('master')) return 'Credit Card';
  if (lower.includes('cash')) return 'Cash';
  if (lower.includes('online') || lower.includes('paypal') || lower.includes('stripe')) return 'Online Payment';
  return 'Bank Transfer';
}

function normalizePaymentStatus(raw: string | null | undefined): InvoicePaymentStatus {
  if (raw === 'paid' || raw === 'unpaid' || raw === 'partially_paid' || raw === 'overdue') return raw;
  return 'unpaid';
}

function normalizeCurrency(raw: string | null | undefined): CurrencyCode {
  return raw?.toUpperCase() === 'LKR' ? 'LKR' : 'USD';
}

function mapStructuredToResult(
  extraction: StructuredExtractionPayload,
  validation: DocumentValidationReport,
  meta: { model: string; documentHash: string; cached?: boolean }
): GeminiExtractionResult {
  const fConf = extraction.confidence.fields || {};
  const overallPct = normalizeConfidencePercent(extraction.confidence.overall);

  const pickConf = (key: string, fallback = 0): number =>
    typeof fConf[key] === 'number' ? normalizeConfidencePercent(fConf[key]) : fallback;

  const isReceipt = extraction.documentType === 'receipt';
  const docType: DocumentType = isReceipt ? 'receipt' : 'invoice';
  const issueDate =
    extraction.document.invoiceDate ||
    extraction.document.date ||
    new Date().toISOString().slice(0, 10);

  const refNo =
    extraction.document.invoiceNumber ||
    extraction.document.receiptNumber ||
    extraction.document.referenceNumber ||
    '';

  const fieldConfidence: FieldConfidenceMap = {
    documentType: pickConf('documentType', overallPct),
    vendorName: extraction.vendor.name ? pickConf('vendorName', overallPct) : 0,
    invoiceNumber: refNo ? pickConf('invoiceNumber', overallPct) : 0,
    invoiceDate: extraction.document.invoiceDate || extraction.document.date ? pickConf('invoiceDate', overallPct) : 0,
    dueDate: extraction.document.dueDate ? pickConf('dueDate', overallPct) : 0,
    currency: extraction.document.currency ? pickConf('currency', overallPct) : 0,
    subtotal: extraction.financials.subtotal !== null ? pickConf('subtotal', overallPct) : 0,
    tax: extraction.financials.taxAmount !== null ? pickConf('taxAmount', overallPct) : 0,
    discount: extraction.financials.discount !== null ? pickConf('discount', overallPct) : 0,
    totalAmount: extraction.financials.totalAmount !== null ? pickConf('totalAmount', overallPct) : 0,
    paymentStatus: extraction.payment.status !== 'unknown' ? pickConf('paymentStatus', overallPct) : 0,
    paymentMethod: extraction.payment.method ? pickConf('paymentMethod', overallPct) : 0,
    vendorAddress: extraction.vendor.address ? pickConf('vendorAddress', overallPct) : 0,
    taxId: extraction.vendor.taxId ? pickConf('taxId', overallPct) : 0,
  };

  return {
    documentType: docType,
    classification: extraction.documentType,
    isSupported: extraction.isSupportedFinancialDocument && extraction.documentType !== 'unknown',
    unsupportedReason: extraction.unsupportedReason,
    vendorName: extraction.vendor.name ?? '',
    vendorAddress: extraction.vendor.address ?? '',
    taxId: extraction.vendor.taxId ?? '',
    invoiceNumber: refNo,
    invoiceDate: issueDate,
    dueDate: extraction.document.dueDate ?? undefined,
    currency: normalizeCurrency(extraction.document.currency),
    subtotal: extraction.financials.subtotal ?? 0,
    tax: extraction.financials.taxAmount ?? 0,
    discount: extraction.financials.discount ?? 0,
    serviceCharge: extraction.financials.serviceCharge,
    shippingCost: extraction.financials.shippingCost,
    totalAmount: extraction.financials.totalAmount ?? 0,
    paymentStatus: normalizePaymentStatus(extraction.payment.status),
    paymentMethod: normalizePaymentMethod(extraction.payment.method),
    expenseCategory: normalizeCategory(extraction.document.purchaseCategory),
    lineItems: (extraction.items || []).map((item, idx) => ({
      id: `li-ai-${Date.now()}-${idx}`,
      description: item.description ?? 'Line item',
      quantity: item.quantity ?? 1,
      unitPrice: item.unitPrice ?? 0,
      tax: item.tax ?? 0,
      discount: item.discount ?? null,
      total: item.lineTotal ?? Number(((item.quantity ?? 1) * (item.unitPrice ?? 0)).toFixed(2)),
    })),
    confidenceOverall: overallPct,
    fieldConfidence,
    missingFields: validation.missingRequiredFields,
    rawSource: 'gemini_api',
    model: meta.model,
    documentHash: meta.documentHash,
    cached: Boolean(meta.cached),
    structuredExtraction: extraction,
    validationReport: validation,
  };
}

export async function fetchAiBackendHealth(): Promise<AiBackendHealth> {
  try {
    const res = await fetch('/api/health', { method: 'GET' });
    if (!res.ok) throw new Error('Health endpoint unavailable');
    const data = await res.json();
    return {
      status: 'ok',
      geminiConfigured: Boolean(data.geminiConfigured),
      model: String(data.model || 'gemini-helium'),
      maxUploadMb: Number(data.maxUploadMb || 10),
      supportedMimeTypes: Array.isArray(data.supportedMimeTypes)
        ? data.supportedMimeTypes
        : ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    };
  } catch {
    return {
      status: 'offline',
      geminiConfigured: false,
      model: 'gemini-helium',
      maxUploadMb: 10,
      supportedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    };
  }
}

export async function classifyDocumentRemote(
  file: File,
  signal?: AbortSignal,
  workspaceId?: string
): Promise<{
  documentType: ClassifiedDocumentType;
  isSupportedFinancialDocument: boolean;
  confidence: number;
  reason: string | null;
  documentHash: string;
}> {
  const form = new FormData();
  form.append('file', file);
  const headers = await buildAuthHeaders(workspaceId);
  const res = await fetch('/api/documents/classify', {
    method: 'POST',
    headers,
    body: form,
    signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new GeminiClientError(
      data?.error?.code || 'CLASSIFY_FAILED',
      data?.error?.message || 'Document classification failed.',
      res.status,
      Boolean(data?.error?.retryable)
    );
  }
  return data;
}

export async function validateExtractionRemote(
  extraction: StructuredExtractionPayload,
  roundingTolerance?: number,
  workspaceId?: string
): Promise<DocumentValidationReport> {
  const headers = await buildAuthHeaders(workspaceId, { 'Content-Type': 'application/json' });
  const res = await fetch('/api/documents/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify({ extraction, roundingTolerance }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.validation) {
    return validateStructuredExtraction(extraction, { roundingTolerance });
  }
  return data.validation as DocumentValidationReport;
}

/**
 * Production backend-backed Gemini document intelligence client.
 * Never swallows errors or falls back to mock data silently.
 */
export class LiveGeminiDocumentService implements GeminiDocumentService {
  readonly mode = 'live_backend' as const;

  async extractDocument(
    input: {
      file?: File;
      fileName: string;
      mimeType: string;
      requestedType: 'auto' | DocumentType;
      workspaceId?: string;
      forceReprocess?: boolean;
      signal?: AbortSignal;
    },
    onProgress?: (event: ExtractionProgressEvent) => void
  ): Promise<GeminiExtractionResult> {
    if (!input.file) {
      throw new GeminiClientError(
        'MISSING_FILE',
        'Original file binary is required for live Gemini AI extraction.',
        400,
        false
      );
    }

    onProgress?.({ stage: 'uploading', stageLabel: 'Uploading document', progress: 0 });

    const formData = new FormData();
    formData.append('file', input.file);
    formData.append('requestedType', input.requestedType);
    if (input.forceReprocess) {
      formData.append('forceReprocess', 'true');
    }

    const endpoint = input.forceReprocess ? '/api/documents/reprocess' : '/api/documents/extract';

    onProgress?.({ stage: 'validating', stageLabel: 'Validating document', progress: 0 });

    const stageTimer1 = setTimeout(() => {
      onProgress?.({ stage: 'sending_to_gemini', stageLabel: 'Sending to Gemini', progress: 0 });
    }, 350);
    const stageTimer2 = setTimeout(() => {
      onProgress?.({ stage: 'analysing', stageLabel: 'Analysing document', progress: 0 });
    }, 1800);
    const stageTimer3 = setTimeout(() => {
      onProgress?.({ stage: 'extracting', stageLabel: 'Extracting financial details', progress: 0 });
    }, 4000);

    try {
      const headers = await buildAuthHeaders(input.workspaceId);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: formData,
        signal: input.signal,
      });

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new GeminiClientError(
          body?.error?.code || 'EXTRACTION_FAILED',
          body?.error?.message || `Document extraction failed (HTTP ${response.status}).`,
          response.status,
          Boolean(body?.error?.retryable)
        );
      }

      onProgress?.({
        stage: 'validating_results',
        stageLabel: 'Validating extracted information',
        progress: 0,
      });

      const extraction = body.extraction as StructuredExtractionPayload;
      const validation =
        (body.validation as DocumentValidationReport) ?? validateStructuredExtraction(extraction);

      const mapped = mapStructuredToResult(extraction, validation, {
        model: String(body.model || 'gemini-helium'),
        documentHash: String(body.documentHash || ''),
        cached: Boolean(body.cached),
      });

      onProgress?.({
        stage: mapped.isSupported === false ? 'unsupported' : 'ready',
        stageLabel:
          mapped.isSupported === false
            ? 'Unsupported document detected'
            : mapped.cached
              ? 'Ready for review (cached result)'
              : 'Ready for review',
        progress: 100,
      });

      return mapped;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onProgress?.({ stage: 'cancelled', stageLabel: 'Processing cancelled', progress: 0 });
        throw new GeminiClientError('CANCELLED', 'Document processing was cancelled.', 499, true);
      }
      if (err instanceof GeminiClientError) throw err;
      throw new GeminiClientError(
        'NETWORK_ERROR',
        'Could not reach the BILLWISE AI backend server. Ensure the server is running.',
        0,
        true
      );
    } finally {
      clearTimeout(stageTimer1);
      clearTimeout(stageTimer2);
      clearTimeout(stageTimer3);
    }
  }
}

const fullConfidence = (val: number): FieldConfidenceMap => ({
  documentType: Math.min(99, val + 2),
  vendorName: val,
  invoiceNumber: Math.max(72, val - 3),
  invoiceDate: Math.min(99, val + 1),
  dueDate: Math.max(60, val - 8),
  currency: 99,
  subtotal: val,
  tax: Math.max(70, val - 4),
  discount: 94,
  totalAmount: Math.min(99, val + 2),
  paymentStatus: Math.max(70, val - 6),
  paymentMethod: Math.max(72, val - 5),
  vendorAddress: Math.max(68, val - 9),
  taxId: Math.max(55, val - 18),
});

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

/**
 * Explicitly labelled Phase 1 Demonstration Mode fallback.
 * Never used automatically when real Gemini extraction fails.
 */
export class MockGeminiDocumentService implements GeminiDocumentService {
  readonly mode = 'demo_mock' as const;

  async extractDocument(
    input: {
      fileName: string;
      mimeType: string;
      requestedType: 'auto' | DocumentType;
      sampleKey?: 'synergy_invoice' | 'daily_grind_receipt';
      signal?: AbortSignal;
    },
    onProgress?: (event: ExtractionProgressEvent) => void
  ): Promise<GeminiExtractionResult> {
    const stages: ExtractionProgressEvent[] = [
      { stage: 'validating', stageLabel: 'Validating document (demo mode)', progress: 20 },
      { stage: 'analysing', stageLabel: 'Simulating layout detection', progress: 48 },
      { stage: 'extracting', stageLabel: 'Populating sample structured fields', progress: 76 },
      { stage: 'validating_results', stageLabel: 'Checking sample totals', progress: 92 },
    ];

    for (const step of stages) {
      onProgress?.(step);
      await wait(280, input.signal);
    }

    onProgress?.({ stage: 'ready', stageLabel: 'Ready for review (demo sample)', progress: 100 });

    if (input.sampleKey === 'synergy_invoice') {
      const structured: StructuredExtractionPayload = {
        documentType: 'invoice',
        isSupportedFinancialDocument: true,
        unsupportedReason: null,
        vendor: {
          name: 'Synergy Systems Inc.',
          address: '789 Cloud Way, New York, NY 10011',
          email: 'accounts@synergysys.com',
          phone: null,
          website: null,
          taxId: null,
          registrationNumber: null,
        },
        document: {
          title: 'B2B SaaS Solutions Invoice',
          invoiceNumber: 'INV-2023-0915',
          receiptNumber: null,
          referenceNumber: 'PO-554321',
          date: '2023-10-26',
          invoiceDate: '2023-10-26',
          dueDate: '2023-11-25',
          currency: 'USD',
          language: 'English',
          purchaseCategory: 'Software & Technology',
          notes: 'Thank you for your business!',
          termsAndConditions: null,
          bankDetails: 'Bank: Chase · Account: 123456789 · Routing: 987654321',
        },
        financials: {
          subtotal: 1900,
          taxAmount: 168.63,
          taxPercentage: 8.875,
          discount: 0,
          serviceCharge: null,
          shippingCost: null,
          totalAmount: 2068.63,
          amountPaid: null,
          outstandingBalance: 2068.63,
        },
        items: [
          { description: 'CloudConnect Enterprise (Annual Subscription)', quantity: 1, unitPrice: 1250, tax: null, discount: null, lineTotal: 1250 },
          { description: 'API Integration Suite (10 Users)', quantity: 10, unitPrice: 15, tax: null, discount: null, lineTotal: 150 },
          { description: 'Premium Support Plan (Annual)', quantity: 1, unitPrice: 400, tax: null, discount: null, lineTotal: 400 },
          { description: 'Data Storage Add-on (500GB)', quantity: 5, unitPrice: 20, tax: null, discount: null, lineTotal: 100 },
        ],
        payment: {
          status: 'unpaid',
          method: 'Bank Transfer',
          transactionReference: 'INV-2023-0915',
          paymentDate: null,
        },
        confidence: {
          overall: 0.94,
          fields: {
            documentType: 0.99,
            vendorName: 0.97,
            invoiceNumber: 0.96,
            invoiceDate: 0.96,
            dueDate: 0.95,
            currency: 0.99,
            subtotal: 0.97,
            taxAmount: 0.94,
            totalAmount: 0.98,
            paymentMethod: 0.9,
            vendorAddress: 0.92,
          },
        },
        missingFields: ['vendor.taxId'],
        warnings: ['Sample demonstration output — connect live Gemini mode for real extraction.'],
      };

      const validation = validateStructuredExtraction(structured);
      return {
        ...mapStructuredToResult(structured, validation, {
          model: 'demo-mock',
          documentHash: 'demo-synergy-invoice',
          cached: false,
        }),
        rawSource: 'mock_demo',
      };
    }

    if (input.sampleKey === 'daily_grind_receipt') {
      const structured: StructuredExtractionPayload = {
        documentType: 'receipt',
        isSupportedFinancialDocument: true,
        unsupportedReason: null,
        vendor: {
          name: 'Daily Grind Coffee & Supplies',
          address: '143 Main St, Seattle, WA 98101',
          email: null,
          phone: '(206) 555-0199',
          website: null,
          taxId: 'MID-87654321',
          registrationNumber: null,
        },
        document: {
          title: 'Transaction Record',
          invoiceNumber: null,
          receiptNumber: 'AUTH-104847',
          referenceNumber: 'TERM-001',
          date: '2023-10-14',
          invoiceDate: '2023-10-14',
          dueDate: null,
          currency: 'USD',
          language: 'English',
          purchaseCategory: 'Food & Dining',
          notes: 'Thank you for your business!',
          termsAndConditions: null,
          bankDetails: null,
        },
        financials: {
          subtotal: 29.49,
          taxAmount: 2.98,
          taxPercentage: 10.1,
          discount: 0,
          serviceCharge: null,
          shippingCost: null,
          totalAmount: 32.47,
          amountPaid: 32.47,
          outstandingBalance: 0,
        },
        items: [
          { description: 'Latte Large', quantity: 1, unitPrice: 5.5, tax: null, discount: null, lineTotal: 5.5 },
          { description: 'Espresso Single', quantity: 1, unitPrice: 3.5, tax: null, discount: null, lineTotal: 3.5 },
          { description: 'Blueberry Muffin', quantity: 1, unitPrice: 4.0, tax: null, discount: null, lineTotal: 4.0 },
          { description: 'Black Gel Pens', quantity: 3, unitPrice: 2.66, tax: null, discount: null, lineTotal: 7.99 },
          { description: 'Notebook A5 Lined', quantity: 1, unitPrice: 8.5, tax: null, discount: null, lineTotal: 8.5 },
        ],
        payment: {
          status: 'paid',
          method: 'Debit Card',
          transactionReference: '104847',
          paymentDate: '2023-10-14',
        },
        confidence: {
          overall: 0.92,
          fields: {
            documentType: 0.98,
            vendorName: 0.95,
            invoiceDate: 0.94,
            currency: 0.99,
            subtotal: 0.95,
            taxAmount: 0.92,
            totalAmount: 0.97,
            paymentMethod: 0.93,
            vendorAddress: 0.9,
            taxId: 0.88,
          },
        },
        missingFields: [],
        warnings: ['Sample demonstration output — connect live Gemini mode for real extraction.'],
      };

      const validation = validateStructuredExtraction(structured);
      return {
        ...mapStructuredToResult(structured, validation, {
          model: 'demo-mock',
          documentHash: 'demo-daily-grind-receipt',
          cached: false,
        }),
        rawSource: 'mock_demo',
      };
    }

    const lowerName = input.fileName.toLowerCase();
    const detectedType: DocumentType =
      input.requestedType === 'auto'
        ? lowerName.includes('receipt') || lowerName.includes('rcp') || lowerName.includes('cafe')
          ? 'receipt'
          : 'invoice'
        : input.requestedType;

    const isReceipt = detectedType === 'receipt';
    const isLkr = lowerName.includes('lkr') || lowerName.includes('colombo') || lowerName.includes('dialog');
    const currency = isLkr ? 'LKR' : 'USD';
    const subtotal = isReceipt ? (isLkr ? 6450 : 68.5) : isLkr ? 48000 : 420;
    const tax = Number((subtotal * (isLkr ? 0.18 : 0.08)).toFixed(currency === 'LKR' ? 0 : 2));
    const totalAmount = Number((subtotal + tax).toFixed(currency === 'LKR' ? 0 : 2));
    const today = new Date().toISOString().slice(0, 10);
    const due = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);

    return {
      documentType: detectedType,
      classification: detectedType,
      isSupported: true,
      unsupportedReason: null,
      vendorName: isReceipt
        ? isLkr ? 'Barista Coffee Lanka' : 'Urban Workspace Cafe'
        : isLkr ? 'Dialog Axiata PLC' : 'Northstar Cloud Services',
      vendorAddress: isLkr
        ? '475 Union Place, Colombo 02, Sri Lanka'
        : '220 Market Street, Suite 400, San Francisco, CA',
      taxId: isReceipt ? '' : isLkr ? 'VAT-104092881-7000' : 'EIN-44-9012847',
      invoiceNumber: `${isReceipt ? 'RCP' : 'INV'}-${Math.floor(10000 + Math.random() * 89999)}`,
      invoiceDate: today,
      dueDate: isReceipt ? undefined : due,
      currency,
      subtotal,
      tax,
      discount: 0,
      totalAmount,
      paymentStatus: isReceipt ? 'paid' : 'unpaid',
      paymentMethod: isReceipt ? 'Corporate Card' : 'Bank Transfer',
      expenseCategory: isReceipt ? 'Food & Dining' : 'Software & Technology',
      lineItems: [
        {
          id: `li-${Date.now()}-1`,
          description: isReceipt ? 'Client meeting refreshments' : 'Monthly workspace subscription',
          quantity: 1,
          unitPrice: subtotal,
          tax,
          total: subtotal,
        },
      ],
      confidenceOverall: isReceipt ? 86 : 89,
      fieldConfidence: {
        ...fullConfidence(isReceipt ? 87 : 90),
        taxId: isReceipt ? 0 : 88,
      },
      missingFields: isReceipt ? ['vendor.taxId'] : [],
      rawSource: 'mock_demo',
      model: 'demo-mock',
    };
  }
}

export const liveGeminiService = new LiveGeminiDocumentService();
export const mockGeminiService = new MockGeminiDocumentService();
// Default export kept for backward compatibility
export const geminiService: GeminiDocumentService = liveGeminiService;

export function buildDocumentFromExtraction(
  extraction: GeminiExtractionResult,
  meta: {
    id: string;
    workspaceId: string;
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    previewUrl?: string;
  }
): FinancialDocument {
  const now = new Date().toISOString();
  const historyEntry: ExtractionHistoryEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: now,
    source: extraction.rawSource,
    model: extraction.model || (extraction.rawSource === 'gemini_api' ? 'gemini-helium' : 'demo-mock'),
    classifiedType: extraction.classification || extraction.documentType,
    overallConfidence: extraction.confidenceOverall,
    cached: Boolean(extraction.cached),
    summary:
      extraction.rawSource === 'gemini_api'
        ? extraction.cached
          ? 'Returned cached Gemini extraction matching SHA-256 file hash.'
          : 'Extracted directly by Google Gemini via backend API.'
        : 'Generated via Phase 1 demonstration mock service.',
  };

  return {
    id: meta.id,
    workspaceId: meta.workspaceId,
    fileName: meta.fileName,
    fileSizeBytes: meta.fileSizeBytes,
    mimeType: meta.mimeType,
    documentType: extraction.documentType,
    classification: extraction.classification || extraction.documentType,
    documentHash: extraction.documentHash,
    vendorName: extraction.vendorName,
    vendorAddress: extraction.vendorAddress,
    taxId: extraction.taxId,
    invoiceNumber: extraction.invoiceNumber,
    invoiceDate: extraction.invoiceDate,
    dueDate: extraction.dueDate,
    currency: extraction.currency,
    subtotal: extraction.subtotal,
    tax: extraction.tax,
    discount: extraction.discount,
    serviceCharge: extraction.serviceCharge,
    shippingCost: extraction.shippingCost,
    totalAmount: extraction.totalAmount,
    paymentStatus: extraction.paymentStatus,
    paymentMethod: extraction.paymentMethod,
    expenseCategory: extraction.expenseCategory,
    processingStatus: extraction.isSupported === false ? 'failed' : 'processed',
    // Strictly NEVER mark AI-extracted documents as verified automatically!
    verified: false,
    extractionSource: extraction.rawSource,
    extractionModel: extraction.model,
    extractedAt: now,
    confidenceOverall: extraction.confidenceOverall,
    fieldConfidence: extraction.fieldConfidence,
    missingFields: extraction.missingFields,
    unsupportedReason: extraction.unsupportedReason,
    structuredExtraction: extraction.structuredExtraction,
    validationReport: extraction.validationReport,
    extractionHistory: [historyEntry],
    lineItems: extraction.lineItems,
    previewUrl: meta.previewUrl,
    createdAt: now,
    updatedAt: now,
  };
}
