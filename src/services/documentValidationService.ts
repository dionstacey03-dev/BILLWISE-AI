import {
  ConfidenceLevel,
  DocumentValidationReport,
  FinancialReconciliation,
  StructuredExtractionPayload,
  ValidationIssue,
} from '../types/extraction';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

export function getConfidenceLevel(percent: number): ConfidenceLevel {
  if (percent >= 90) return 'high';
  if (percent >= 70) return 'medium';
  return 'low';
}

export function normalizeConfidencePercent(raw: number): number {
  if (!Number.isFinite(raw) || raw < 0) return 0;
  const pct = raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export function isValidIsoDate(value: string | null | undefined): boolean {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function reconcileFinancials(
  input: {
    subtotal: number | null | undefined;
    taxAmount: number | null | undefined;
    discount: number | null | undefined;
    serviceCharge?: number | null | undefined;
    shippingCost?: number | null | undefined;
    totalAmount: number | null | undefined;
    lineItems?: Array<{ lineTotal: number | null | undefined }>;
  },
  currency?: string | null
): FinancialReconciliation {
  const tolerance = currency?.toUpperCase() === 'LKR' ? 1.0 : 0.05;
  const hasSubtotal = typeof input.subtotal === 'number' && Number.isFinite(input.subtotal);
  const hasTotal = typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount);

  const lineTotals = (input.lineItems ?? [])
    .map((li) => li.lineTotal)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const lineItemsSum =
    lineTotals.length > 0
      ? Number(lineTotals.reduce((acc, v) => acc + v, 0).toFixed(2))
      : null;

  const lineItemsMatchSubtotal =
    hasSubtotal && lineItemsSum !== null
      ? Math.abs(lineItemsSum - (input.subtotal as number)) <= tolerance
      : null;

  if (!hasSubtotal || !hasTotal) {
    return {
      canReconcile: false,
      expectedTotal: null,
      extractedTotal: hasTotal ? (input.totalAmount as number) : null,
      difference: null,
      tolerance,
      reconciled: false,
      lineItemsSum,
      lineItemsMatchSubtotal,
    };
  }

  const tax = typeof input.taxAmount === 'number' && Number.isFinite(input.taxAmount) ? input.taxAmount : 0;
  const service =
    typeof input.serviceCharge === 'number' && Number.isFinite(input.serviceCharge) ? input.serviceCharge : 0;
  const shipping =
    typeof input.shippingCost === 'number' && Number.isFinite(input.shippingCost) ? input.shippingCost : 0;
  const discount =
    typeof input.discount === 'number' && Number.isFinite(input.discount) ? input.discount : 0;

  const expectedTotal = Number(((input.subtotal as number) + tax + service + shipping - discount).toFixed(2));
  const extractedTotal = Number((input.totalAmount as number).toFixed(2));
  const difference = Number((extractedTotal - expectedTotal).toFixed(2));

  return {
    canReconcile: true,
    expectedTotal,
    extractedTotal,
    difference,
    tolerance,
    reconciled: Math.abs(difference) <= tolerance,
    lineItemsSum,
    lineItemsMatchSubtotal,
  };
}

/**
 * Deterministic financial, date, currency, confidence, and missing-field validation.
 * Never mutates extracted values to force reconciliation.
 */
export function validateStructuredExtraction(
  payload: StructuredExtractionPayload,
  options?: { roundingTolerance?: number }
): DocumentValidationReport {
  const issues: ValidationIssue[] = [];
  const missingRequiredFields: string[] = [];
  const lowConfidenceFields: string[] = [];

  if (!payload.isSupportedFinancialDocument || payload.documentType === 'unknown') {
    issues.push({
      code: 'unsupported_document',
      severity: 'error',
      field: 'documentType',
      message:
        payload.unsupportedReason ||
        'This file does not appear to be a supported invoice, receipt, credit note, or purchase order.',
    });
  }

  if (!payload.vendor.name || !payload.vendor.name.trim()) {
    missingRequiredFields.push('vendor.name');
    issues.push({
      code: 'missing_required_field',
      severity: 'warning',
      field: 'vendorName',
      message: 'Vendor name was not detected in the document.',
    });
  }

  const issueDate = payload.document.invoiceDate || payload.document.date;
  if (!issueDate) {
    missingRequiredFields.push('document.date');
    issues.push({
      code: 'missing_required_field',
      severity: 'warning',
      field: 'invoiceDate',
      message: 'Document date is missing.',
    });
  } else if (!isValidIsoDate(issueDate)) {
    issues.push({
      code: 'invalid_date',
      severity: 'warning',
      field: 'invoiceDate',
      message: `Document date "${issueDate}" is not a valid calendar date.`,
    });
  }

  if (payload.document.dueDate) {
    if (!isValidIsoDate(payload.document.dueDate)) {
      issues.push({
        code: 'invalid_date',
        severity: 'warning',
        field: 'dueDate',
        message: `Due date "${payload.document.dueDate}" is not a valid calendar date.`,
      });
    } else if (issueDate && isValidIsoDate(issueDate) && payload.document.dueDate < issueDate) {
      issues.push({
        code: 'due_before_issue',
        severity: 'warning',
        field: 'dueDate',
        message: 'Due date occurs earlier than the invoice/document date.',
      });
    }
  }

  if (!payload.document.currency || !CURRENCY_RE.test(payload.document.currency.toUpperCase())) {
    missingRequiredFields.push('document.currency');
    issues.push({
      code: 'invalid_currency',
      severity: 'warning',
      field: 'currency',
      message: 'Currency code is missing or invalid (expected ISO 4217 code such as LKR or USD).',
    });
  }

  if (payload.documentType === 'invoice' && !payload.document.invoiceNumber) {
    missingRequiredFields.push('document.invoiceNumber');
    issues.push({
      code: 'missing_required_field',
      severity: 'warning',
      field: 'invoiceNumber',
      message: 'Invoice number was not found.',
    });
  }

  if (payload.financials.totalAmount === null || !Number.isFinite(payload.financials.totalAmount)) {
    missingRequiredFields.push('financials.totalAmount');
    issues.push({
      code: 'missing_required_field',
      severity: 'error',
      field: 'totalAmount',
      message: 'Total amount is missing and must be entered manually.',
    });
  }

  const reconciliation = reconcileFinancials(
    {
      subtotal: payload.financials.subtotal,
      taxAmount: payload.financials.taxAmount,
      discount: payload.financials.discount,
      serviceCharge: payload.financials.serviceCharge,
      shippingCost: payload.financials.shippingCost,
      totalAmount: payload.financials.totalAmount,
      lineItems: payload.items,
    },
    payload.document.currency
  );

  if (typeof options?.roundingTolerance === 'number') {
    reconciliation.tolerance = options.roundingTolerance;
    if (reconciliation.difference !== null) {
      reconciliation.reconciled = Math.abs(reconciliation.difference) <= options.roundingTolerance;
    }
  }

  if (reconciliation.canReconcile && !reconciliation.reconciled && reconciliation.difference !== null) {
    issues.push({
      code: 'total_mismatch',
      severity: 'warning',
      field: 'totalAmount',
      message: `Total discrepancy detected: expected ${reconciliation.expectedTotal?.toFixed(2)} vs extracted ${reconciliation.extractedTotal?.toFixed(2)} (difference ${reconciliation.difference > 0 ? '+' : ''}${reconciliation.difference.toFixed(2)}).`,
    });
  }

  if (reconciliation.lineItemsMatchSubtotal === false && reconciliation.lineItemsSum !== null) {
    issues.push({
      code: 'line_items_mismatch',
      severity: 'warning',
      field: 'items',
      message: `Line items sum (${reconciliation.lineItemsSum.toFixed(2)}) does not match subtotal (${payload.financials.subtotal?.toFixed(2)}).`,
    });
  }

  Object.entries(payload.confidence.fields || {}).forEach(([field, score]) => {
    const pct = normalizeConfidencePercent(score);
    if (pct > 0 && pct < 70) {
      lowConfidenceFields.push(field);
      issues.push({
        code: 'low_confidence_field',
        severity: 'info',
        field,
        message: `Low extraction confidence (${pct}%) on "${field}" — please verify carefully.`,
      });
    }
  });

  const hasErrors = issues.some((i) => i.severity === 'error');
  const hasWarnings = issues.some((i) => i.severity === 'warning' || i.severity === 'error');

  return {
    isValid: !hasErrors,
    hasWarnings,
    issues,
    missingRequiredFields: Array.from(new Set([...missingRequiredFields, ...payload.missingFields])),
    lowConfidenceFields,
    reconciliation,
  };
}
