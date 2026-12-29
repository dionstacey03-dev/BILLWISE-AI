import type {
  ActivityEvent,
  AppSettings,
  AuditAction,
  ExpenseCategory,
  ExtractionHistoryEntry,
  FinancialDocument,
  InvoicePaymentStatus,
  LineItem,
  NotificationItem,
  PaymentMethod,
  Vendor,
  Workspace,
  WorkspaceRole,
} from '../types';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALID_CATEGORIES = new Set<ExpenseCategory>([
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
]);

const VALID_PAYMENT_STATUSES = new Set<InvoicePaymentStatus>([
  'paid',
  'unpaid',
  'partially_paid',
  'overdue',
]);

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Cash',
  'Corporate Card',
  'Online Payment',
]);

export function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length >= 1 && ID_PATTERN.test(cleaned)
    ? cleaned
    : `${fallbackPrefix}-${Date.now()}`;
}

export function clampStr(val: string | undefined | null, maxLen: number): string {
  if (!val) return '';
  return String(val).slice(0, maxLen);
}

export function safeNumber(val: number | undefined | null, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function safeIsoDate(val?: string | null): string | undefined {
  if (!val) return undefined;
  const trimmed = String(val).trim().slice(0, 10);
  return ISO_DATE_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function safeEmail(val?: string | null): string {
  if (!val) return '';
  const trimmed = String(val).trim().toLowerCase().slice(0, 254);
  return EMAIL_PATTERN.test(trimmed) ? trimmed : '';
}

export function safePreviewUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('data:') || url.startsWith('blob:')) return undefined;
  if (url.length > 1000) return undefined;
  return url;
}

export function sanitizeCategory(val: string | undefined): ExpenseCategory {
  if (val && VALID_CATEGORIES.has(val as ExpenseCategory)) {
    return val as ExpenseCategory;
  }
  return 'Other';
}

export function sanitizePaymentStatus(val: string | undefined): InvoicePaymentStatus {
  if (val && VALID_PAYMENT_STATUSES.has(val as InvoicePaymentStatus)) {
    return val as InvoicePaymentStatus;
  }
  return 'unpaid';
}

export function sanitizePaymentMethod(val: string | undefined): PaymentMethod {
  if (val && VALID_PAYMENT_METHODS.has(val as PaymentMethod)) {
    return val as PaymentMethod;
  }
  return 'Bank Transfer';
}

export function sanitizeAccentColor(color?: string): string {
  return color && HEX_COLOR_PATTERN.test(color) ? color : '#635BFF';
}

export function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function buildWorkspacePayload(
  ws: Workspace,
  ownerId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(ws.id, 'ws'),
    ownerId: sanitizeId(ownerId, 'usr'),
    name: clampStr(ws.name, 120) || 'Workspace',
    mode: ws.mode === 'individual' ? 'individual' : 'business',
    planName:
      ws.planName === 'Starter' || ws.planName === 'Enterprise' ? ws.planName : 'Growth',
    planPriceLabel: clampStr(ws.planPriceLabel, 60),
    monthlyDocsLimit: Math.min(1000000, Math.max(1, safeNumber(ws.monthlyDocsLimit, 500))),
    exchangeRateUsdToLkr: Math.min(
      100000,
      Math.max(0.01, safeNumber(ws.exchangeRateUsdToLkr, 300))
    ),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function buildVendorPayload(
  vendor: Vendor,
  actorUid: string,
  workspaceId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(vendor.id, 'vnd'),
    workspaceId: sanitizeId(workspaceId, 'ws'),
    createdByUid: sanitizeId(actorUid, 'usr'),
    name: clampStr(vendor.name, 160) || 'Unnamed Vendor',
    email: safeEmail(vendor.email),
    phone: clampStr(vendor.phone, 40),
    address: clampStr(vendor.address, 400),
    taxId: clampStr(vendor.taxId, 80),
    defaultCategory: sanitizeCategory(vendor.defaultCategory),
    country: clampStr(vendor.country, 80),
    accentColor: sanitizeAccentColor(vendor.accentColor),
    website: vendor.website ? clampStr(vendor.website, 300) : undefined,
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function buildDocumentPayload(
  doc: FinancialDocument,
  actorUid: string,
  workspaceId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown },
  verifiedByUid?: string
): Record<string, unknown> {
  const safeFieldConfidence: Record<string, number> = {};
  if (doc.fieldConfidence && typeof doc.fieldConfidence === 'object') {
    for (const [key, val] of Object.entries(doc.fieldConfidence).slice(0, 20)) {
      safeFieldConfidence[key] = Math.min(100, Math.max(0, safeNumber(val, 0)));
    }
  }

  const missingFields = Array.isArray(doc.missingFields)
    ? doc.missingFields.map((s) => clampStr(String(s), 60)).slice(0, 20)
    : [];

  return stripUndefined({
    id: sanitizeId(doc.id, 'doc'),
    workspaceId: sanitizeId(workspaceId, 'ws'),
    createdByUid: sanitizeId(actorUid, 'usr'),
    fileName: clampStr(doc.fileName, 260) || 'document',
    fileSizeBytes: Math.min(104857600, Math.max(0, safeNumber(doc.fileSizeBytes, 0))),
    mimeType: clampStr(doc.mimeType, 100) || 'application/octet-stream',
    documentType: doc.documentType === 'receipt' ? 'receipt' : 'invoice',
    classification: doc.classification,
    documentHash: doc.documentHash ? clampStr(doc.documentHash, 128) : undefined,
    vendorId: doc.vendorId ? sanitizeId(doc.vendorId, 'vnd') : undefined,
    vendorName: clampStr(doc.vendorName, 200),
    vendorAddress: clampStr(doc.vendorAddress, 500),
    taxId: clampStr(doc.taxId, 80),
    invoiceNumber: clampStr(doc.invoiceNumber, 120),
    invoiceDate: safeIsoDate(doc.invoiceDate),
    dueDate: safeIsoDate(doc.dueDate),
    currency: doc.currency === 'USD' ? 'USD' : 'LKR',
    subtotal: safeNumber(doc.subtotal, 0),
    tax: safeNumber(doc.tax, 0),
    discount: safeNumber(doc.discount, 0),
    serviceCharge:
      typeof doc.serviceCharge === 'number' && Number.isFinite(doc.serviceCharge)
        ? doc.serviceCharge
        : doc.serviceCharge === null
          ? null
          : undefined,
    shippingCost:
      typeof doc.shippingCost === 'number' && Number.isFinite(doc.shippingCost)
        ? doc.shippingCost
        : doc.shippingCost === null
          ? null
          : undefined,
    totalAmount: safeNumber(doc.totalAmount, 0),
    paymentStatus: sanitizePaymentStatus(doc.paymentStatus),
    paymentMethod: sanitizePaymentMethod(doc.paymentMethod),
    expenseCategory: sanitizeCategory(doc.expenseCategory),
    categoryConfirmed: typeof doc.categoryConfirmed === 'boolean' ? doc.categoryConfirmed : undefined,
    suggestedCategory: doc.suggestedCategory ? sanitizeCategory(doc.suggestedCategory) : undefined,
    suggestedCategoryConfidence:
      typeof doc.suggestedCategoryConfidence === 'number' && Number.isFinite(doc.suggestedCategoryConfidence)
        ? Math.min(100, Math.max(0, doc.suggestedCategoryConfidence))
        : undefined,
    suggestedCategoryReason: doc.suggestedCategoryReason
      ? clampStr(doc.suggestedCategoryReason, 300)
      : undefined,
    processingStatus:
      doc.processingStatus === 'pending' || doc.processingStatus === 'failed'
        ? doc.processingStatus
        : 'processed',
    verified: Boolean(doc.verified),
    verifiedAt: doc.verifiedAt ? clampStr(doc.verifiedAt, 40) : undefined,
    verifiedByUid: verifiedByUid ? sanitizeId(verifiedByUid, 'usr') : undefined,
    rejected: typeof doc.rejected === 'boolean' ? doc.rejected : undefined,
    extractionSource:
      doc.extractionSource === 'gemini_api' || doc.extractionSource === 'manual'
        ? doc.extractionSource
        : 'mock_demo',
    extractionModel: doc.extractionModel ? clampStr(doc.extractionModel, 80) : undefined,
    extractedAt: doc.extractedAt ? clampStr(doc.extractedAt, 40) : undefined,
    confidenceOverall: Math.min(100, Math.max(0, safeNumber(doc.confidenceOverall, 0))),
    fieldConfidence: safeFieldConfidence,
    missingFields,
    itemCount: Array.isArray(doc.lineItems) ? doc.lineItems.length : 0,
    previewUrl: safePreviewUrl(doc.previewUrl),
    notes: doc.notes ? clampStr(doc.notes, 2000) : undefined,
    errorMessage: doc.errorMessage ? clampStr(doc.errorMessage, 1000) : undefined,
    unsupportedReason: doc.unsupportedReason ? clampStr(doc.unsupportedReason, 500) : undefined,
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function buildLineItemPayload(
  item: LineItem,
  workspaceId: string,
  documentId: string,
  sortOrder: number
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(item.id, 'li'),
    workspaceId: sanitizeId(workspaceId, 'ws'),
    documentId: sanitizeId(documentId, 'doc'),
    description: clampStr(item.description, 400),
    quantity: safeNumber(item.quantity, 0),
    unitPrice: safeNumber(item.unitPrice, 0),
    tax: safeNumber(item.tax, 0),
    discount:
      typeof item.discount === 'number' && Number.isFinite(item.discount)
        ? item.discount
        : item.discount === null
          ? null
          : undefined,
    total: safeNumber(item.total, 0),
    sortOrder,
  });
}

export function buildExtractionHistoryPayload(
  entry: ExtractionHistoryEntry,
  actorUid: string,
  workspaceId: string,
  documentId: string,
  createdAt: unknown
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(entry.id, 'eh'),
    workspaceId: sanitizeId(workspaceId, 'ws'),
    documentId: sanitizeId(documentId, 'doc'),
    createdByUid: sanitizeId(actorUid, 'usr'),
    source:
      entry.source === 'gemini_api' || entry.source === 'manual' ? entry.source : 'mock_demo',
    model: clampStr(entry.model, 80) || 'unknown',
    classifiedType: entry.classifiedType || 'unknown',
    overallConfidence: Math.min(100, Math.max(0, safeNumber(entry.overallConfidence, 0))),
    cached: Boolean(entry.cached),
    summary: clampStr(entry.summary, 500),
    createdAt,
  });
}

export function buildActivityPayload(
  event: ActivityEvent,
  actorUid: string,
  workspaceId: string,
  timestamp: unknown
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(event.id, 'act'),
    workspaceId: sanitizeId(workspaceId, 'ws'),
    actorUid: sanitizeId(actorUid, 'usr'),
    title: clampStr(event.title, 160) || 'Activity',
    description: clampStr(event.description, 500),
    type: event.type,
    documentId: event.documentId ? sanitizeId(event.documentId, 'doc') : undefined,
    timestamp,
  });
}

export function buildNotificationPayload(
  item: NotificationItem,
  workspaceId: string,
  timestamp: unknown
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(item.id, 'ntf'),
    workspaceId: sanitizeId(workspaceId, 'ws'),
    title: clampStr(item.title, 160) || 'Notification',
    message: clampStr(item.message, 500),
    read: Boolean(item.read),
    severity: item.severity,
    route: item.route ? clampStr(item.route, 40) : undefined,
    timestamp,
  });
}

export function buildAuditLogPayload(params: {
  id: string;
  workspaceId: string;
  actorUid: string;
  actorEmail?: string | null;
  actorRole: WorkspaceRole;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  summary: string;
  safeMeta?: Record<string, string | number | boolean>;
  timestamp: unknown;
}): Record<string, unknown> {
  const safeMeta: Record<string, string | number | boolean> = {};
  if (params.safeMeta) {
    for (const [k, v] of Object.entries(params.safeMeta).slice(0, 10)) {
      if (typeof v === 'string') {
        safeMeta[k] = clampStr(v, 120);
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        safeMeta[k] = v;
      } else if (typeof v === 'boolean') {
        safeMeta[k] = v;
      }
    }
  }
  return stripUndefined({
    id: sanitizeId(params.id, 'aud'),
    workspaceId: sanitizeId(params.workspaceId, 'ws'),
    actorUid: sanitizeId(params.actorUid, 'usr'),
    actorEmail: params.actorEmail ? clampStr(params.actorEmail, 254).toLowerCase() : undefined,
    actorRole: params.actorRole,
    action: clampStr(params.action, 64),
    targetType: params.targetType ? clampStr(params.targetType, 40) : undefined,
    targetId: params.targetId ? sanitizeId(params.targetId, 'tgt') : undefined,
    summary: clampStr(params.summary, 400),
    safeMeta,
    timestamp: params.timestamp,
  });
}

export function buildSettingsPayload(
  settings: AppSettings,
  ownerId: string,
  updatedAt: unknown
): Record<string, unknown> {
  return stripUndefined({
    ownerId: sanitizeId(ownerId, 'usr'),
    baseCurrency: settings.baseCurrency === 'USD' ? 'USD' : 'LKR',
    dateFormat: settings.dateFormat,
    autoDetectCurrency: Boolean(settings.autoDetectCurrency),
    requireVerificationBeforeExport: Boolean(settings.requireVerificationBeforeExport),
    businessProfile: {
      companyName: clampStr(settings.businessProfile.companyName, 160),
      registrationNumber: clampStr(settings.businessProfile.registrationNumber, 80),
      taxId: clampStr(settings.businessProfile.taxId, 80),
      address: clampStr(settings.businessProfile.address, 400),
      industry: clampStr(settings.businessProfile.industry, 120),
      website: clampStr(settings.businessProfile.website, 200),
      billingEmail: clampStr(settings.businessProfile.billingEmail, 254),
    },
    notifications: {
      invoiceDueReminders: Boolean(settings.notifications.invoiceDueReminders),
      overdueAlerts: Boolean(settings.notifications.overdueAlerts),
      scanCompletionAlerts: Boolean(settings.notifications.scanCompletionAlerts),
      weeklyExpenseDigest: Boolean(settings.notifications.weeklyExpenseDigest),
      failedExtractionAlerts: Boolean(settings.notifications.failedExtractionAlerts),
    },
    updatedAt,
  });
}
