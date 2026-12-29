export type ClassifiedDocumentType =
  | 'invoice'
  | 'receipt'
  | 'credit_note'
  | 'purchase_order'
  | 'other'
  | 'unknown';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type ExtractedPaymentStatus =
  | 'paid'
  | 'unpaid'
  | 'partially_paid'
  | 'overdue'
  | 'unknown';

export interface StructuredVendorInfo {
  name: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  taxId: string | null;
  registrationNumber: string | null;
}

export interface StructuredDocumentInfo {
  title: string | null;
  invoiceNumber: string | null;
  receiptNumber: string | null;
  referenceNumber: string | null;
  date: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  currency: string | null;
  language: string | null;
  purchaseCategory: string | null;
  notes: string | null;
  termsAndConditions: string | null;
  bankDetails: string | null;
}

export interface StructuredFinancials {
  subtotal: number | null;
  taxAmount: number | null;
  taxPercentage: number | null;
  discount: number | null;
  serviceCharge: number | null;
  shippingCost: number | null;
  totalAmount: number | null;
  amountPaid: number | null;
  outstandingBalance: number | null;
}

export interface StructuredLineItem {
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  tax: number | null;
  discount: number | null;
  lineTotal: number | null;
}

export interface StructuredPaymentInfo {
  status: ExtractedPaymentStatus;
  method: string | null;
  transactionReference: string | null;
  paymentDate: string | null;
}

export interface StructuredExtractionPayload {
  documentType: ClassifiedDocumentType;
  isSupportedFinancialDocument: boolean;
  unsupportedReason: string | null;
  vendor: StructuredVendorInfo;
  document: StructuredDocumentInfo;
  financials: StructuredFinancials;
  items: StructuredLineItem[];
  payment: StructuredPaymentInfo;
  confidence: {
    overall: number; // 0..1 model estimate
    fields: Record<string, number>; // 0..1 model estimate
  };
  missingFields: string[];
  warnings: string[];
}

export interface ValidationIssue {
  code:
    | 'total_mismatch'
    | 'line_items_mismatch'
    | 'invalid_date'
    | 'due_before_issue'
    | 'invalid_currency'
    | 'missing_required_field'
    | 'low_confidence_field'
    | 'unsupported_document';
  severity: 'error' | 'warning' | 'info';
  field: string;
  message: string;
}

export interface FinancialReconciliation {
  canReconcile: boolean;
  expectedTotal: number | null;
  extractedTotal: number | null;
  difference: number | null;
  tolerance: number;
  reconciled: boolean;
  lineItemsSum: number | null;
  lineItemsMatchSubtotal: boolean | null;
}

export interface DocumentValidationReport {
  isValid: boolean;
  hasWarnings: boolean;
  issues: ValidationIssue[];
  missingRequiredFields: string[];
  lowConfidenceFields: string[];
  reconciliation: FinancialReconciliation;
}

export interface ExtractionHistoryEntry {
  id: string;
  timestamp: string;
  source: 'gemini_api' | 'mock_demo' | 'manual';
  model: string;
  classifiedType: ClassifiedDocumentType;
  overallConfidence: number;
  cached: boolean;
  summary: string;
}

export interface DuplicateMatch {
  documentId: string;
  fileName: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  currency: string;
  score: number; // 0..100
  reasons: string[];
}

export interface AiBackendHealth {
  status: 'ok' | 'offline';
  geminiConfigured: boolean;
  model: string;
  maxUploadMb: number;
  supportedMimeTypes: string[];
}

export type LiveProcessingStage =
  | 'queued'
  | 'uploading'
  | 'validating'
  | 'sending_to_gemini'
  | 'analysing'
  | 'extracting'
  | 'validating_results'
  | 'ready'
  | 'unsupported'
  | 'failed'
  | 'cancelled';
