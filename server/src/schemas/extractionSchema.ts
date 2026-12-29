import { z } from 'zod';
import type { StructuredExtractionPayload } from '../../../src/types/extraction.ts';

export const ClassifiedDocumentTypeSchema = z.enum([
  'invoice',
  'receipt',
  'credit_note',
  'purchase_order',
  'other',
  'unknown',
]);

export const ExtractedPaymentStatusSchema = z.enum([
  'paid',
  'unpaid',
  'partially_paid',
  'overdue',
  'unknown',
]);

const NullableString = z.string().nullable().optional().transform((v) => {
  if (v === undefined || v === null) return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
});

const NullableNumber = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const cleaned = v.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  });

export const StructuredLineItemSchema = z.object({
  description: NullableString,
  quantity: NullableNumber,
  unitPrice: NullableNumber,
  tax: NullableNumber,
  discount: NullableNumber,
  lineTotal: NullableNumber,
});

export const StructuredExtractionSchema = z.object({
  documentType: ClassifiedDocumentTypeSchema.catch('unknown'),
  isSupportedFinancialDocument: z.boolean().default(true),
  unsupportedReason: NullableString,
  vendor: z.object({
    name: NullableString,
    address: NullableString,
    email: NullableString,
    phone: NullableString,
    website: NullableString,
    taxId: NullableString,
    registrationNumber: NullableString,
  }),
  document: z.object({
    title: NullableString,
    invoiceNumber: NullableString,
    receiptNumber: NullableString,
    referenceNumber: NullableString,
    date: NullableString,
    invoiceDate: NullableString,
    dueDate: NullableString,
    currency: NullableString,
    language: NullableString,
    purchaseCategory: NullableString,
    notes: NullableString,
    termsAndConditions: NullableString,
    bankDetails: NullableString,
  }),
  financials: z.object({
    subtotal: NullableNumber,
    taxAmount: NullableNumber,
    taxPercentage: NullableNumber,
    discount: NullableNumber,
    serviceCharge: NullableNumber,
    shippingCost: NullableNumber,
    totalAmount: NullableNumber,
    amountPaid: NullableNumber,
    outstandingBalance: NullableNumber,
  }),
  items: z.array(StructuredLineItemSchema).default([]),
  payment: z.object({
    status: ExtractedPaymentStatusSchema.catch('unknown'),
    method: NullableString,
    transactionReference: NullableString,
    paymentDate: NullableString,
  }),
  confidence: z.object({
    overall: z
      .number()
      .transform((n) => (n > 1 ? Math.min(1, n / 100) : Math.max(0, Math.min(1, n))))
      .catch(0.5),
    fields: z
      .record(z.string(), z.number())
      .default({})
      .transform((map) => {
        const out: Record<string, number> = {};
        for (const [k, v] of Object.entries(map)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            out[k] = v > 1 ? Math.min(1, v / 100) : Math.max(0, Math.min(1, v));
          }
        }
        return out;
      }),
  }),
  missingFields: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
});

export const ClassificationResponseSchema = z.object({
  documentType: ClassifiedDocumentTypeSchema.catch('unknown'),
  isSupportedFinancialDocument: z.boolean(),
  confidence: z
    .number()
    .transform((n) => (n > 1 ? Math.min(1, n / 100) : Math.max(0, Math.min(1, n))))
    .catch(0.5),
  reason: z.string().nullable().optional().transform((v) => v ?? null),
});

/**
 * Standard lowercase JSON Schema passed to Gemini Interactions API response_format.
 */
export const GEMINI_EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    documentType: {
      type: 'string',
      enum: ['invoice', 'receipt', 'credit_note', 'purchase_order', 'other', 'unknown'],
    },
    isSupportedFinancialDocument: { type: 'boolean' },
    unsupportedReason: { type: ['string', 'null'] },
    vendor: {
      type: 'object',
      properties: {
        name: { type: ['string', 'null'] },
        address: { type: ['string', 'null'] },
        email: { type: ['string', 'null'] },
        phone: { type: ['string', 'null'] },
        website: { type: ['string', 'null'] },
        taxId: { type: ['string', 'null'] },
        registrationNumber: { type: ['string', 'null'] },
      },
      required: ['name', 'address', 'email', 'phone', 'website', 'taxId', 'registrationNumber'],
    },
    document: {
      type: 'object',
      properties: {
        title: { type: ['string', 'null'] },
        invoiceNumber: { type: ['string', 'null'] },
        receiptNumber: { type: ['string', 'null'] },
        referenceNumber: { type: ['string', 'null'] },
        date: { type: ['string', 'null'] },
        invoiceDate: { type: ['string', 'null'] },
        dueDate: { type: ['string', 'null'] },
        currency: { type: ['string', 'null'] },
        language: { type: ['string', 'null'] },
        purchaseCategory: { type: ['string', 'null'] },
        notes: { type: ['string', 'null'] },
        termsAndConditions: { type: ['string', 'null'] },
        bankDetails: { type: ['string', 'null'] },
      },
      required: [
        'title',
        'invoiceNumber',
        'receiptNumber',
        'referenceNumber',
        'date',
        'invoiceDate',
        'dueDate',
        'currency',
        'language',
        'purchaseCategory',
        'notes',
        'termsAndConditions',
        'bankDetails',
      ],
    },
    financials: {
      type: 'object',
      properties: {
        subtotal: { type: ['number', 'null'] },
        taxAmount: { type: ['number', 'null'] },
        taxPercentage: { type: ['number', 'null'] },
        discount: { type: ['number', 'null'] },
        serviceCharge: { type: ['number', 'null'] },
        shippingCost: { type: ['number', 'null'] },
        totalAmount: { type: ['number', 'null'] },
        amountPaid: { type: ['number', 'null'] },
        outstandingBalance: { type: ['number', 'null'] },
      },
      required: [
        'subtotal',
        'taxAmount',
        'taxPercentage',
        'discount',
        'serviceCharge',
        'shippingCost',
        'totalAmount',
        'amountPaid',
        'outstandingBalance',
      ],
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: ['string', 'null'] },
          quantity: { type: ['number', 'null'] },
          unitPrice: { type: ['number', 'null'] },
          tax: { type: ['number', 'null'] },
          discount: { type: ['number', 'null'] },
          lineTotal: { type: ['number', 'null'] },
        },
        required: ['description', 'quantity', 'unitPrice', 'tax', 'discount', 'lineTotal'],
      },
    },
    payment: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['paid', 'unpaid', 'partially_paid', 'overdue', 'unknown'],
        },
        method: { type: ['string', 'null'] },
        transactionReference: { type: ['string', 'null'] },
        paymentDate: { type: ['string', 'null'] },
      },
      required: ['status', 'method', 'transactionReference', 'paymentDate'],
    },
    confidence: {
      type: 'object',
      properties: {
        overall: { type: 'number' },
        fields: {
          type: 'object',
          properties: {
            documentType: { type: 'number' },
            vendorName: { type: 'number' },
            invoiceNumber: { type: 'number' },
            invoiceDate: { type: 'number' },
            dueDate: { type: 'number' },
            currency: { type: 'number' },
            subtotal: { type: 'number' },
            taxAmount: { type: 'number' },
            discount: { type: 'number' },
            totalAmount: { type: 'number' },
            paymentStatus: { type: 'number' },
            paymentMethod: { type: 'number' },
            vendorAddress: { type: 'number' },
            taxId: { type: 'number' },
          },
        },
      },
      required: ['overall', 'fields'],
    },
    missingFields: {
      type: 'array',
      items: { type: 'string' },
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'documentType',
    'isSupportedFinancialDocument',
    'unsupportedReason',
    'vendor',
    'document',
    'financials',
    'items',
    'payment',
    'confidence',
    'missingFields',
    'warnings',
  ],
};

export const GEMINI_CLASSIFICATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    documentType: {
      type: 'string',
      enum: ['invoice', 'receipt', 'credit_note', 'purchase_order', 'other', 'unknown'],
    },
    isSupportedFinancialDocument: { type: 'boolean' },
    confidence: { type: 'number' },
    reason: { type: ['string', 'null'] },
  },
  required: ['documentType', 'isSupportedFinancialDocument', 'confidence', 'reason'],
};

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

export function safeParseExtractionJson(rawText: string): StructuredExtractionPayload {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new Error('Gemini returned an empty extraction response.');
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(cleaned);
  } catch {
    throw new Error('Gemini returned invalid JSON that could not be parsed.');
  }

  const result = StructuredExtractionSchema.safeParse(parsedUnknown);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    throw new Error(
      `Extraction response failed schema validation at "${firstIssue?.path.join('.') || 'root'}".`
    );
  }

  return result.data as StructuredExtractionPayload;
}

export function safeParseClassificationJson(rawText: string) {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new Error('Gemini returned an empty classification response.');
  }
  const parsed = JSON.parse(cleaned);
  const result = ClassificationResponseSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error('Document classification response failed schema validation.');
  }
  return result.data;
}
