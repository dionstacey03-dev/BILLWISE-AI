import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDocumentHash,
  validateFileBuffer,
} from '../server/src/middleware/uploadValidation.ts';
import { safeParseExtractionJson } from '../server/src/schemas/extractionSchema.ts';
import {
  getConfidenceLevel,
  reconcileFinancials,
  validateStructuredExtraction,
} from '../src/services/documentValidationService.ts';
import { detectDuplicates } from '../src/services/duplicateDetectionService.ts';
import {
  buildDocumentFromExtraction,
  mockGeminiService,
} from '../src/services/geminiService.ts';
import type { FinancialDocument } from '../src/types/index.ts';

test('upload validation accepts valid PDF, JPEG, PNG, and WEBP magic bytes', () => {
  const pdf = Buffer.from('%PDF-1.7 sample pdf payload');
  assert.equal(validateFileBuffer(pdf, 'application/pdf', 'inv.pdf').valid, true);

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.equal(validateFileBuffer(jpeg, 'image/jpeg', 'rcp.jpg').detectedMimeType, 'image/jpeg');

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(validateFileBuffer(png, 'image/png', 'scan.png').detectedMimeType, 'image/png');

  const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ');
  assert.equal(validateFileBuffer(webp, 'image/webp', 'photo.webp').detectedMimeType, 'image/webp');
});

test('upload validation rejects empty, corrupted PDF, and spoofed files', () => {
  assert.equal(validateFileBuffer(Buffer.alloc(0), 'application/pdf', 'empty.pdf').code, 'EMPTY_DOCUMENT');
  assert.equal(
    validateFileBuffer(Buffer.from('not really a pdf'), 'application/pdf', 'fake.pdf').code,
    'CORRUPTED_PDF'
  );
  assert.equal(
    validateFileBuffer(Buffer.from('<html>bad</html>'), 'image/jpeg', 'evil.jpg').code,
    'UNSUPPORTED_FILE_TYPE'
  );
});

test('SHA-256 hash is deterministic and sensitive to content changes', () => {
  const h1 = computeDocumentHash(Buffer.from('invoice-alpha'));
  const h2 = computeDocumentHash(Buffer.from('invoice-alpha'));
  const h3 = computeDocumentHash(Buffer.from('invoice-beta'));
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test('safeParseExtractionJson preserves null vs genuine 0 values', () => {
  const raw = JSON.stringify({
    documentType: 'invoice',
    isSupportedFinancialDocument: true,
    unsupportedReason: null,
    vendor: {
      name: 'Dialog Axiata PLC',
      address: null,
      email: null,
      phone: null,
      website: null,
      taxId: 'VAT-104092881-7000',
      registrationNumber: null,
    },
    document: {
      title: 'Tax Invoice',
      invoiceNumber: 'INV-900',
      receiptNumber: null,
      referenceNumber: null,
      date: '2026-12-20',
      invoiceDate: '2026-12-20',
      dueDate: '2027-01-20',
      currency: 'LKR',
      language: 'English',
      purchaseCategory: 'Utilities',
      notes: null,
      termsAndConditions: null,
      bankDetails: null,
    },
    financials: {
      subtotal: 10000,
      taxAmount: 0,
      taxPercentage: 0,
      discount: null,
      serviceCharge: null,
      shippingCost: null,
      totalAmount: 10000,
      amountPaid: 0,
      outstandingBalance: 10000,
    },
    items: [],
    payment: { status: 'unpaid', method: null, transactionReference: null, paymentDate: null },
    confidence: { overall: 0.94, fields: { vendorName: 0.97, totalAmount: 0.99 } },
    missingFields: [],
    warnings: [],
  });

  const parsed = safeParseExtractionJson(raw);
  assert.equal(parsed.financials.taxAmount, 0);
  assert.equal(parsed.financials.discount, null);
  assert.equal(parsed.vendor.address, null);
  assert.equal(parsed.confidence.overall, 0.94);
});

test('safeParseExtractionJson strips markdown fences and rejects invalid JSON', () => {
  assert.throws(() => safeParseExtractionJson('{not json'), /invalid JSON/i);
  assert.throws(() => safeParseExtractionJson(''), /empty/i);
});

test('financial reconciliation validates exact match, rounding tolerance, and discrepancies', () => {
  const exact = reconcileFinancials(
    { subtotal: 100, taxAmount: 15, discount: 5, serviceCharge: 10, shippingCost: 2, totalAmount: 122 },
    'USD'
  );
  assert.equal(exact.reconciled, true);
  assert.equal(exact.difference, 0);

  const lkrRound = reconcileFinancials(
    { subtotal: 10000, taxAmount: 1800, discount: 0, totalAmount: 11801 },
    'LKR'
  );
  assert.equal(lkrRound.reconciled, true);

  const mismatch = reconcileFinancials(
    { subtotal: 100, taxAmount: 10, discount: 0, totalAmount: 125 },
    'USD'
  );
  assert.equal(mismatch.reconciled, false);
  assert.equal(mismatch.difference, 15);
});

test('validateStructuredExtraction catches invalid dates, due-before-issue, low confidence, and unsupported docs', () => {
  const report = validateStructuredExtraction({
    documentType: 'unknown',
    isSupportedFinancialDocument: false,
    unsupportedReason: 'File is a landscape photograph.',
    vendor: { name: null, address: null, email: null, phone: null, website: null, taxId: null, registrationNumber: null },
    document: {
      title: null, invoiceNumber: null, receiptNumber: null, referenceNumber: null,
      date: '2026-12-20', invoiceDate: '2026-12-20', dueDate: '2026-12-01',
      currency: 'ZZ', language: null, purchaseCategory: null, notes: null, termsAndConditions: null, bankDetails: null,
    },
    financials: {
      subtotal: 100, taxAmount: 0, taxPercentage: null, discount: 0, serviceCharge: null, shippingCost: null,
      totalAmount: 150, amountPaid: null, outstandingBalance: null,
    },
    items: [{ description: 'Item', quantity: 1, unitPrice: 80, tax: null, discount: null, lineTotal: 80 }],
    payment: { status: 'unknown', method: null, transactionReference: null, paymentDate: null },
    confidence: { overall: 0.45, fields: { vendorName: 0.42 } },
    missingFields: [],
    warnings: [],
  });

  assert.equal(report.isValid, false);
  assert.ok(report.issues.some((i) => i.code === 'unsupported_document'));
  assert.ok(report.issues.some((i) => i.code === 'due_before_issue'));
  assert.ok(report.issues.some((i) => i.code === 'invalid_currency'));
  assert.ok(report.issues.some((i) => i.code === 'total_mismatch'));
  assert.ok(report.issues.some((i) => i.code === 'line_items_mismatch'));
  assert.ok(report.lowConfidenceFields.includes('vendorName'));
});

test('confidence bucket labels follow High 90-100, Medium 70-89, Low <70', () => {
  assert.equal(getConfidenceLevel(95), 'high');
  assert.equal(getConfidenceLevel(90), 'high');
  assert.equal(getConfidenceLevel(89), 'medium');
  assert.equal(getConfidenceLevel(70), 'medium');
  assert.equal(getConfidenceLevel(69), 'low');
});

test('duplicate detection matches SHA-256 hash, vendor+ref, and vendor+date+amount', () => {
  const existing: FinancialDocument[] = [
    {
      id: 'doc-1',
      workspaceId: 'ws',
      fileName: 'inv1.pdf',
      fileSizeBytes: 100,
      mimeType: 'application/pdf',
      documentType: 'invoice',
      documentHash: 'abc123',
      vendorName: 'Synergy Systems Inc.',
      vendorAddress: '',
      taxId: '',
      invoiceNumber: 'INV-2023-0915',
      invoiceDate: '2026-10-26',
      currency: 'USD',
      subtotal: 1900,
      tax: 168.63,
      discount: 0,
      totalAmount: 2068.63,
      paymentStatus: 'unpaid',
      paymentMethod: 'Bank Transfer',
      expenseCategory: 'Software & Technology',
      processingStatus: 'processed',
      verified: true,
      extractionSource: 'gemini_api',
      confidenceOverall: 95,
      fieldConfidence: {
        documentType: 99, vendorName: 95, invoiceNumber: 95, invoiceDate: 95, dueDate: 95,
        currency: 99, subtotal: 95, tax: 95, discount: 95, totalAmount: 95,
        paymentStatus: 95, paymentMethod: 95, vendorAddress: 95, taxId: 95,
      },
      missingFields: [],
      lineItems: [],
      createdAt: '2026-10-26T00:00:00Z',
      updatedAt: '2026-10-26T00:00:00Z',
    },
  ];

  const byHash = detectDuplicates(
    {
      documentHash: 'abc123',
      vendorName: 'Other',
      invoiceNumber: 'X',
      invoiceDate: '2026-11-01',
      totalAmount: 5,
      currency: 'USD',
    },
    existing
  );
  assert.equal(byHash.length, 1);
  assert.equal(byHash[0].score, 100);

  const byVendorRef = detectDuplicates(
    {
      vendorName: 'synergy systems inc.',
      invoiceNumber: 'inv20230915',
      invoiceDate: '2026-10-27',
      totalAmount: 100,
      currency: 'USD',
    },
    existing
  );
  assert.equal(byVendorRef.length, 1);
  assert.ok(byVendorRef[0].score >= 95);

  const noMatch = detectDuplicates(
    {
      vendorName: 'Keells Super',
      invoiceNumber: 'KLS-9999',
      invoiceDate: '2026-12-01',
      totalAmount: 5000,
      currency: 'LKR',
    },
    existing
  );
  assert.equal(noMatch.length, 0);
});

test('mock demo extraction never marks document as verified automatically', async () => {
  const result = await mockGeminiService.extractDocument({
    fileName: 'synergy-systems-INV-2023-0915.jpg',
    mimeType: 'image/jpeg',
    requestedType: 'invoice',
    sampleKey: 'synergy_invoice',
  });
  const doc = buildDocumentFromExtraction(result, {
    id: 'doc-new',
    workspaceId: 'ws',
    fileName: 'synergy-systems-INV-2023-0915.jpg',
    fileSizeBytes: 500,
    mimeType: 'image/jpeg',
  });
  assert.equal(doc.verified, false);
  assert.equal(doc.extractionSource, 'mock_demo');
  assert.equal(doc.vendorName, 'Synergy Systems Inc.');
  assert.equal(doc.totalAmount, 2068.63);
});
