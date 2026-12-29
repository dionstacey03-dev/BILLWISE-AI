import type {
  CurrencyCode,
  ExpenseCategory,
  FinancialDocument,
  NotificationItem,
  Vendor,
  WorkspaceRole,
} from '../types';
import type {
  CategoryForecast,
  CategorySuggestion,
  CompactWorkspaceContext,
  CurrencyTotals,
  DuplicatePair,
  FinancialForecastResult,
  FinancialOverviewMetrics,
  ForecastPoint,
  MonthlyFinancialSummary,
  SpendingAnomaly,
  TaxIntelligenceSummary,
  VendorForecast,
  VendorIntelligenceMetrics,
} from '../types/intelligence';
import { detectDuplicatePairs } from './duplicateDetectionService';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function monthLabel(monthKey: string): string {
  const year = monthKey.slice(2, 4);
  const mIdx = Number(monthKey.slice(5, 7)) - 1;
  if (mIdx < 0 || mIdx > 11) return monthKey;
  return `${MONTH_SHORT[mIdx]} '${year}`;
}

function nextMonthKey(monthKey: string, offset = 1): string {
  const y = Number(monthKey.slice(0, 4));
  const m = Number(monthKey.slice(5, 7)) - 1;
  const d = new Date(Date.UTC(y, m + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function convertAmount(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  fxUsdToLkr: number
): number {
  if (from === to) return amount;
  const safeFx = Number.isFinite(fxUsdToLkr) && fxUsdToLkr > 0 ? fxUsdToLkr : 300;
  if (from === 'USD' && to === 'LKR') return amount * safeFx;
  if (from === 'LKR' && to === 'USD') return amount / safeFx;
  return amount;
}

function emptyCurrencyTotals(currency: CurrencyCode): CurrencyTotals {
  return {
    currency,
    totalExpenses: 0,
    totalInvoiceValue: 0,
    paidInvoiceValue: 0,
    outstandingInvoiceValue: 0,
    overdueInvoiceValue: 0,
    receiptSpend: 0,
    recordedTax: 0,
    confirmedTax: 0,
    extractedTax: 0,
    documentCount: 0,
    invoiceCount: 0,
    receiptCount: 0,
  };
}

function accumulateDoc(target: CurrencyTotals, doc: FinancialDocument, amount: number, tax: number) {
  target.totalExpenses += amount;
  target.recordedTax += tax;
  target.documentCount += 1;
  if (doc.verified) target.confirmedTax += tax;
  else target.extractedTax += tax;

  if (doc.documentType === 'invoice') {
    target.invoiceCount += 1;
    target.totalInvoiceValue += amount;
    if (doc.paymentStatus === 'paid') {
      target.paidInvoiceValue += amount;
    } else {
      target.outstandingInvoiceValue += amount;
      if (doc.paymentStatus === 'overdue') {
        target.overdueInvoiceValue += amount;
      }
    }
  } else {
    target.receiptCount += 1;
    target.receiptSpend += amount;
  }
}

/**
 * Computes native LKR and USD financial metrics independently.
 * Never silently mixes currencies; converted totals are populated ONLY when an explicit FX rate is supplied.
 */
export function computeFinancialOverview(
  documents: FinancialDocument[],
  options: {
    displayCurrency: CurrencyCode;
    fxUsdToLkr?: number;
    fxSource?: string;
    fxEffectiveDate?: string;
  }
): FinancialOverviewMetrics {
  const byCurrency: Record<CurrencyCode, CurrencyTotals> = {
    LKR: emptyCurrencyTotals('LKR'),
    USD: emptyCurrencyTotals('USD'),
  };

  let processedCount = 0;
  let pendingProcessingCount = 0;
  let failedCount = 0;
  let verifiedCount = 0;

  let minDate: string | null = null;
  let maxDate: string | null = null;

  const fxEnabled = typeof options.fxUsdToLkr === 'number' && Number.isFinite(options.fxUsdToLkr) && options.fxUsdToLkr > 0;
  const convertedTotals = fxEnabled ? emptyCurrencyTotals(options.displayCurrency) : undefined;

  const monthSpend = new Map<string, number>();

  for (const doc of documents) {
    if (doc.processingStatus === 'processed') processedCount += 1;
    else if (doc.processingStatus === 'pending') pendingProcessingCount += 1;
    else failedCount += 1;
    if (doc.verified) verifiedCount += 1;

    if (doc.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(doc.invoiceDate)) {
      if (!minDate || doc.invoiceDate < minDate) minDate = doc.invoiceDate;
      if (!maxDate || doc.invoiceDate > maxDate) maxDate = doc.invoiceDate;
    }

    const cur: CurrencyCode = doc.currency === 'USD' ? 'USD' : 'LKR';
    const amt = Number.isFinite(doc.totalAmount) ? doc.totalAmount : 0;
    const tax = Number.isFinite(doc.tax) ? doc.tax : 0;
    accumulateDoc(byCurrency[cur], doc, amt, tax);

    if (convertedTotals && fxEnabled) {
      const cAmt = convertAmount(amt, cur, options.displayCurrency, options.fxUsdToLkr!);
      const cTax = convertAmount(tax, cur, options.displayCurrency, options.fxUsdToLkr!);
      accumulateDoc(convertedTotals, doc, cAmt, cTax);
      const mk = doc.invoiceDate?.slice(0, 7);
      if (mk && /^\d{4}-\d{2}$/.test(mk)) {
        monthSpend.set(mk, (monthSpend.get(mk) ?? 0) + cAmt);
      }
    } else if (cur === options.displayCurrency) {
      const mk = doc.invoiceDate?.slice(0, 7);
      if (mk && /^\d{4}-\d{2}$/.test(mk)) {
        monthSpend.set(mk, (monthSpend.get(mk) ?? 0) + amt);
      }
    }
  }

  for (const c of ['LKR', 'USD'] as CurrencyCode[]) {
    const t = byCurrency[c];
    t.totalExpenses = round2(t.totalExpenses);
    t.totalInvoiceValue = round2(t.totalInvoiceValue);
    t.paidInvoiceValue = round2(t.paidInvoiceValue);
    t.outstandingInvoiceValue = round2(t.outstandingInvoiceValue);
    t.overdueInvoiceValue = round2(t.overdueInvoiceValue);
    t.receiptSpend = round2(t.receiptSpend);
    t.recordedTax = round2(t.recordedTax);
    t.confirmedTax = round2(t.confirmedTax);
    t.extractedTax = round2(t.extractedTax);
  }
  if (convertedTotals) {
    convertedTotals.totalExpenses = round2(convertedTotals.totalExpenses);
    convertedTotals.totalInvoiceValue = round2(convertedTotals.totalInvoiceValue);
    convertedTotals.paidInvoiceValue = round2(convertedTotals.paidInvoiceValue);
    convertedTotals.outstandingInvoiceValue = round2(convertedTotals.outstandingInvoiceValue);
    convertedTotals.overdueInvoiceValue = round2(convertedTotals.overdueInvoiceValue);
    convertedTotals.receiptSpend = round2(convertedTotals.receiptSpend);
    convertedTotals.recordedTax = round2(convertedTotals.recordedTax);
    convertedTotals.confirmedTax = round2(convertedTotals.confirmedTax);
    convertedTotals.extractedTax = round2(convertedTotals.extractedTax);
  }

  const sortedMonths = Array.from(monthSpend.keys()).sort();
  const currentMonthKey = sortedMonths[sortedMonths.length - 1] ?? null;
  const previousMonthKey = currentMonthKey ? nextMonthKey(currentMonthKey, -1) : null;
  const currentMonthSpend = currentMonthKey ? round2(monthSpend.get(currentMonthKey) ?? 0) : 0;
  const previousMonthSpend =
    previousMonthKey && monthSpend.has(previousMonthKey)
      ? round2(monthSpend.get(previousMonthKey) ?? 0)
      : null;
  const momChangePct =
    previousMonthSpend !== null && previousMonthSpend > 0
      ? round2(((currentMonthSpend - previousMonthSpend) / previousMonthSpend) * 100)
      : null;

  return {
    totalDocuments: documents.length,
    processedCount,
    pendingProcessingCount,
    failedCount,
    verifiedCount,
    hasIncomeData: false,
    incomeUnavailableReason:
      'Income records are not tracked yet in this workspace. Only uploaded expense invoices and receipts are analysed.',
    byCurrency,
    displayCurrency: options.displayCurrency,
    fxRateUsed: fxEnabled ? options.fxUsdToLkr : undefined,
    fxSource: fxEnabled ? options.fxSource ?? 'Workspace reference rate' : undefined,
    fxEffectiveDate: fxEnabled ? options.fxEffectiveDate ?? new Date().toISOString().slice(0, 10) : undefined,
    convertedTotals,
    dateRange: { from: minDate, to: maxDate },
    currentMonthKey,
    previousMonthKey,
    currentMonthSpend,
    previousMonthSpend,
    momChangePct,
  };
}

export function computeMonthlySummaries(
  documents: FinancialDocument[],
  currency: CurrencyCode,
  fxUsdToLkr?: number
): MonthlyFinancialSummary[] {
  const map = new Map<string, MonthlyFinancialSummary>();
  const useFx = typeof fxUsdToLkr === 'number' && Number.isFinite(fxUsdToLkr) && fxUsdToLkr > 0;

  for (const doc of documents) {
    if (!useFx && doc.currency !== currency) continue;
    const mk = doc.invoiceDate?.slice(0, 7);
    if (!mk || !/^\d{4}-\d{2}$/.test(mk)) continue;

    const amt = useFx
      ? convertAmount(doc.totalAmount, doc.currency, currency, fxUsdToLkr!)
      : doc.totalAmount;
    const tax = useFx
      ? convertAmount(doc.tax, doc.currency, currency, fxUsdToLkr!)
      : doc.tax;

    const bucket = map.get(mk) ?? {
      monthKey: mk,
      label: monthLabel(mk),
      invoices: 0,
      receipts: 0,
      paidInvoices: 0,
      outstandingInvoices: 0,
      tax: 0,
      total: 0,
      documentCount: 0,
      income: null,
    };

    if (doc.documentType === 'invoice') {
      bucket.invoices += amt;
      if (doc.paymentStatus === 'paid') bucket.paidInvoices += amt;
      else bucket.outstandingInvoices += amt;
    } else {
      bucket.receipts += amt;
    }
    bucket.tax += tax;
    bucket.total += amt;
    bucket.documentCount += 1;
    map.set(mk, bucket);
  }

  return Array.from(map.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((m) => ({
      ...m,
      invoices: round2(m.invoices),
      receipts: round2(m.receipts),
      paidInvoices: round2(m.paidInvoices),
      outstandingInvoices: round2(m.outstandingInvoices),
      tax: round2(m.tax),
      total: round2(m.total),
    }));
}

const CATEGORY_RULES: { category: ExpenseCategory; keywords: string[]; weight: number }[] = [
  {
    category: 'Software & Technology',
    keywords: [
      'cloud', 'aws', 'azure', 'gcp', 'google workspace', 'saas', 'subscription', 'license',
      'software', 'hosting', 'domain', 'github', 'slack', 'figma', 'notion', 'adobe', 'api', 'server', 'openai', 'vercel',
    ],
    weight: 10,
  },
  {
    category: 'Marketing',
    keywords: [
      'ads', 'advertising', 'meta ads', 'facebook', 'google ads', 'campaign', 'seo', 'marketing',
      'branding', 'agency', 'promotion', 'social media', 'sponsorship', 'pr ', 'design', 'creative',
    ],
    weight: 10,
  },
  {
    category: 'Education',
    keywords: [
      'course', 'training', 'workshop', 'udemy', 'coursera', 'certification', 'seminar', 'conference',
      'tuition', 'book', 'learning', 'bootcamp', 'university', 'academy',
    ],
    weight: 10,
  },
  {
    category: 'Equipment',
    keywords: [
      'laptop', 'macbook', 'monitor', 'keyboard', 'mouse', 'hardware', 'printer', 'router',
      'camera', 'desk', 'chair', 'furniture', 'machinery', 'ups', 'server rack', 'ssd',
    ],
    weight: 10,
  },
  {
    category: 'Food & Dining',
    keywords: [
      'cafe', 'coffee', 'restaurant', 'lunch', 'dinner', 'breakfast', 'bakery', 'tea',
      'pizza', 'burger', 'catering', 'uber eats', 'food', 'dining', 'snack', 'bistro', 'grind',
    ],
    weight: 9,
  },
  {
    category: 'Transportation',
    keywords: [
      'uber', 'pickme', 'taxi', 'fuel', 'petrol', 'diesel', 'parking', 'toll', 'bus', 'train',
      'ride', 'cab', 'courier', 'delivery', 'shipping', 'freight', 'ceypetco', 'ioc',
    ],
    weight: 9,
  },
  {
    category: 'Travel',
    keywords: [
      'hotel', 'flight', 'airline', 'airways', 'booking.com', 'airbnb', 'visa', 'airport',
      'resort', 'accommodation', 'travel', 'baggage', 'itinerary',
    ],
    weight: 10,
  },
  {
    category: 'Utilities',
    keywords: [
      'electricity', 'water', 'ceb', 'leco', 'dialog', 'mobitel', 'slt', 'broadband', 'internet',
      'telecom', 'mobile', 'phone bill', 'utility', 'power', 'fiber', 'gas bill',
    ],
    weight: 10,
  },
  {
    category: 'Healthcare',
    keywords: [
      'pharmacy', 'hospital', 'clinic', 'doctor', 'medical', 'dental', 'health', 'medicine',
      'lab test', 'diagnostic', 'optical', 'insurance health', 'nawaloka', 'asiri', 'durdans',
    ],
    weight: 10,
  },
  {
    category: 'Office Supplies',
    keywords: [
      'stationery', 'paper', 'toner', 'ink', 'pen', 'notebook', 'supplies', 'folder', 'envelope',
      'cleaning', 'pantry', 'stapler', 'packaging', 'print',
    ],
    weight: 8,
  },
];

/**
 * Deterministic expense classifier across all 11 BILLWISE AI categories.
 * Returns a transparent suggestion + confidence + reason; never mutates a document.
 */
export function suggestExpenseCategory(doc: Pick<FinancialDocument, 'vendorName' | 'fileName' | 'notes' | 'lineItems' | 'expenseCategory'>): CategorySuggestion {
  const haystack = [
    doc.vendorName,
    doc.fileName,
    doc.notes ?? '',
    ...(doc.lineItems ?? []).map((li) => li.description),
  ]
    .join(' ')
    .toLowerCase();

  let bestCategory: ExpenseCategory = 'Other';
  let bestScore = 0;
  let bestTerms: string[] = [];

  for (const rule of CATEGORY_RULES) {
    const matched = rule.keywords.filter((kw) => haystack.includes(kw));
    if (matched.length === 0) continue;
    const score = matched.length * rule.weight + (haystack.includes(matched[0]) ? 4 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestCategory = rule.category;
      bestTerms = matched.slice(0, 4);
    }
  }

  if (bestScore === 0) {
    return {
      category: doc.expenseCategory || 'Other',
      confidence: 35,
      reason: 'No strong keyword signals found in vendor name, filename, or line items; manual review recommended.',
      source: 'deterministic',
      matchedTerms: [],
    };
  }

  const confidence = Math.min(94, 62 + bestTerms.length * 9);
  return {
    category: bestCategory,
    confidence,
    reason: `Matched terms (${bestTerms.join(', ')}) in vendor or line-item descriptions.`,
    source: 'deterministic',
    matchedTerms: bestTerms,
  };
}

/**
 * Deterministic statistical anomaly detection engine.
 * Never labels transactions fraudulent; flags unusual patterns with clear baselines and suggested actions.
 */
export function detectSpendingAnomalies(
  documents: FinancialDocument[],
  options: { currency?: CurrencyCode; fxUsdToLkr?: number } = {}
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];
  const now = new Date().toISOString();
  const baseCurrency = options.currency;
  const useFx =
    Boolean(baseCurrency) &&
    typeof options.fxUsdToLkr === 'number' &&
    Number.isFinite(options.fxUsdToLkr) &&
    options.fxUsdToLkr > 0;

  // Group docs by currency unless explicit FX conversion requested
  const groups = new Map<CurrencyCode, FinancialDocument[]>();
  if (useFx && baseCurrency) {
    groups.set(baseCurrency, documents);
  } else {
    for (const d of documents) {
      const c: CurrencyCode = d.currency === 'USD' ? 'USD' : 'LKR';
      if (baseCurrency && c !== baseCurrency) continue;
      const list = groups.get(c) ?? [];
      list.push(d);
      groups.set(c, list);
    }
  }

  const getAmt = (d: FinancialDocument, cur: CurrencyCode) =>
    useFx ? convertAmount(d.totalAmount, d.currency, cur, options.fxUsdToLkr!) : d.totalAmount;

  for (const [currency, docs] of groups.entries()) {
    if (docs.length < 3) continue;

    // 1. Unusually large transactions (IQR / mean + 2*stdDev)
    const amounts = docs.map((d) => getAmt(d, currency)).filter((n) => n > 0);
    if (amounts.length >= 4) {
      const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
      const variance = amounts.reduce((s, x) => s + (x - mean) ** 2, 0) / amounts.length;
      const stdDev = Math.sqrt(variance);
      const sorted = [...amounts].sort((a, b) => a - b);
      const q1 = sorted[Math.floor(sorted.length * 0.25)];
      const q3 = sorted[Math.floor(sorted.length * 0.75)];
      const iqrThreshold = q3 + 1.5 * (q3 - q1);
      const threshold = Math.max(mean + 2 * stdDev, iqrThreshold);

      for (const doc of docs) {
        const amt = getAmt(doc, currency);
        if (amt > threshold && mean > 0 && amt >= mean * 1.8) {
          const dev = amt - mean;
          const pct = Math.round((dev / mean) * 100);
          anomalies.push({
            id: `anom-large-${doc.id}`,
            type: 'large_transaction',
            severity: pct >= 180 ? 'high' : 'medium',
            title: `Unusually large transaction from ${doc.vendorName}`,
            currency,
            amount: round2(amt),
            baselineAmount: round2(mean),
            deviationAmount: round2(dev),
            deviationPct: pct,
            dateRange: doc.invoiceDate,
            supportingDocumentIds: [doc.id],
            vendorName: doc.vendorName,
            category: doc.expenseCategory,
            explanation: `This transaction is ${pct}% above the workspace mean (${currency} ${round2(mean).toLocaleString()}) across ${amounts.length} ${currency} records.`,
            suggestedAction: 'Confirm line items, quantity, and approval before payment.',
            limitations: `Statistical outlier check based on ${amounts.length} records in ${currency}; one-off annual renewals can legitimately exceed average size.`,
            generatedAt: now,
          });
        }
      }
    }

    // 2. Repeated similar payments within 7 days (non-exact duplicate check)
    const sortedByDate = [...docs].sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));
    for (let i = 0; i < sortedByDate.length; i += 1) {
      const a = sortedByDate[i];
      for (let j = i + 1; j < sortedByDate.length; j += 1) {
        const b = sortedByDate[j];
        if (a.vendorName.toLowerCase() !== b.vendorName.toLowerCase()) continue;
        const diffDays = Math.round(
          (Date.parse(b.invoiceDate) - Date.parse(a.invoiceDate)) / 86_400_000
        );
        if (diffDays > 7) break;
        const amtA = getAmt(a, currency);
        const amtB = getAmt(b, currency);
        if (amtA > 0 && Math.abs(amtA - amtB) / amtA <= 0.05) {
          anomalies.push({
            id: `anom-repeat-${a.id}-${b.id}`,
            type: 'repeated_payment',
            severity: diffDays <= 2 ? 'high' : 'medium',
            title: `Repeated similar payment to ${a.vendorName}`,
            currency,
            amount: round2(amtB),
            baselineAmount: round2(amtA),
            deviationAmount: round2(amtB - amtA),
            deviationPct: amtA > 0 ? round2(((amtB - amtA) / amtA) * 100) : null,
            dateRange: `${a.invoiceDate} to ${b.invoiceDate}`,
            supportingDocumentIds: [a.id, b.id],
            vendorName: a.vendorName,
            category: b.expenseCategory,
            explanation: `Two payments of similar value to ${a.vendorName} occurred within ${diffDays} day(s) (${a.invoiceNumber} and ${b.invoiceNumber}).`,
            suggestedAction: 'Review side-by-side in Duplicate Intelligence to confirm whether both charges are intentional.',
            limitations: 'Recurring weekly retainers or split deliveries can legitimately trigger this flag.',
            generatedAt: now,
          });
        }
      }
    }

    // 3. Vendor price jumps (>= 25% higher than prior average for same vendor)
    const byVendor = new Map<string, FinancialDocument[]>();
    for (const d of docs) {
      const k = d.vendorName.trim().toLowerCase();
      const arr = byVendor.get(k) ?? [];
      arr.push(d);
      byVendor.set(k, arr);
    }
    for (const [, vDocs] of byVendor.entries()) {
      if (vDocs.length < 2) continue;
      const ordered = [...vDocs].sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));
      const latest = ordered[ordered.length - 1];
      const prior = ordered.slice(0, -1);
      const priorAvg = prior.reduce((s, d) => s + getAmt(d, currency), 0) / prior.length;
      const latestAmt = getAmt(latest, currency);
      if (priorAvg > 0 && latestAmt >= priorAvg * 1.25 && latestAmt - priorAvg >= (currency === 'USD' ? 20 : 2500)) {
        const pct = Math.round(((latestAmt - priorAvg) / priorAvg) * 100);
        anomalies.push({
          id: `anom-price-${latest.id}`,
          type: 'vendor_price_change',
          severity: pct >= 75 ? 'high' : 'medium',
          title: `Higher-than-usual bill from ${latest.vendorName}`,
          currency,
          amount: round2(latestAmt),
          baselineAmount: round2(priorAvg),
          deviationAmount: round2(latestAmt - priorAvg),
          deviationPct: pct,
          dateRange: latest.invoiceDate,
          supportingDocumentIds: ordered.map((x) => x.id).slice(-4),
          vendorName: latest.vendorName,
          category: latest.expenseCategory,
          explanation: `Latest charge (${currency} ${round2(latestAmt).toLocaleString()}) is ${pct}% above the prior average of ${currency} ${round2(priorAvg).toLocaleString()} across ${prior.length} earlier record(s).`,
          suggestedAction: 'Check whether plan tier, tax rate, or usage volume increased.',
          limitations: 'Small vendor history increases sensitivity to variable usage charges.',
          generatedAt: now,
        });
      }
    }

    // 4. Category MoM spikes (>= 40%)
    const catMonth = new Map<string, Map<string, { total: number; docIds: string[] }>>();
    for (const d of docs) {
      const mk = d.invoiceDate?.slice(0, 7);
      if (!mk) continue;
      const mMap = catMonth.get(d.expenseCategory) ?? new Map();
      const entry = mMap.get(mk) ?? { total: 0, docIds: [] };
      entry.total += getAmt(d, currency);
      entry.docIds.push(d.id);
      mMap.set(mk, entry);
      catMonth.set(d.expenseCategory, mMap);
    }
    for (const [cat, mMap] of catMonth.entries()) {
      const months = Array.from(mMap.keys()).sort();
      if (months.length < 2) continue;
      const last = months[months.length - 1];
      const prev = months[months.length - 2];
      const lastVal = mMap.get(last)!.total;
      const prevVal = mMap.get(prev)!.total;
      if (prevVal > 0 && lastVal >= prevVal * 1.4 && lastVal - prevVal >= (currency === 'USD' ? 25 : 5000)) {
        const pct = Math.round(((lastVal - prevVal) / prevVal) * 100);
        anomalies.push({
          id: `anom-cat-${cat}-${last}-${currency}`,
          type: 'category_spike',
          severity: pct >= 100 ? 'high' : 'medium',
          title: `${cat} spending increased in ${monthLabel(last)}`,
          currency,
          amount: round2(lastVal),
          baselineAmount: round2(prevVal),
          deviationAmount: round2(lastVal - prevVal),
          deviationPct: pct,
          dateRange: `${prev} vs ${last}`,
          supportingDocumentIds: mMap.get(last)!.docIds.slice(0, 5),
          category: cat as ExpenseCategory,
          explanation: `${cat} spend rose by ${pct}% compared with ${monthLabel(prev)} (${currency} ${round2(prevVal).toLocaleString()} → ${round2(lastVal).toLocaleString()}).`,
          suggestedAction: 'Inspect the largest transactions in this category for unplanned costs.',
          limitations: 'Month-over-month comparisons can be affected by invoice timing or annual billing.',
          generatedAt: now,
        });
      }
    }

    // 5. Monthly overall spike (>= 35% vs trailing average)
    const monthlyMap = new Map<string, { total: number; docIds: string[] }>();
    for (const d of docs) {
      const mk = d.invoiceDate?.slice(0, 7);
      if (!mk) continue;
      const entry = monthlyMap.get(mk) ?? { total: 0, docIds: [] };
      entry.total += getAmt(d, currency);
      entry.docIds.push(d.id);
      monthlyMap.set(mk, entry);
    }
    const allMonths = Array.from(monthlyMap.keys()).sort();
    if (allMonths.length >= 3) {
      const latestMk = allMonths[allMonths.length - 1];
      const priorMks = allMonths.slice(0, -1);
      const baselineAvg =
        priorMks.reduce((s, mk) => s + monthlyMap.get(mk)!.total, 0) / priorMks.length;
      const latestTotal = monthlyMap.get(latestMk)!.total;
      if (baselineAvg > 0 && latestTotal >= baselineAvg * 1.35) {
        const pct = Math.round(((latestTotal - baselineAvg) / baselineAvg) * 100);
        anomalies.push({
          id: `anom-month-${latestMk}-${currency}`,
          type: 'monthly_spike',
          severity: pct >= 70 ? 'high' : 'medium',
          title: `Monthly ${currency} spend above baseline in ${monthLabel(latestMk)}`,
          currency,
          amount: round2(latestTotal),
          baselineAmount: round2(baselineAvg),
          deviationAmount: round2(latestTotal - baselineAvg),
          deviationPct: pct,
          dateRange: `${priorMks[0]} to ${latestMk}`,
          supportingDocumentIds: monthlyMap.get(latestMk)!.docIds.slice(0, 5),
          explanation: `Total ${currency} spend in ${monthLabel(latestMk)} is ${pct}% above the prior ${priorMks.length}-month average.`,
          suggestedAction: 'Review top vendor increases and one-time expenses for this month.',
          limitations: 'Based on recorded document dates; unlogged or pending receipts are excluded.',
          generatedAt: now,
        });
      }
    }
  }

  // 6. Exact duplicate flags
  const dupPairs = detectDuplicatePairs(documents).filter((p) => p.classification === 'exact').slice(0, 5);
  for (const pair of dupPairs) {
    anomalies.push({
      id: `anom-dup-${pair.id}`,
      type: 'potential_duplicate',
      severity: 'high',
      title: `Potential exact duplicate: ${pair.duplicate.vendorName}`,
      currency: pair.duplicate.currency,
      amount: round2(pair.duplicate.totalAmount),
      baselineAmount: round2(pair.original.totalAmount),
      deviationAmount: 0,
      deviationPct: 0,
      dateRange: `${pair.original.invoiceDate} / ${pair.duplicate.invoiceDate}`,
      supportingDocumentIds: [pair.original.id, pair.duplicate.id],
      vendorName: pair.duplicate.vendorName,
      category: pair.duplicate.expenseCategory,
      explanation: `Matched reasons: ${pair.reasons.join('; ')}.`,
      suggestedAction: 'Compare both records side-by-side before paying or exporting.',
      limitations: 'Automated detection never deletes or merges financial records.',
      generatedAt: now,
    });
  }

  const severityRank = { high: 0, medium: 1, low: 2 };
  return anomalies.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
}

export function computeVendorIntelligence(
  documents: FinancialDocument[],
  vendors: Vendor[],
  options: { displayCurrency: CurrencyCode; fxUsdToLkr: number }
): VendorIntelligenceMetrics[] {
  const map = new Map<string, { vendorId: string; vendorName: string; docs: FinancialDocument[] }>();

  for (const v of vendors) {
    map.set(v.name.trim().toLowerCase(), { vendorId: v.id, vendorName: v.name, docs: [] });
  }
  for (const d of documents) {
    const key = d.vendorName.trim().toLowerCase() || 'unknown';
    const existing = map.get(key);
    if (existing) {
      existing.docs.push(d);
    } else {
      map.set(key, { vendorId: d.vendorId ?? `v-${key}`, vendorName: d.vendorName || 'Unknown Vendor', docs: [d] });
    }
  }

  const results: VendorIntelligenceMetrics[] = [];
  for (const entry of map.values()) {
    const currencyTotals: Record<CurrencyCode, number> = { LKR: 0, USD: 0 };
    let convertedTotal = 0;
    let outstandingAmount = 0;
    let outstandingCount = 0;
    let paidCount = 0;
    let lastTransactionDate: string | null = null;
    const monthTotals = new Map<string, number>();
    const catTotals = new Map<ExpenseCategory, number>();

    for (const d of entry.docs) {
      currencyTotals[d.currency] += d.totalAmount;
      const cAmt = convertAmount(d.totalAmount, d.currency, options.displayCurrency, options.fxUsdToLkr);
      convertedTotal += cAmt;
      if (d.documentType === 'invoice') {
        if (d.paymentStatus === 'paid') paidCount += 1;
        else {
          outstandingCount += 1;
          outstandingAmount += cAmt;
        }
      }
      if (d.invoiceDate && (!lastTransactionDate || d.invoiceDate > lastTransactionDate)) {
        lastTransactionDate = d.invoiceDate;
      }
      const mk = d.invoiceDate?.slice(0, 7);
      if (mk) monthTotals.set(mk, (monthTotals.get(mk) ?? 0) + cAmt);
      catTotals.set(d.expenseCategory, (catTotals.get(d.expenseCategory) ?? 0) + cAmt);
    }

    const monthlyTrend = Array.from(monthTotals.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, total]) => ({ monthKey, label: monthLabel(monthKey), total: round2(total) }));

    let momChangePct: number | null = null;
    if (monthlyTrend.length >= 2) {
      const prev = monthlyTrend[monthlyTrend.length - 2].total;
      const curr = monthlyTrend[monthlyTrend.length - 1].total;
      if (prev > 0) momChangePct = round2(((curr - prev) / prev) * 100);
    }

    const categoryDistribution = Array.from(catTotals.entries())
      .map(([category, total]) => ({
        category,
        total: round2(total),
        pct: convertedTotal > 0 ? round2((total / convertedTotal) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    const txCount = entry.docs.length;
    let deterministicSummary = 'No recorded transactions for this vendor yet.';
    if (txCount > 0) {
      const trendText =
        momChangePct === null
          ? 'Not enough consecutive months to compute a month-over-month trend.'
          : momChangePct > 0
            ? `Spending increased ${momChangePct}% in the most recent active month compared with the prior month.`
            : momChangePct < 0
              ? `Spending decreased ${Math.abs(momChangePct)}% in the most recent active month compared with the prior month.`
              : 'Spending remained flat compared with the prior active month.';
      const outText =
        outstandingCount > 0
          ? ` ${outstandingCount} invoice(s) remain unpaid or overdue.`
          : '';
      deterministicSummary = `${txCount} transaction(s) recorded through ${lastTransactionDate ?? 'N/A'}. ${trendText}${outText}`;
    }

    results.push({
      vendorId: entry.vendorId,
      vendorName: entry.vendorName,
      currencyTotals: {
        LKR: round2(currencyTotals.LKR),
        USD: round2(currencyTotals.USD),
      },
      convertedTotal: round2(convertedTotal),
      transactionCount: txCount,
      averageTransactionValue: txCount > 0 ? round2(convertedTotal / txCount) : 0,
      lastTransactionDate,
      outstandingAmount: round2(outstandingAmount),
      outstandingCount,
      paidCount,
      monthlyTrend,
      categoryDistribution,
      momChangePct,
      deterministicSummary,
    });
  }

  return results.sort((a, b) => b.convertedTotal - a.convertedTotal);
}

/**
 * Deterministic financial forecasting using weighted moving average + OLS linear slope.
 * Refuses to invent projections when fewer than 3 historical months exist.
 */
export function computeFinancialForecast(
  documents: FinancialDocument[],
  currency: CurrencyCode,
  fxUsdToLkr?: number
): FinancialForecastResult {
  const MIN_MONTHS = 3;
  const now = new Date().toISOString();
  const monthly = computeMonthlySummaries(documents, currency, fxUsdToLkr);

  if (monthly.length < MIN_MONTHS) {
    return {
      available: false,
      reason: `At least ${MIN_MONTHS} distinct months of ${currency} transaction history are required for forecasting. Currently ${monthly.length} month(s) found.`,
      currency,
      monthsObserved: monthly.length,
      minimumMonthsRequired: MIN_MONTHS,
      projectionPeriod: 'Unavailable',
      nextMonthForecast: null,
      historicalBaselineAvg: null,
      uncertaintyLow: null,
      uncertaintyHigh: null,
      confidenceLabel: 'Insufficient data',
      assumptions: [],
      limitations: 'Forecasting requires historical spending consistency and does not extrapolate from sparse records.',
      series: [],
      categoryForecasts: [],
      vendorForecasts: [],
      generatedAt: now,
    };
  }

  const values = monthly.map((m) => m.total);
  const n = values.length;
  const baselineAvg = values.reduce((a, b) => a + b, 0) / n;

  // OLS slope
  const xMean = (n - 1) / 2;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    num += (i - xMean) * (values[i] - baselineAvg);
    den += (i - xMean) ** 2;
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = baselineAvg - slope * xMean;

  // Residual std dev for uncertainty band
  const residuals = values.map((y, i) => y - (intercept + slope * i));
  const rmse = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / Math.max(1, n - 1));

  // Weighted moving average of last 3 months
  const last3 = values.slice(-3);
  const wma = last3[0] * 0.2 + last3[1] * 0.3 + last3[2] * 0.5;
  const blendedNext = Math.max(0, 0.5 * wma + 0.5 * Math.max(0, intercept + slope * n));

  const lastMonthKey = monthly[monthly.length - 1].monthKey;
  const series: ForecastPoint[] = monthly.map((m) => ({
    monthKey: m.monthKey,
    label: m.label,
    actual: round2(m.total),
    forecast: null,
    low: null,
    high: null,
  }));

  const projMonths: string[] = [];
  for (let step = 1; step <= 3; step += 1) {
    const mk = nextMonthKey(lastMonthKey, step);
    projMonths.push(mk);
    const pointVal = Math.max(0, step === 1 ? blendedNext : blendedNext + slope * (step - 1) * 0.5);
    const band = rmse * Math.sqrt(step) * 0.85;
    series.push({
      monthKey: mk,
      label: monthLabel(mk),
      actual: null,
      forecast: round2(pointVal),
      low: round2(Math.max(0, pointVal - band)),
      high: round2(pointVal + band),
    });
  }

  // Category-level forecasts
  const useFx = typeof fxUsdToLkr === 'number' && Number.isFinite(fxUsdToLkr) && fxUsdToLkr > 0;
  const catMonths = new Map<ExpenseCategory, Map<string, number>>();
  const vendorMonths = new Map<string, Map<string, number>>();

  for (const d of documents) {
    if (!useFx && d.currency !== currency) continue;
    const mk = d.invoiceDate?.slice(0, 7);
    if (!mk) continue;
    const amt = useFx
      ? convertAmount(d.totalAmount, d.currency, currency, fxUsdToLkr!)
      : d.totalAmount;

    const cMap = catMonths.get(d.expenseCategory) ?? new Map<string, number>();
    cMap.set(mk, (cMap.get(mk) ?? 0) + amt);
    catMonths.set(d.expenseCategory, cMap);

    const vKey = d.vendorName || 'Unknown';
    const vMap = vendorMonths.get(vKey) ?? new Map<string, number>();
    vMap.set(mk, (vMap.get(mk) ?? 0) + amt);
    vendorMonths.set(vKey, vMap);
  }

  const categoryForecasts: CategoryForecast[] = Array.from(catMonths.entries())
    .map(([category, mMap]) => {
      const mVals = Array.from(mMap.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
      const avg = mVals.reduce((a, b) => a + b, 0) / n; // Normalize by total workspace months observed
      const trendPct =
        mVals.length >= 2 && mVals[0] > 0
          ? round2(((mVals[mVals.length - 1] - mVals[0]) / mVals[0]) * 100)
          : 0;
      const damp = Math.max(-0.2, Math.min(0.2, trendPct / 400));
      return {
        category,
        historicalMonthlyAvg: round2(avg),
        forecastNextMonth: round2(Math.max(0, avg * (1 + damp))),
        trendPct,
        monthsObserved: mMap.size,
      };
    })
    .sort((a, b) => b.forecastNextMonth - a.forecastNextMonth);

  const vendorForecasts: VendorForecast[] = Array.from(vendorMonths.entries())
    .filter(([, mMap]) => mMap.size >= 2)
    .map(([vendorName, mMap]) => {
      const sum = Array.from(mMap.values()).reduce((a, b) => a + b, 0);
      const avg = sum / mMap.size;
      return {
        vendorName,
        historicalMonthlyAvg: round2(avg),
        forecastNextMonth: round2(avg),
        monthsObserved: mMap.size,
      };
    })
    .sort((a, b) => b.forecastNextMonth - a.forecastNextMonth)
    .slice(0, 8);

  const cv = baselineAvg > 0 ? rmse / baselineAvg : 1;
  const confidenceLabel = n >= 6 && cv <= 0.45 ? 'Moderate' : 'Low';

  return {
    available: true,
    currency,
    monthsObserved: n,
    minimumMonthsRequired: MIN_MONTHS,
    projectionPeriod: `${monthLabel(projMonths[0])} – ${monthLabel(projMonths[2])}`,
    nextMonthForecast: round2(blendedNext),
    historicalBaselineAvg: round2(baselineAvg),
    uncertaintyLow: round2(Math.max(0, blendedNext - rmse * 0.85)),
    uncertaintyHigh: round2(blendedNext + rmse * 0.85),
    confidenceLabel,
    assumptions: [
      'Blends 3-month weighted moving average (50%) with damped linear trend (50%).',
      `Assumes spending cadence mirrors the last ${n} recorded month(s) (${monthly[0].label} – ${monthly[n - 1].label}).`,
      'Uncertainty range widens with forecast horizon based on historical residual standard deviation.',
      useFx
        ? `Cross-currency documents converted using reference rate 1 USD = ${fxUsdToLkr} LKR.`
        : `Restricted strictly to native ${currency} records without FX conversion.`,
    ],
    limitations:
      'Estimates are statistical projections, not guaranteed financial outcomes. Unplanned purchases, seasonal contracts, and exchange-rate shifts are not modeled.',
    series,
    categoryForecasts,
    vendorForecasts,
    generatedAt: now,
  };
}

export function computeTaxIntelligence(
  documents: FinancialDocument[],
  currency: CurrencyCode,
  fxUsdToLkr?: number
): TaxIntelligenceSummary {
  const useFx = typeof fxUsdToLkr === 'number' && Number.isFinite(fxUsdToLkr) && fxUsdToLkr > 0;
  const scoped = useFx ? documents : documents.filter((d) => d.currency === currency);

  let totalRecordedTax = 0;
  let confirmedTax = 0;
  let extractedTax = 0;
  let taxDocumentCount = 0;
  const missingTaxIdDocs: FinancialDocument[] = [];
  const missingTaxAmountDocs: FinancialDocument[] = [];
  const taxRecords: FinancialDocument[] = [];

  const vendorMap = new Map<string, { tax: number; subtotal: number; docCount: number }>();
  const monthMap = new Map<string, { tax: number; total: number; confirmedTax: number; extractedTax: number }>();
  const catMap = new Map<ExpenseCategory, { tax: number; docCount: number }>();

  for (const d of scoped) {
    const tax = useFx ? convertAmount(d.tax, d.currency, currency, fxUsdToLkr!) : d.tax;
    const subtotal = useFx ? convertAmount(d.subtotal, d.currency, currency, fxUsdToLkr!) : d.subtotal;
    const total = useFx ? convertAmount(d.totalAmount, d.currency, currency, fxUsdToLkr!) : d.totalAmount;

    if (!d.taxId || !d.taxId.trim()) missingTaxIdDocs.push(d);
    if (!Number.isFinite(d.tax) || d.tax <= 0) {
      missingTaxAmountDocs.push(d);
    } else {
      taxDocumentCount += 1;
      taxRecords.push(d);
      totalRecordedTax += tax;
      if (d.verified) confirmedTax += tax;
      else extractedTax += tax;

      const vEntry = vendorMap.get(d.vendorName) ?? { tax: 0, subtotal: 0, docCount: 0 };
      vEntry.tax += tax;
      vEntry.subtotal += subtotal;
      vEntry.docCount += 1;
      vendorMap.set(d.vendorName, vEntry);

      const cEntry = catMap.get(d.expenseCategory) ?? { tax: 0, docCount: 0 };
      cEntry.tax += tax;
      cEntry.docCount += 1;
      catMap.set(d.expenseCategory, cEntry);
    }

    const mk = d.invoiceDate?.slice(0, 7);
    if (mk && /^\d{4}-\d{2}$/.test(mk)) {
      const mEntry = monthMap.get(mk) ?? { tax: 0, total: 0, confirmedTax: 0, extractedTax: 0 };
      mEntry.tax += tax;
      mEntry.total += total;
      if (d.verified) mEntry.confirmedTax += tax;
      else mEntry.extractedTax += tax;
      monthMap.set(mk, mEntry);
    }
  }

  return {
    currency,
    fxApplied: useFx,
    fxRate: useFx ? fxUsdToLkr : undefined,
    totalRecordedTax: round2(totalRecordedTax),
    confirmedTax: round2(confirmedTax),
    extractedTax: round2(extractedTax),
    taxDocumentCount,
    missingTaxIdDocs,
    missingTaxAmountDocs,
    byVendor: Array.from(vendorMap.entries())
      .map(([vendorName, v]) => ({
        vendorName,
        tax: round2(v.tax),
        subtotal: round2(v.subtotal),
        effectiveRatePct: v.subtotal > 0 ? round2((v.tax / v.subtotal) * 100) : null,
        docCount: v.docCount,
      }))
      .sort((a, b) => b.tax - a.tax),
    byMonth: Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, m]) => ({
        monthKey,
        label: monthLabel(monthKey),
        tax: round2(m.tax),
        total: round2(m.total),
        confirmedTax: round2(m.confirmedTax),
        extractedTax: round2(m.extractedTax),
      })),
    byCategory: Array.from(catMap.entries())
      .map(([category, c]) => ({ category, tax: round2(c.tax), docCount: c.docCount }))
      .sort((a, b) => b.tax - a.tax),
    taxRecords: taxRecords.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate)),
    disclaimer:
      'Recorded tax amounts reflect values extracted from uploaded documents or manually confirmed by workspace users. This summary does not calculate legally owed taxes or certify tax compliance.',
  };
}

/**
 * Generates deduplicated, deterministic smart notifications from workspace records.
 * Uses stable deterministic IDs so repeated evaluations never flood the notification centre.
 */
export function generateSmartNotifications(
  documents: FinancialDocument[],
  anomalies: SpendingAnomaly[],
  duplicatePairs: DuplicatePair[],
  referenceDateIso = new Date().toISOString().slice(0, 10)
): NotificationItem[] {
  const items: NotificationItem[] = [];
  const now = new Date().toISOString();
  const refMs = Date.parse(referenceDateIso);

  const overdue = documents.filter(
    (d) => d.documentType === 'invoice' && d.paymentStatus === 'overdue'
  );
  if (overdue.length > 0) {
    items.push({
      id: `smart-overdue-${overdue.length}-${overdue.map((d) => d.id).sort().slice(0, 3).join('-')}`,
      title: `${overdue.length} overdue invoice${overdue.length === 1 ? '' : 's'}`,
      message: `${overdue.slice(0, 2).map((d) => d.vendorName).join(', ')} require follow-up.`,
      timestamp: now,
      read: false,
      severity: 'danger',
      route: 'invoices',
    });
  }

  const upcoming = documents.filter((d) => {
    if (d.documentType !== 'invoice' || d.paymentStatus === 'paid' || d.paymentStatus === 'overdue') return false;
    if (!d.dueDate) return false;
    const dueMs = Date.parse(d.dueDate);
    if (Number.isNaN(dueMs)) return false;
    const days = Math.round((dueMs - refMs) / 86_400_000);
    return days >= 0 && days <= 7;
  });
  if (upcoming.length > 0) {
    items.push({
      id: `smart-due-soon-${upcoming.length}`,
      title: `${upcoming.length} invoice${upcoming.length === 1 ? '' : 's'} due within 7 days`,
      message: `Upcoming payments include ${upcoming.slice(0, 2).map((d) => d.vendorName).join(', ')}.`,
      timestamp: now,
      read: false,
      severity: 'warning',
      route: 'invoices',
    });
  }

  const exactDups = duplicatePairs.filter((p) => p.classification === 'exact');
  if (exactDups.length > 0) {
    items.push({
      id: `smart-dup-${exactDups.length}-${exactDups[0].id}`,
      title: `${exactDups.length} potential exact duplicate${exactDups.length === 1 ? '' : 's'}`,
      message: `Review ${exactDups[0].duplicate.vendorName} (${exactDups[0].duplicate.invoiceNumber}) side-by-side.`,
      timestamp: now,
      read: false,
      severity: 'warning',
      route: 'insights',
    });
  }

  const highAnomalies = anomalies.filter((a) => a.severity === 'high' && a.type !== 'potential_duplicate');
  for (const a of highAnomalies.slice(0, 2)) {
    items.push({
      id: `smart-${a.id}`,
      title: a.title,
      message: a.explanation,
      timestamp: a.generatedAt,
      read: false,
      severity: 'warning',
      route: 'insights',
    });
  }

  const missingInfo = documents.filter((d) => !d.invoiceDate || !d.vendorName || (d.missingFields && d.missingFields.length > 2));
  if (missingInfo.length > 0) {
    items.push({
      id: `smart-missing-${missingInfo.length}`,
      title: `${missingInfo.length} document${missingInfo.length === 1 ? '' : 's'} missing key details`,
      message: 'Review incomplete fields before exporting tax or accounting summaries.',
      timestamp: now,
      read: false,
      severity: 'info',
      route: 'documents',
    });
  }

  const failed = documents.filter((d) => d.processingStatus === 'failed');
  if (failed.length > 0) {
    items.push({
      id: `smart-failed-${failed.length}`,
      title: `${failed.length} failed extraction${failed.length === 1 ? '' : 's'}`,
      message: 'Open AI Scanner or Documents to retry failed scans.',
      timestamp: now,
      read: false,
      severity: 'danger',
      route: 'documents',
    });
  }

  return items;
}

/**
 * Builds a minimal, aggregated, query-relevant context payload for Gemini AI Financial Assistant.
 * Prevents dumping the full Firestore workspace database into model prompts.
 */
export function buildCompactAssistantContext(
  documents: FinancialDocument[],
  vendors: Vendor[],
  params: {
    workspaceName: string;
    workspaceRole: WorkspaceRole | null;
    currency: CurrencyCode;
    fxUsdToLkr: number;
    query: string;
  }
): CompactWorkspaceContext {
  const overview = computeFinancialOverview(documents, {
    displayCurrency: params.currency,
    fxUsdToLkr: params.fxUsdToLkr,
  });
  const monthly = computeMonthlySummaries(documents, params.currency, params.fxUsdToLkr).slice(-12);
  const vendorMetrics = computeVendorIntelligence(documents, vendors, {
    displayCurrency: params.currency,
    fxUsdToLkr: params.fxUsdToLkr,
  }).slice(0, 10);
  const anomalies = detectSpendingAnomalies(documents, {
    currency: params.currency,
    fxUsdToLkr: params.fxUsdToLkr,
  }).slice(0, 6);
  const dupPairs = detectDuplicatePairs(documents);

  const catTotals = new Map<string, { total: number; count: number }>();
  for (const d of documents) {
    const amt = convertAmount(d.totalAmount, d.currency, params.currency, params.fxUsdToLkr);
    const cur = catTotals.get(d.expenseCategory) ?? { total: 0, count: 0 };
    cur.total += amt;
    cur.count += 1;
    catTotals.set(d.expenseCategory, cur);
  }

  const qTerms = params.query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const scoredDocs = documents
    .map((d) => {
      const hay = `${d.vendorName} ${d.invoiceNumber} ${d.expenseCategory} ${d.paymentStatus} ${d.documentType} ${d.invoiceDate}`.toLowerCase();
      const hits = qTerms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
      return { d, score: hits * 10 + (d.totalAmount > 0 ? 1 : 0) };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.d.totalAmount - a.d.totalAmount))
    .slice(0, 15)
    .map(({ d }) => ({
      id: d.id,
      date: d.invoiceDate,
      vendorName: d.vendorName,
      invoiceNumber: d.invoiceNumber,
      type: d.documentType,
      category: d.expenseCategory,
      amount: round2(d.totalAmount),
      tax: round2(d.tax),
      currency: d.currency,
      status: d.paymentStatus,
      verified: d.verified,
    }));

  const conv = overview.convertedTotals ?? overview.byCurrency[params.currency];

  return {
    workspaceName: params.workspaceName,
    workspaceRole: params.workspaceRole,
    currency: params.currency,
    fxNote: `Converted totals use workspace reference rate 1 USD = ${params.fxUsdToLkr} LKR. Native currency totals are also included so currencies are never mixed silently.`,
    dateRange: overview.dateRange,
    documentCount: overview.totalDocuments,
    hasIncomeData: overview.hasIncomeData,
    overview: {
      totalExpenses: conv.totalExpenses,
      totalInvoiceValue: conv.totalInvoiceValue,
      paidInvoiceValue: conv.paidInvoiceValue,
      outstandingInvoiceValue: conv.outstandingInvoiceValue,
      overdueInvoiceValue: conv.overdueInvoiceValue,
      receiptSpend: conv.receiptSpend,
      recordedTax: conv.recordedTax,
      currentMonthKey: overview.currentMonthKey,
      currentMonthSpend: overview.currentMonthSpend,
      previousMonthKey: overview.previousMonthKey,
      previousMonthSpend: overview.previousMonthSpend,
      momChangePct: overview.momChangePct,
    },
    nativeCurrencyTotals: {
      LKR: {
        expenses: overview.byCurrency.LKR.totalExpenses,
        invoices: overview.byCurrency.LKR.totalInvoiceValue,
        receipts: overview.byCurrency.LKR.receiptSpend,
        tax: overview.byCurrency.LKR.recordedTax,
        count: overview.byCurrency.LKR.documentCount,
      },
      USD: {
        expenses: overview.byCurrency.USD.totalExpenses,
        invoices: overview.byCurrency.USD.totalInvoiceValue,
        receipts: overview.byCurrency.USD.receiptSpend,
        tax: overview.byCurrency.USD.recordedTax,
        count: overview.byCurrency.USD.documentCount,
      },
    },
    monthlySummaries: monthly.map((m) => ({
      month: m.monthKey,
      total: m.total,
      invoices: m.invoices,
      receipts: m.receipts,
      tax: m.tax,
      count: m.documentCount,
    })),
    topCategories: Array.from(catTotals.entries())
      .map(([category, v]) => ({ category, total: round2(v.total), count: v.count }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 11),
    topVendors: vendorMetrics.map((v) => ({
      vendorName: v.vendorName,
      total: v.convertedTotal,
      count: v.transactionCount,
      outstanding: v.outstandingAmount,
    })),
    overdueInvoices: documents
      .filter((d) => d.documentType === 'invoice' && d.paymentStatus === 'overdue')
      .slice(0, 10)
      .map((d) => ({
        id: d.id,
        vendorName: d.vendorName,
        invoiceNumber: d.invoiceNumber,
        dueDate: d.dueDate,
        amount: round2(d.totalAmount),
        currency: d.currency,
      })),
    outstandingInvoices: documents
      .filter((d) => d.documentType === 'invoice' && d.paymentStatus !== 'paid')
      .slice(0, 12)
      .map((d) => ({
        id: d.id,
        vendorName: d.vendorName,
        invoiceNumber: d.invoiceNumber,
        status: d.paymentStatus,
        amount: round2(d.totalAmount),
        currency: d.currency,
      })),
    anomalies: anomalies.map((a) => ({
      title: a.title,
      type: a.type,
      severity: a.severity,
      amount: a.amount,
      baseline: a.baselineAmount,
      currency: a.currency,
    })),
    duplicateSummary: {
      exactPairs: dupPairs.filter((p) => p.classification === 'exact').length,
      possiblePairs: dupPairs.filter((p) => p.classification === 'possible').length,
    },
    relevantDocuments: scoredDocs,
  };
}
