import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPENSE_CATEGORIES } from '../src/data/demoData.ts';
import {
  detectDuplicatePairs,
  detectDuplicates,
} from '../src/services/duplicateDetectionService.ts';
import {
  buildCompactAssistantContext,
  computeFinancialForecast,
  computeFinancialOverview,
  computeMonthlySummaries,
  computeTaxIntelligence,
  computeVendorIntelligence,
  detectSpendingAnomalies,
  generateSmartNotifications,
  suggestExpenseCategory,
} from '../src/services/financialIntelligenceService.ts';
import { buildDocumentPayload } from '../src/services/firestoreSanitizer.ts';
import type { FinancialDocument, Vendor } from '../src/types/index.ts';

function makeDoc(overrides: Partial<FinancialDocument> = {}): FinancialDocument {
  const id = overrides.id ?? `doc-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    workspaceId: 'ws-test',
    fileName: 'sample.pdf',
    fileSizeBytes: 12000,
    mimeType: 'application/pdf',
    documentType: 'invoice',
    vendorName: 'Acme Cloud',
    vendorAddress: 'Colombo',
    taxId: 'VAT-12345',
    invoiceNumber: 'INV-100',
    invoiceDate: '2026-10-15',
    dueDate: '2026-10-30',
    currency: 'LKR',
    subtotal: 10000,
    tax: 1800,
    discount: 0,
    totalAmount: 11800,
    paymentStatus: 'paid',
    paymentMethod: 'Bank Transfer',
    expenseCategory: 'Software & Technology',
    processingStatus: 'processed',
    verified: true,
    extractionSource: 'gemini_api',
    confidenceOverall: 95,
    fieldConfidence: {
      documentType: 95,
      vendorName: 95,
      invoiceNumber: 95,
      invoiceDate: 95,
      dueDate: 90,
      currency: 99,
      subtotal: 95,
      tax: 95,
      discount: 95,
      totalAmount: 98,
      paymentStatus: 95,
      paymentMethod: 95,
      vendorAddress: 90,
      taxId: 90,
    },
    missingFields: [],
    lineItems: [
      {
        id: `li-${id}-1`,
        description: 'Monthly cloud hosting subscription',
        quantity: 1,
        unitPrice: 10000,
        tax: 1800,
        total: 11800,
      },
    ],
    createdAt: '2026-10-15T10:00:00Z',
    updatedAt: '2026-10-15T10:00:00Z',
    ...overrides,
  };
}

function makeVendor(overrides: Partial<Vendor> = {}): Vendor {
  return {
    id: 'vnd-1',
    workspaceId: 'ws-test',
    name: 'Acme Cloud',
    email: 'billing@acme.example',
    phone: '+94 11 000 0000',
    address: 'Colombo',
    taxId: 'VAT-12345',
    defaultCategory: 'Software & Technology',
    country: 'Sri Lanka',
    accentColor: '#635BFF',
    ...overrides,
  };
}

test('overview keeps LKR and USD strictly separate and distinguishes missing income from zero', () => {
  const docs = [
    makeDoc({
      id: 'd1',
      currency: 'LKR',
      documentType: 'invoice',
      paymentStatus: 'paid',
      totalAmount: 50000,
      tax: 5000,
      invoiceDate: '2026-09-10',
    }),
    makeDoc({
      id: 'd2',
      currency: 'LKR',
      documentType: 'invoice',
      paymentStatus: 'overdue',
      totalAmount: 25000,
      tax: 2500,
      invoiceDate: '2026-10-10',
    }),
    makeDoc({
      id: 'd3',
      currency: 'USD',
      documentType: 'invoice',
      paymentStatus: 'unpaid',
      totalAmount: 100,
      tax: 10,
      invoiceDate: '2026-10-15',
    }),
    makeDoc({
      id: 'd4',
      currency: 'USD',
      documentType: 'receipt',
      paymentStatus: 'paid',
      totalAmount: 50,
      tax: 0,
      invoiceDate: '2026-10-18',
    }),
  ];

  const overview = computeFinancialOverview(docs, { displayCurrency: 'LKR' });
  assert.equal(overview.hasIncomeData, false);
  assert.ok(overview.incomeUnavailableReason.length > 10);
  assert.equal(overview.byCurrency.LKR.totalExpenses, 75000);
  assert.equal(overview.byCurrency.LKR.paidInvoiceValue, 50000);
  assert.equal(overview.byCurrency.LKR.outstandingInvoiceValue, 25000);
  assert.equal(overview.byCurrency.LKR.overdueInvoiceValue, 25000);
  assert.equal(overview.byCurrency.USD.totalExpenses, 150);
  assert.equal(overview.byCurrency.USD.outstandingInvoiceValue, 100);
  assert.equal(overview.byCurrency.USD.receiptSpend, 50);
  // Without FX rate, convertedTotals stays undefined so currencies are never silently mixed
  assert.equal(overview.convertedTotals, undefined);

  const overviewWithFx = computeFinancialOverview(docs, {
    displayCurrency: 'LKR',
    fxUsdToLkr: 300,
    fxSource: 'Test rate',
  });
  assert.ok(overviewWithFx.convertedTotals);
  assert.equal(overviewWithFx.convertedTotals.totalExpenses, 75000 + 150 * 300);
  assert.equal(overviewWithFx.fxRateUsed, 300);

  const monthly = computeMonthlySummaries(docs, 'LKR');
  assert.ok(monthly.every((m) => m.income === null));
});

test('smart expense categorization covers all 11 categories with confidence and matched terms', () => {
  assert.equal(EXPENSE_CATEGORIES.length, 11);

  const cases: { vendorName: string; desc: string; expected: string }[] = [
    { vendorName: 'Dialog Axiata', desc: 'Fiber internet utility bill', expected: 'Utilities' },
    { vendorName: 'Uber Rides', desc: 'Taxi fare Colombo airport', expected: 'Transportation' },
    { vendorName: 'Meta Ads', desc: 'Facebook social media campaign advertising', expected: 'Marketing' },
    { vendorName: 'Coursera Inc', desc: 'Annual online course certification tuition', expected: 'Education' },
    { vendorName: 'Dell Direct', desc: 'Latitude laptop hardware monitor equipment', expected: 'Equipment' },
    { vendorName: 'Asiri Hospital', desc: 'Clinic pharmacy medical consultation', expected: 'Healthcare' },
    { vendorName: 'Marriott Hotel', desc: 'Business flight booking & hotel stay', expected: 'Travel' },
    { vendorName: 'Coffee Bean', desc: 'Team lunch cafe catering meal', expected: 'Food & Dining' },
    { vendorName: 'Staples Store', desc: 'Printer paper toner stationery supplies', expected: 'Office Supplies' },
    { vendorName: 'AWS Cloud', desc: 'Cloud hosting SaaS license subscription', expected: 'Software & Technology' },
  ];

  for (const c of cases) {
    const res = suggestExpenseCategory(
      makeDoc({
        vendorName: c.vendorName,
        fileName: 'doc.pdf',
        lineItems: [{ id: '1', description: c.desc, quantity: 1, unitPrice: 100, tax: 0, total: 100 }],
      })
    );
    assert.equal(res.category, c.expected, `Expected ${c.expected} for ${c.vendorName}`);
    assert.ok(res.confidence >= 50 && res.confidence <= 100);
    assert.ok(res.matchedTerms.length > 0);
  }
});

test('duplicate detection distinguishes exact vs possible pairs using hash, fields, and line-item similarity', () => {
  const original = makeDoc({
    id: 'orig',
    vendorName: 'AWS Cloud',
    invoiceNumber: 'INV-500',
    invoiceDate: '2026-10-01',
    totalAmount: 200,
    currency: 'USD',
    documentHash: 'abc123hash',
    lineItems: [{ id: 'l1', description: 'EC2 compute instance monthly', quantity: 1, unitPrice: 200, tax: 0, total: 200 }],
  });
  const exactDup = makeDoc({
    id: 'dup-exact',
    vendorName: 'AWS Cloud',
    invoiceNumber: 'INV-500',
    invoiceDate: '2026-10-01',
    totalAmount: 200,
    currency: 'USD',
    documentHash: 'abc123hash',
  });
  const possibleDup = makeDoc({
    id: 'dup-possible',
    vendorName: 'AWS Cloud',
    invoiceNumber: 'INV-501',
    invoiceDate: '2026-10-05',
    totalAmount: 200,
    currency: 'USD',
    documentHash: 'different-hash',
    lineItems: [{ id: 'l2', description: 'EC2 compute instance monthly', quantity: 1, unitPrice: 200, tax: 0, total: 200 }],
  });

  const pairs = detectDuplicatePairs([original, exactDup, possibleDup]);
  assert.ok(pairs.some((p) => p.classification === 'exact' && p.duplicateDocId === 'dup-exact'));
  assert.ok(pairs.some((p) => p.classification === 'possible' && p.duplicateDocId === 'dup-possible'));

  const legacyMatches = detectDuplicates(
    {
      vendorName: 'AWS Cloud',
      invoiceNumber: 'INV-500',
      invoiceDate: '2026-10-01',
      totalAmount: 200,
      currency: 'USD',
    },
    [original]
  );
  assert.ok(legacyMatches.length >= 1);
});

test('anomaly detection flags spikes, repeated payments, and vendor price jumps without fraud wording', () => {
  const docs = [
    makeDoc({ id: 'a1', vendorName: 'VendorA', invoiceNumber: 'I-1', invoiceDate: '2026-07-10', totalAmount: 10000 }),
    makeDoc({ id: 'a2', vendorName: 'VendorA', invoiceNumber: 'I-2', invoiceDate: '2026-08-10', totalAmount: 10500 }),
    makeDoc({ id: 'a3', vendorName: 'VendorA', invoiceNumber: 'I-3', invoiceDate: '2026-09-10', totalAmount: 10200 }),
    // Large vendor price jump + large transaction
    makeDoc({ id: 'a4', vendorName: 'VendorA', invoiceNumber: 'I-4', invoiceDate: '2026-10-10', totalAmount: 50000 }),
    // Repeated payment within 7 days
    makeDoc({ id: 'a5', vendorName: 'VendorA', invoiceNumber: 'I-5', invoiceDate: '2026-10-12', totalAmount: 50000 }),
    // Separate baseline docs so IQR/z-score triggers cleanly
    makeDoc({ id: 'a6', vendorName: 'VendorB', invoiceNumber: 'B-1', invoiceDate: '2026-08-12', totalAmount: 9000 }),
    makeDoc({ id: 'a7', vendorName: 'VendorB', invoiceNumber: 'B-2', invoiceDate: '2026-09-12', totalAmount: 9500 }),
  ];

  const anomalies = detectSpendingAnomalies(docs);
  assert.ok(anomalies.length > 0);
  for (const a of anomalies) {
    const text = `${a.title} ${a.explanation} ${a.suggestedAction}`.toLowerCase();
    assert.equal(text.includes('fraud'), false, `Anomaly text must not allege fraud: ${text}`);
  }
  assert.ok(anomalies.some((a) => a.type === 'vendor_price_change' || a.type === 'repeated_payment'));
});

test('vendor intelligence computes spend, avg, outstanding, trend, and deterministic summary', () => {
  const vendors = [makeVendor()];
  const docs = [
    makeDoc({ id: 'v1', vendorId: 'vnd-1', invoiceDate: '2026-09-10', totalAmount: 10000, paymentStatus: 'paid' }),
    makeDoc({ id: 'v2', vendorId: 'vnd-1', invoiceDate: '2026-10-10', totalAmount: 15000, paymentStatus: 'unpaid' }),
  ];

  const metrics = computeVendorIntelligence(docs, vendors, { displayCurrency: 'LKR', fxUsdToLkr: 300 });
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0].transactionCount, 2);
  assert.equal(metrics[0].convertedTotal, 25000);
  assert.equal(metrics[0].averageTransactionValue, 12500);
  assert.equal(metrics[0].outstandingAmount, 15000);
  assert.equal(metrics[0].outstandingCount, 1);
  assert.equal(metrics[0].momChangePct, 50);
  assert.ok(metrics[0].deterministicSummary.includes('2 transaction(s)'));
  assert.ok(metrics[0].deterministicSummary.includes('50%'));
});

test('forecasting requires at least 3 active months and emits uncertainty bounds when sufficient', () => {
  const twoMonths = [
    makeDoc({ id: 'f1', invoiceDate: '2026-09-05', totalAmount: 10000 }),
    makeDoc({ id: 'f2', invoiceDate: '2026-10-05', totalAmount: 12000 }),
  ];
  const insufficient = computeFinancialForecast(twoMonths, 'LKR');
  assert.equal(insufficient.available, false);
  assert.equal(insufficient.confidenceLabel, 'Insufficient data');

  const fourMonths = [
    makeDoc({ id: 'f1', invoiceDate: '2026-07-05', totalAmount: 10000 }),
    makeDoc({ id: 'f2', invoiceDate: '2026-08-05', totalAmount: 11000 }),
    makeDoc({ id: 'f3', invoiceDate: '2026-09-05', totalAmount: 12000 }),
    makeDoc({ id: 'f4', invoiceDate: '2026-10-05', totalAmount: 13000 }),
  ];
  const valid = computeFinancialForecast(fourMonths, 'LKR');
  assert.equal(valid.available, true);
  assert.ok(valid.nextMonthForecast !== null && valid.nextMonthForecast > 0);
  assert.ok(valid.uncertaintyLow !== null && valid.uncertaintyHigh !== null);
  assert.ok(valid.uncertaintyLow <= valid.nextMonthForecast);
  assert.ok(valid.uncertaintyHigh >= valid.nextMonthForecast);
});

test('tax intelligence separates confirmed vs extracted tax and flags missing Tax IDs', () => {
  const docs = [
    makeDoc({ id: 't1', tax: 1800, taxId: 'VAT-1', verified: true, currency: 'LKR' }),
    makeDoc({ id: 't2', tax: 900, taxId: '', verified: false, currency: 'LKR' }),
    makeDoc({ id: 't3', tax: 50, taxId: 'VAT-US', verified: true, currency: 'USD' }),
  ];

  const taxLkr = computeTaxIntelligence(docs, 'LKR');
  assert.equal(taxLkr.totalRecordedTax, 2700);
  assert.equal(taxLkr.confirmedTax, 1800);
  assert.equal(taxLkr.extractedTax, 900);
  assert.equal(taxLkr.missingTaxIdDocs.length, 1);
  assert.equal(taxLkr.missingTaxIdDocs[0].id, 't2');
  assert.ok(taxLkr.disclaimer.toLowerCase().includes('not'));
});

test('smart notifications are deduplicated and compact assistant context caps relevant docs to 15', () => {
  const manyDocs = Array.from({ length: 30 }, (_, idx) =>
    makeDoc({
      id: `doc-${idx + 1}`,
      invoiceNumber: `INV-${idx + 1}`,
      invoiceDate: `2026-10-${String((idx % 28) + 1).padStart(2, '0')}`,
      paymentStatus: idx % 5 === 0 ? 'overdue' : 'paid',
      dueDate: idx % 5 === 0 ? '2026-09-01' : '2026-11-01',
    })
  );

  const anomalies = detectSpendingAnomalies(manyDocs);
  const dupPairs = detectDuplicatePairs(manyDocs);
  const notifs = generateSmartNotifications(manyDocs, anomalies, dupPairs, '2026-10-30');
  const uniqueIds = new Set(notifs.map((n) => n.id));
  assert.equal(notifs.length, uniqueIds.size, 'Notification IDs must be deduplicated');
  assert.ok(notifs.length > 0);

  const ctx = buildCompactAssistantContext(manyDocs, [makeVendor()], {
    workspaceName: 'Acme Workspace',
    workspaceRole: 'Owner',
    currency: 'LKR',
    fxUsdToLkr: 300,
    query: 'overdue invoices INV-1',
  });
  assert.ok(ctx.relevantDocuments.length <= 15);
  assert.equal(ctx.hasIncomeData, false);
});

test('firestore sanitizer persists new categories and optional smart-category confirmation fields', () => {
  const doc = makeDoc({
    expenseCategory: 'Marketing',
    categoryConfirmed: true,
    suggestedCategory: 'Marketing',
    suggestedCategoryConfidence: 92,
    suggestedCategoryReason: 'Matched keyword advertising',
  });
  const payload = buildDocumentPayload(doc, 'uid-1', 'ws-1', {
    createdAt: 'NOW',
    updatedAt: 'NOW',
  });
  assert.equal(payload.expenseCategory, 'Marketing');
  assert.equal(payload.categoryConfirmed, true);
  assert.equal(payload.suggestedCategory, 'Marketing');
  assert.equal(payload.suggestedCategoryConfidence, 92);
  assert.equal(payload.suggestedCategoryReason, 'Matched keyword advertising');
});
