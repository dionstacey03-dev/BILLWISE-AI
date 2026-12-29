import type {
  ClassifiedDocumentType,
  DocumentValidationReport,
  ExtractionHistoryEntry,
  LiveProcessingStage,
  StructuredExtractionPayload,
} from './extraction';

export type {
  ClassifiedDocumentType,
  ConfidenceLevel,
  DocumentValidationReport,
  DuplicateMatch,
  ExtractionHistoryEntry,
  FinancialReconciliation,
  LiveProcessingStage,
  StructuredExtractionPayload,
  ValidationIssue,
  AiBackendHealth,
} from './extraction';

export type CurrencyCode = 'LKR' | 'USD';

export type DocumentType = 'invoice' | 'receipt';

export type ProcessingStatus = 'processed' | 'pending' | 'failed';

export type InvoicePaymentStatus = 'paid' | 'unpaid' | 'partially_paid' | 'overdue';

export type PaymentMethod =
  | 'Bank Transfer'
  | 'Credit Card'
  | 'Debit Card'
  | 'Cash'
  | 'Corporate Card'
  | 'Online Payment';

export type ExpenseCategory =
  | 'Food & Dining'
  | 'Transportation'
  | 'Office Supplies'
  | 'Software & Technology'
  | 'Utilities'
  | 'Healthcare'
  | 'Travel'
  | 'Marketing'
  | 'Education'
  | 'Equipment'
  | 'Other';

export type RouteId =
  | 'overview'
  | 'assistant'
  | 'insights'
  | 'forecasting'
  | 'tax'
  | 'documents'
  | 'scanner'
  | 'extraction'
  | 'invoices'
  | 'receipts'
  | 'vendors'
  | 'analytics'
  | 'reports'
  | 'team'
  | 'audit'
  | 'settings';

export type WorkspaceMode = 'business' | 'individual';

export type WorkspaceRole = 'Owner' | 'Admin' | 'Accountant' | 'Member' | 'Viewer';

export type DateFormatOption = 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MMM DD, YYYY';

export type DisplayCurrencyMode = 'LKR' | 'USD';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  tax: number;
  discount?: number | null;
  total: number;
}

export interface FieldConfidenceMap {
  documentType: number;
  vendorName: number;
  invoiceNumber: number;
  invoiceDate: number;
  dueDate: number;
  currency: number;
  subtotal: number;
  tax: number;
  discount: number;
  totalAmount: number;
  paymentStatus: number;
  paymentMethod: number;
  vendorAddress: number;
  taxId: number;
}

export interface Vendor {
  id: string;
  workspaceId: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  defaultCategory: ExpenseCategory;
  country: string;
  accentColor: string;
  website?: string;
}

export interface FinancialDocument {
  id: string;
  workspaceId: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  documentType: DocumentType;
  classification?: ClassifiedDocumentType;
  documentHash?: string;
  vendorId?: string;
  vendorName: string;
  vendorAddress: string;
  taxId: string;
  invoiceNumber: string;
  invoiceDate: string; // ISO YYYY-MM-DD
  dueDate?: string; // ISO YYYY-MM-DD
  currency: CurrencyCode;
  subtotal: number;
  tax: number;
  discount: number;
  serviceCharge?: number | null;
  shippingCost?: number | null;
  totalAmount: number;
  paymentStatus: InvoicePaymentStatus;
  paymentMethod: PaymentMethod;
  expenseCategory: ExpenseCategory;
  categoryConfirmed?: boolean;
  suggestedCategory?: ExpenseCategory;
  suggestedCategoryConfidence?: number;
  suggestedCategoryReason?: string;
  processingStatus: ProcessingStatus;
  verified: boolean;
  verifiedAt?: string;
  rejected?: boolean;
  extractionSource: 'mock_demo' | 'manual' | 'gemini_api';
  extractionModel?: string;
  extractedAt?: string;
  confidenceOverall: number; // 0..100
  fieldConfidence: FieldConfidenceMap;
  missingFields: string[];
  lineItems: LineItem[];
  previewUrl?: string;
  notes?: string;
  errorMessage?: string;
  unsupportedReason?: string | null;
  structuredExtraction?: StructuredExtractionPayload;
  validationReport?: DocumentValidationReport;
  extractionHistory?: ExtractionHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ActivityEvent {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  timestamp: string;
  type: 'upload' | 'processed' | 'verified' | 'payment' | 'export' | 'error';
  documentId?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  severity: 'info' | 'warning' | 'danger' | 'success';
  route?: RouteId;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: 'Owner' | 'Finance Manager' | 'Accountant' | 'Member';
  avatarUrl: string;
  phone: string;
  timezone: string;
}

export interface BusinessProfile {
  companyName: string;
  registrationNumber: string;
  taxId: string;
  address: string;
  industry: string;
  website: string;
  billingEmail: string;
}

export interface NotificationPreferences {
  invoiceDueReminders: boolean;
  overdueAlerts: boolean;
  scanCompletionAlerts: boolean;
  weeklyExpenseDigest: boolean;
  failedExtractionAlerts: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  mode: WorkspaceMode;
  planName: 'Starter' | 'Growth' | 'Enterprise';
  planPriceLabel: string;
  monthlyDocsLimit: number;
  exchangeRateUsdToLkr: number;
  ownerId?: string;
  currentRole?: WorkspaceRole;
}

export interface WorkspaceMember {
  uid: string;
  workspaceId: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  role: WorkspaceRole;
  inviteId?: string;
  joinedAt: string;
  updatedAt: string;
}

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  invitedEmail: string;
  role: Exclude<WorkspaceRole, 'Owner'>;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedByUid: string;
  expiresAt: string;
  createdAt: string;
  acceptedByUid?: string;
  acceptedAt?: string;
}

export type AuditAction =
  | 'sign_in'
  | 'sign_out'
  | 'workspace_created'
  | 'workspace_updated'
  | 'workspace_deleted'
  | 'member_invited'
  | 'invite_revoked'
  | 'member_joined'
  | 'role_changed'
  | 'member_removed'
  | 'document_uploaded'
  | 'document_extracted'
  | 'document_verified'
  | 'document_updated'
  | 'document_deleted'
  | 'vendor_updated'
  | 'export_generated'
  | 'settings_updated'
  | 'account_deletion_requested';

export interface AuditLogEntry {
  id: string;
  workspaceId: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: WorkspaceRole;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  summary: string;
  safeMeta?: Record<string, string | number | boolean>;
  timestamp: string;
}

export interface AppSettings {
  baseCurrency: DisplayCurrencyMode;
  dateFormat: DateFormatOption;
  autoDetectCurrency: boolean;
  requireVerificationBeforeExport: boolean;
  userProfile: UserProfile;
  businessProfile: BusinessProfile;
  notifications: NotificationPreferences;
}

export interface ScanQueueItem {
  id: string;
  file?: File;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  previewUrl?: string;
  requestedType: 'auto' | DocumentType;
  status: 'queued' | 'scanning' | 'completed' | 'unsupported' | 'failed' | 'cancelled';
  progress: number;
  stage: LiveProcessingStage;
  stageLabel: string;
  sampleKey?: 'synergy_invoice' | 'daily_grind_receipt';
  extractedDocumentId?: string;
  classifiedType?: ClassifiedDocumentType;
  errorMessage?: string;
  errorCode?: string;
  cached?: boolean;
  documentHash?: string;
}

export interface GeminiExtractionResult {
  documentType: DocumentType;
  classification?: ClassifiedDocumentType;
  isSupported?: boolean;
  unsupportedReason?: string | null;
  vendorName: string;
  vendorAddress: string;
  taxId: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  currency: CurrencyCode;
  subtotal: number;
  tax: number;
  discount: number;
  serviceCharge?: number | null;
  shippingCost?: number | null;
  totalAmount: number;
  paymentStatus: InvoicePaymentStatus;
  paymentMethod: PaymentMethod;
  expenseCategory: ExpenseCategory;
  lineItems: LineItem[];
  confidenceOverall: number;
  fieldConfidence: FieldConfidenceMap;
  missingFields: string[];
  rawSource: 'mock_demo' | 'gemini_api';
  model?: string;
  documentHash?: string;
  cached?: boolean;
  structuredExtraction?: StructuredExtractionPayload;
  validationReport?: DocumentValidationReport;
}
