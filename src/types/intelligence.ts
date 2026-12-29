import type {
  CurrencyCode,
  ExpenseCategory,
  FinancialDocument,
  WorkspaceRole,
} from './index';

export interface CurrencyTotals {
  currency: CurrencyCode;
  totalExpenses: number;
  totalInvoiceValue: number;
  paidInvoiceValue: number;
  outstandingInvoiceValue: number;
  overdueInvoiceValue: number;
  receiptSpend: number;
  recordedTax: number;
  confirmedTax: number;
  extractedTax: number;
  documentCount: number;
  invoiceCount: number;
  receiptCount: number;
}

export interface FinancialOverviewMetrics {
  totalDocuments: number;
  processedCount: number;
  pendingProcessingCount: number;
  failedCount: number;
  verifiedCount: number;
  hasIncomeData: boolean;
  incomeUnavailableReason: string;
  byCurrency: Record<CurrencyCode, CurrencyTotals>;
  displayCurrency: CurrencyCode;
  fxRateUsed?: number;
  fxSource?: string;
  fxEffectiveDate?: string;
  convertedTotals?: CurrencyTotals;
  dateRange: { from: string | null; to: string | null };
  currentMonthKey: string | null;
  previousMonthKey: string | null;
  currentMonthSpend: number;
  previousMonthSpend: number | null;
  momChangePct: number | null;
}

export interface MonthlyFinancialSummary {
  monthKey: string; // YYYY-MM
  label: string;
  invoices: number;
  receipts: number;
  paidInvoices: number;
  outstandingInvoices: number;
  tax: number;
  total: number;
  documentCount: number;
  income: number | null; // Explicit null when no income records exist
}

export interface CategorySuggestion {
  category: ExpenseCategory;
  confidence: number; // 0..100
  reason: string;
  source: 'deterministic' | 'gemini_api';
  matchedTerms: string[];
}

export type AnomalyType =
  | 'large_transaction'
  | 'category_spike'
  | 'repeated_payment'
  | 'vendor_price_change'
  | 'unexpected_vendor_spend'
  | 'potential_duplicate'
  | 'monthly_spike';

export type AnomalySeverity = 'low' | 'medium' | 'high';

export interface SpendingAnomaly {
  id: string;
  type: AnomalyType;
  severity: AnomalySeverity;
  title: string;
  currency: CurrencyCode;
  amount: number;
  baselineAmount: number;
  deviationAmount: number;
  deviationPct: number | null;
  dateRange: string;
  supportingDocumentIds: string[];
  vendorName?: string;
  category?: ExpenseCategory;
  explanation: string;
  aiExplanation?: string;
  suggestedAction: string;
  limitations: string;
  generatedAt: string;
}

export interface DuplicatePair {
  id: string;
  classification: 'exact' | 'possible';
  score: number; // 0..100
  originalDocId: string;
  duplicateDocId: string;
  original: FinancialDocument;
  duplicate: FinancialDocument;
  reasons: string[];
}

export interface VendorIntelligenceMetrics {
  vendorId: string;
  vendorName: string;
  currencyTotals: Record<CurrencyCode, number>;
  convertedTotal: number;
  transactionCount: number;
  averageTransactionValue: number;
  lastTransactionDate: string | null;
  outstandingAmount: number;
  outstandingCount: number;
  paidCount: number;
  monthlyTrend: { monthKey: string; label: string; total: number }[];
  categoryDistribution: { category: ExpenseCategory; total: number; pct: number }[];
  momChangePct: number | null;
  deterministicSummary: string;
}

export interface ForecastPoint {
  monthKey: string;
  label: string;
  actual: number | null;
  forecast: number | null;
  low: number | null;
  high: number | null;
}

export interface CategoryForecast {
  category: ExpenseCategory;
  historicalMonthlyAvg: number;
  forecastNextMonth: number;
  trendPct: number;
  monthsObserved: number;
}

export interface VendorForecast {
  vendorName: string;
  historicalMonthlyAvg: number;
  forecastNextMonth: number;
  monthsObserved: number;
}

export interface FinancialForecastResult {
  available: boolean;
  reason?: string;
  currency: CurrencyCode;
  monthsObserved: number;
  minimumMonthsRequired: number;
  projectionPeriod: string;
  nextMonthForecast: number | null;
  historicalBaselineAvg: number | null;
  uncertaintyLow: number | null;
  uncertaintyHigh: number | null;
  confidenceLabel: 'Low' | 'Moderate' | 'Insufficient data';
  assumptions: string[];
  limitations: string;
  series: ForecastPoint[];
  categoryForecasts: CategoryForecast[];
  vendorForecasts: VendorForecast[];
  generatedAt: string;
}

export interface TaxIntelligenceSummary {
  currency: CurrencyCode;
  fxApplied: boolean;
  fxRate?: number;
  totalRecordedTax: number;
  confirmedTax: number;
  extractedTax: number;
  taxDocumentCount: number;
  missingTaxIdDocs: FinancialDocument[];
  missingTaxAmountDocs: FinancialDocument[];
  byVendor: { vendorName: string; tax: number; subtotal: number; effectiveRatePct: number | null; docCount: number }[];
  byMonth: { monthKey: string; label: string; tax: number; total: number; confirmedTax: number; extractedTax: number }[];
  byCategory: { category: ExpenseCategory; tax: number; docCount: number }[];
  taxRecords: FinancialDocument[];
  disclaimer: string;
}

export interface NaturalLanguageReportSpec {
  reportType: 'expense_summary' | 'invoice_report' | 'receipt_report' | 'vendor_spending' | 'tax_report' | 'category_comparison';
  title: string;
  currency: CurrencyCode;
  fromMonth: string; // YYYY-MM
  toMonth: string; // YYYY-MM
  paymentStatusFilter?: 'all' | 'paid' | 'unpaid' | 'partially_paid' | 'overdue';
  categoryFilter?: ExpenseCategory | 'all';
  explanation: string;
  limitations: string;
}

export interface AssistantKeyFigure {
  label: string;
  value: string;
}

export interface AssistantSupportingRef {
  documentId: string;
  label: string;
  date: string;
  amountLabel: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  error?: boolean;
  dateRange?: string;
  keyFigures?: AssistantKeyFigure[];
  supportingRefs?: AssistantSupportingRef[];
  limitations?: string;
  suggestedFollowUps?: string[];
  model?: string;
  usage?: {
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    cached?: boolean;
  };
}

export interface CompactWorkspaceContext {
  workspaceName: string;
  workspaceRole: WorkspaceRole | null;
  currency: CurrencyCode;
  fxNote: string;
  dateRange: { from: string | null; to: string | null };
  documentCount: number;
  hasIncomeData: boolean;
  overview: {
    totalExpenses: number;
    totalInvoiceValue: number;
    paidInvoiceValue: number;
    outstandingInvoiceValue: number;
    overdueInvoiceValue: number;
    receiptSpend: number;
    recordedTax: number;
    currentMonthKey: string | null;
    currentMonthSpend: number;
    previousMonthKey: string | null;
    previousMonthSpend: number | null;
    momChangePct: number | null;
  };
  nativeCurrencyTotals: {
    LKR: { expenses: number; invoices: number; receipts: number; tax: number; count: number };
    USD: { expenses: number; invoices: number; receipts: number; tax: number; count: number };
  };
  monthlySummaries: { month: string; total: number; invoices: number; receipts: number; tax: number; count: number }[];
  topCategories: { category: string; total: number; count: number }[];
  topVendors: { vendorName: string; total: number; count: number; outstanding: number }[];
  overdueInvoices: { id: string; vendorName: string; invoiceNumber: string; dueDate?: string; amount: number; currency: string }[];
  outstandingInvoices: { id: string; vendorName: string; invoiceNumber: string; status: string; amount: number; currency: string }[];
  anomalies: { title: string; type: string; severity: string; amount: number; baseline: number; currency: string }[];
  duplicateSummary: { exactPairs: number; possiblePairs: number };
  relevantDocuments: {
    id: string;
    date: string;
    vendorName: string;
    invoiceNumber: string;
    type: string;
    category: string;
    amount: number;
    tax: number;
    currency: string;
    status: string;
    verified: boolean;
  }[];
}
