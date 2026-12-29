import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { DocumentPreviewPanel } from '../components/DocumentPreviewPanel';
import { EmptyState } from '../components/EmptyState';
import { EXPENSE_CATEGORIES } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import {
  getConfidenceLevel,
  reconcileFinancials,
} from '../services/documentValidationService';
import { exportAsCsv, exportAsPdf } from '../services/exportService';
import { GeminiClientError, liveGeminiService } from '../services/geminiService';
import {
  CurrencyCode,
  DocumentType,
  ExpenseCategory,
  FinancialDocument,
  InvoicePaymentStatus,
  LineItem,
  PaymentMethod,
} from '../types';
import { formatMoney } from '../utils/format';

function ConfidenceLabel({ value }: { value?: number }) {
  if (value === undefined || value === 0) {
    return <span className="text-[11px] font-medium text-[#E05252]">Missing</span>;
  }
  const level = getConfidenceLevel(value);
  const color =
    level === 'high'
      ? 'text-[#16A36A]'
      : level === 'medium'
        ? 'text-[#E9A23B]'
        : 'text-[#E05252]';
  const label = level === 'high' ? 'High' : level === 'medium' ? 'Medium' : 'Low';
  return (
    <span className={`text-[11px] font-mono tabular-nums ${color}`} title="Model estimate, not a guaranteed probability">
      {value}% · {label}
    </span>
  );
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Corporate Card',
  'Online Payment',
  'Cash',
];

function displayNullable(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'Not present';
  return String(value);
}

export function ExtractionResultsPage() {
  const { markSessionExpired } = useAuth();
  const {
    activeWorkspace,
    documents,
    selectedDocumentId,
    setSelectedDocumentId,
    extractionBatchIds,
    updateDocument,
    getUploadedFile,
    checkDuplicates,
    aiHealth,
    logActivity,
    recordAuditEvent,
    navigate,
  } = useAppState();
  const { pushToast } = useToast();

  const sourceDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocumentId) ?? documents[0] ?? null,
    [documents, selectedDocumentId]
  );

  const [draft, setDraft] = useState<FinancialDocument | null>(sourceDoc);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [showExtended, setShowExtended] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [isReprocessing, setIsReprocessing] = useState(false);

  useEffect(() => {
    setDraft(sourceDoc);
    setValidationErrors([]);
  }, [sourceDoc]);

  const duplicates = useMemo(() => {
    if (!draft) return [];
    return checkDuplicates({
      id: draft.id,
      documentHash: draft.documentHash,
      vendorName: draft.vendorName,
      invoiceNumber: draft.invoiceNumber,
      invoiceDate: draft.invoiceDate,
      totalAmount: draft.totalAmount,
      currency: draft.currency,
    });
  }, [draft, checkDuplicates]);

  const reconciliation = useMemo(() => {
    if (!draft) return null;
    return reconcileFinancials(
      {
        subtotal: draft.subtotal,
        taxAmount: draft.tax,
        discount: draft.discount,
        serviceCharge: draft.serviceCharge ?? 0,
        shippingCost: draft.shippingCost ?? 0,
        totalAmount: draft.totalAmount,
        lineItems: draft.lineItems.map((li) => ({ lineTotal: li.total })),
      },
      draft.currency
    );
  }, [draft]);

  if (!draft) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="No document selected"
        description="Upload a document in the AI Scanner or choose a record from Documents to inspect its fields."
        actionLabel="Go to AI Scanner"
        onAction={() => navigate('scanner')}
      />
    );
  }

  const originalFile = getUploadedFile(draft.id);

  const updateField = <K extends keyof FinancialDocument>(key: K, value: FinancialDocument[K]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updateLineItem = (id: string, patch: Partial<LineItem>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextItems = prev.lineItems.map((item) => {
        if (item.id !== id) return item;
        const merged = { ...item, ...patch };
        merged.total = Number(
          (merged.quantity * merged.unitPrice).toFixed(prev.currency === 'LKR' ? 0 : 2)
        );
        return merged;
      });
      return { ...prev, lineItems: nextItems };
    });
  };

  const addLineItem = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        lineItems: [
          ...prev.lineItems,
          {
            id: `li-${Date.now()}`,
            description: 'New line item',
            quantity: 1,
            unitPrice: 0,
            tax: 0,
            total: 0,
          },
        ],
      };
    });
  };

  const removeLineItem = (id: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return { ...prev, lineItems: prev.lineItems.filter((item) => item.id !== id) };
    });
  };

  const recalculateTotals = () => {
    const sub = draft.lineItems.reduce((s, li) => s + li.quantity * li.unitPrice, 0);
    const tx = draft.lineItems.reduce((s, li) => s + li.tax, 0);
    const decimals = draft.currency === 'LKR' ? 0 : 2;
    const subtotal = Number(sub.toFixed(decimals));
    const tax = Number(tx.toFixed(decimals));
    const svc = draft.serviceCharge ?? 0;
    const ship = draft.shippingCost ?? 0;
    const totalAmount = Number(Math.max(0, subtotal + tax + svc + ship - draft.discount).toFixed(decimals));
    setDraft({ ...draft, subtotal, tax, totalAmount });
    pushToast({ title: 'Totals recalculated from line items', variant: 'info' });
  };

  const validateAndSave = (action: 'save' | 'verify' | 'reject') => {
    if (action !== 'reject') {
      const errs: string[] = [];
      if (!draft.vendorName.trim()) errs.push('Vendor name is required.');
      if (!draft.invoiceNumber.trim()) errs.push('Invoice / receipt number is required.');
      if (!draft.invoiceDate) errs.push('Document date is required.');
      if (draft.totalAmount < 0 || Number.isNaN(draft.totalAmount)) {
        errs.push('Total amount must be zero or greater.');
      }

      setValidationErrors(errs);
      if (errs.length > 0) {
        pushToast({
          title: 'Please resolve validation errors',
          description: errs[0],
          variant: 'error',
        });
        return;
      }
    }

    const missing: string[] = [];
    if (!draft.taxId.trim()) missing.push('vendor.taxId');
    if (!draft.vendorAddress.trim()) missing.push('vendor.address');
    if (draft.documentType === 'invoice' && !draft.dueDate) missing.push('document.dueDate');

    const now = new Date().toISOString();
    const patch: Partial<FinancialDocument> = {
      ...draft,
      missingFields: missing,
      processingStatus: action === 'reject' ? 'failed' : 'processed',
      verified: action === 'verify' ? true : action === 'reject' ? false : draft.verified,
      verifiedAt: action === 'verify' ? now : draft.verifiedAt,
      rejected: action === 'reject',
      errorMessage:
        action === 'reject'
          ? 'Extraction rejected during human review. Edit fields or reprocess document.'
          : undefined,
    };

    updateDocument(draft.id, patch);
    setDraft({ ...draft, ...patch });

    logActivity({
      title:
        action === 'verify'
          ? 'Extraction approved & verified'
          : action === 'reject'
            ? 'Extraction rejected'
            : 'Document saved (unverified)',
      description: `${draft.vendorName || draft.fileName} (${formatMoney(draft.totalAmount, draft.currency)})`,
      type: action === 'reject' ? 'error' : 'verified',
      documentId: draft.id,
    });

    pushToast({
      title:
        action === 'verify'
          ? 'Document verified and saved'
          : action === 'reject'
            ? 'Extraction marked rejected'
            : 'Changes saved',
      description:
        action === 'verify'
          ? `Verified at ${new Date(now).toLocaleTimeString()}.`
          : 'Saved to workspace repository.',
      variant: action === 'reject' ? 'warning' : 'success',
    });
  };

  const handleReprocessWithGemini = async () => {
    if (!originalFile) {
      pushToast({
        title: 'Original file not in memory',
        description: 'Re-upload this file in the AI Scanner to run Gemini extraction again.',
        variant: 'info',
      });
      return;
    }
    if (!aiHealth.geminiConfigured) {
      pushToast({
        title: 'Live Gemini AI unavailable',
        description: 'GEMINI_API_KEY is not configured on the server.',
        variant: 'error',
      });
      return;
    }

    setIsReprocessing(true);
    try {
      const result = await liveGeminiService.extractDocument({
        file: originalFile,
        fileName: draft.fileName,
        mimeType: draft.mimeType,
        requestedType: 'auto',
        workspaceId: activeWorkspace.id,
        forceReprocess: true,
      });

      const now = new Date().toISOString();
      const historyEntry = {
        id: `hist-${Date.now()}`,
        timestamp: now,
        source: 'gemini_api' as const,
        model: result.model || aiHealth.model,
        classifiedType: result.classification || result.documentType,
        overallConfidence: result.confidenceOverall,
        cached: Boolean(result.cached),
        summary: 'Reprocessed with Google Gemini (cache bypassed).',
      };

      const nextDoc: FinancialDocument = {
        ...draft,
        documentType: result.documentType,
        classification: result.classification || result.documentType,
        documentHash: result.documentHash,
        vendorName: result.vendorName,
        vendorAddress: result.vendorAddress,
        taxId: result.taxId,
        invoiceNumber: result.invoiceNumber,
        invoiceDate: result.invoiceDate,
        dueDate: result.dueDate,
        currency: result.currency,
        subtotal: result.subtotal,
        tax: result.tax,
        discount: result.discount,
        serviceCharge: result.serviceCharge,
        shippingCost: result.shippingCost,
        totalAmount: result.totalAmount,
        paymentStatus: result.paymentStatus,
        paymentMethod: result.paymentMethod,
        expenseCategory: result.expenseCategory,
        lineItems: result.lineItems,
        confidenceOverall: result.confidenceOverall,
        fieldConfidence: result.fieldConfidence,
        missingFields: result.missingFields,
        structuredExtraction: result.structuredExtraction,
        validationReport: result.validationReport,
        extractionSource: 'gemini_api',
        extractionModel: result.model,
        extractedAt: now,
        verified: false, // Always require fresh human review after reprocess!
        verifiedAt: undefined,
        rejected: false,
        processingStatus: result.isSupported === false ? 'failed' : 'processed',
        extractionHistory: [historyEntry, ...(draft.extractionHistory ?? [])],
      };

      updateDocument(draft.id, nextDoc);
      setDraft(nextDoc);
      pushToast({
        title: 'Reprocessed with Gemini AI',
        description: 'Review updated fields and approve to verify.',
        variant: 'success',
      });
    } catch (err) {
      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return;
      }
      pushToast({
        title: 'Reprocess failed',
        description: err instanceof Error ? err.message : 'Unable to reprocess document.',
        variant: 'error',
      });
    } finally {
      setIsReprocessing(false);
    }
  };

  const handleExport = (format: 'csv' | 'pdf') => {
    const payload = {
      title: `${draft.documentType === 'invoice' ? 'Invoice' : 'Receipt'} — ${draft.invoiceNumber}`,
      subtitle: `${draft.vendorName} · ${draft.invoiceDate}`,
      fileNameBase: `billwise-${draft.invoiceNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'document'}`,
      columns: ['Description', 'Qty', 'Unit Price', 'Tax', 'Total'],
      rows: draft.lineItems.map((li) => [
        li.description,
        li.quantity,
        formatMoney(li.unitPrice, draft.currency),
        formatMoney(li.tax, draft.currency),
        formatMoney(li.total, draft.currency),
      ]),
    };
    if (format === 'csv') exportAsCsv(payload);
    else exportAsPdf(payload);
    void recordAuditEvent(
      'export_generated',
      `Exported ${payload.title} (${format.toUpperCase()}).`,
      'document',
      draft.id,
      { format }
    );
    pushToast({
      title: `Exported ${format.toUpperCase()}`,
      description: `${payload.fileNameBase}.${format}`,
      variant: 'success',
    });
  };

  const batchDocs = extractionBatchIds
    .map((id) => documents.find((d) => d.id === id))
    .filter((d): d is FinancialDocument => Boolean(d));

  const sourceLabel =
    draft.extractionSource === 'gemini_api'
      ? `Gemini AI (${draft.extractionModel || 'gemini-helium'})`
      : draft.extractionSource === 'mock_demo'
        ? 'Demo Mock Data'
        : 'Manual Entry';

  const fieldCls =
    'w-full h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] dark:focus:border-[#8B83FF] focus:outline-none transition-colors';

  const structured = draft.structuredExtraction;

  return (
    <div className="space-y-5">
      {/* Top Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('documents')}
            className="mt-0.5 p-2 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#737B8C] dark:text-[#A1A7B5] hover:text-[#172033] dark:hover:text-[#F5F6FA] transition-colors shrink-0"
            aria-label="Back to documents"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-semibold text-[#172033] dark:text-[#F5F6FA] truncate">
                {draft.vendorName || draft.fileName}
              </h2>
              {draft.verified ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16A36A]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verified
                </span>
              ) : draft.rejected ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#E05252]">
                  <XCircle className="w-3.5 h-3.5" />
                  Rejected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#E9A23B]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Pending Human Verification
                </span>
              )}
            </div>
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
              {sourceLabel} · Classification: {(draft.classification || draft.documentType).replace('_', ' ')} ·
              Overall estimate: <span className="font-mono tabular-nums">{draft.confidenceOverall}%</span>
              {draft.verifiedAt && (
                <span> · Verified {new Date(draft.verifiedAt).toLocaleString()}</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {originalFile && (
            <button
              type="button"
              disabled={isReprocessing}
              onClick={() => void handleReprocessWithGemini()}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] disabled:opacity-50"
            >
              {isReprocessing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Reprocess
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => validateAndSave('reject')}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border border-[#E05252]/35 text-[#E05252] hover:bg-[#E05252]/10"
          >
            <XCircle className="w-3.5 h-3.5" />
            Reject
          </button>
          <button
            type="button"
            onClick={() => validateAndSave('save')}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={() => validateAndSave('verify')}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Approve &amp; Verify
          </button>
        </div>
      </div>

      {/* Batch Switcher */}
      {batchDocs.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] whitespace-nowrap">
            Scanned batch:
          </span>
          {batchDocs.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDocumentId(d.id)}
              className={`px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap transition-colors ${
                d.id === draft.id
                  ? 'border-[#635BFF] bg-[#635BFF]/10 text-[#635BFF] dark:text-[#8B83FF] font-medium'
                  : 'border-[#E4E7F0] dark:border-[#2C3346] text-[#737B8C] dark:text-[#A1A7B5]'
              }`}
            >
              {d.fileName}
            </button>
          ))}
        </div>
      )}

      {/* Duplicate Detection Alert */}
      {duplicates.length > 0 && (
        <div className="rounded-xl border border-[#E05252]/35 bg-[#E05252]/[0.07] p-4 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[#E05252]">
            <Copy className="w-4 h-4 shrink-0" />
            <span>Potential duplicate detected ({duplicates.length})</span>
          </div>
          <div className="space-y-1.5">
            {duplicates.slice(0, 3).map((dup) => (
              <div
                key={dup.documentId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[#172033] dark:text-[#F5F6FA]"
              >
                <span>
                  {dup.vendorName} · <span className="font-mono">{dup.invoiceNumber}</span> ·{' '}
                  {dup.invoiceDate} ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatMoney(dup.totalAmount, dup.currency as CurrencyCode)}
                  </span>{' '}
                  — <span className="text-[#737B8C] dark:text-[#A1A7B5]">{dup.reasons.join(', ')}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDocumentId(dup.documentId)}
                  className="text-xs font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline whitespace-nowrap shrink-0"
                >
                  Review existing
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Deterministic Financial Reconciliation + Validation Alerts */}
      {(validationErrors.length > 0 ||
        draft.missingFields.length > 0 ||
        draft.errorMessage ||
        (reconciliation?.canReconcile && !reconciliation.reconciled) ||
        (draft.validationReport?.issues.length ?? 0) > 0) && (
        <div className="rounded-xl border border-[#E9A23B]/40 bg-[#E9A23B]/[0.07] p-4 space-y-1.5 text-xs">
          {draft.errorMessage && <p className="font-medium text-[#E05252]">{draft.errorMessage}</p>}
          {validationErrors.map((err) => (
            <p key={err} className="font-medium text-[#E05252]">
              Validation: {err}
            </p>
          ))}
          {reconciliation?.canReconcile && !reconciliation.reconciled && (
            <p className="text-[#172033] dark:text-[#F5F6FA]">
              <span className="font-semibold text-[#E9A23B]">Total discrepancy:</span> Expected{' '}
              <span className="font-mono tabular-nums">
                {formatMoney(reconciliation.expectedTotal ?? 0, draft.currency)}
              </span>{' '}
              vs extracted{' '}
              <span className="font-mono tabular-nums">
                {formatMoney(reconciliation.extractedTotal ?? 0, draft.currency)}
              </span>{' '}
              (difference{' '}
              <span className="font-mono tabular-nums">
                {(reconciliation.difference ?? 0) > 0 ? '+' : ''}
                {reconciliation.difference?.toFixed(2)}
              </span>
              ). Extracted values are not auto-modified.
            </p>
          )}
          {draft.missingFields.length > 0 && (
            <p className="text-[#172033] dark:text-[#F5F6FA]">
              <span className="font-semibold text-[#E9A23B]">Missing fields:</span>{' '}
              {draft.missingFields.join(', ')}. Review and complete before approving.
            </p>
          )}
          {draft.validationReport?.issues
            .filter((i) => i.code === 'low_confidence_field' || i.code === 'invalid_date' || i.code === 'due_before_issue')
            .slice(0, 4)
            .map((issue, idx) => (
              <p key={idx} className="text-[#596275] dark:text-[#A1A7B5]">
                · {issue.message}
              </p>
            ))}
        </div>
      )}

      {/* Split Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Original Document Preview + Reconciliation Card */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Original document preview
              </h3>
              <span className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                {draft.extractionSource === 'gemini_api' ? 'Gemini AI' : draft.extractionSource === 'mock_demo' ? 'Demo Mock' : 'Manual'}
              </span>
            </div>
            <DocumentPreviewPanel doc={draft} />
          </div>

          {reconciliation?.canReconcile && (
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-[#172033] dark:text-[#F5F6FA]">
                  Financial reconciliation
                </h3>
                <span
                  className={`font-medium ${
                    reconciliation.reconciled ? 'text-[#16A36A]' : 'text-[#E9A23B]'
                  }`}
                >
                  {reconciliation.reconciled ? 'Balanced' : 'Discrepancy'}
                </span>
              </div>
              <div className="space-y-1 text-[#737B8C] dark:text-[#A1A7B5]">
                <div className="flex justify-between">
                  <span>Expected (Sub + Tax + Fees - Disc)</span>
                  <span className="font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
                    {formatMoney(reconciliation.expectedTotal ?? 0, draft.currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Extracted Total</span>
                  <span className="font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
                    {formatMoney(reconciliation.extractedTotal ?? 0, draft.currency)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-[#E4E7F0] dark:border-[#242A3B]">
                  <span>Rounding tolerance (±{reconciliation.tolerance.toFixed(2)})</span>
                  <span className="font-mono tabular-nums">
                    Δ {(reconciliation.difference ?? 0) > 0 ? '+' : ''}
                    {(reconciliation.difference ?? 0).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Extraction History */}
          {(draft.extractionHistory?.length ?? 0) > 0 && (
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#222838]"
              >
                <span className="inline-flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-[#737B8C]" />
                  Extraction history ({draft.extractionHistory?.length})
                </span>
                {showHistory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showHistory && (
                <div className="px-4 pb-4 space-y-3 border-t border-[#E4E7F0] dark:border-[#242A3B] pt-3">
                  {draft.extractionHistory!.map((h) => (
                    <div key={h.id} className="text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#172033] dark:text-[#F5F6FA]">
                          {h.source === 'gemini_api' ? `Gemini (${h.model})` : h.source}
                          {h.cached ? ' · Cached' : ''}
                        </span>
                        <span className="font-mono tabular-nums text-[#737B8C]">
                          {h.overallConfidence}%
                        </span>
                      </div>
                      <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                        {new Date(h.timestamp).toLocaleString()} · {h.summary}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Editable Structured Fields */}
        <div className="xl:col-span-7 space-y-6">
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-2 mb-5">
              <div>
                <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                  Extracted document fields
                </h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Confidence levels: High (90–100%) · Medium (70–89%) · Low (&lt;70%). Values are model estimates.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-type" className="text-xs font-medium">Document Type</label>
                  <ConfidenceLabel value={draft.fieldConfidence.documentType} />
                </div>
                <select
                  id="ex-type"
                  value={draft.documentType}
                  onChange={(e) => updateField('documentType', e.target.value as DocumentType)}
                  className={fieldCls}
                >
                  <option value="invoice">Invoice</option>
                  <option value="receipt">Receipt</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-cat" className="text-xs font-medium">Expense Category</label>
                </div>
                <select
                  id="ex-cat"
                  value={draft.expenseCategory}
                  onChange={(e) => updateField('expenseCategory', e.target.value as ExpenseCategory)}
                  className={fieldCls}
                >
                  {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div className="sm:col-span-2">
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-vendor" className="text-xs font-medium">Vendor Name *</label>
                  <ConfidenceLabel value={draft.fieldConfidence.vendorName} />
                </div>
                <input
                  id="ex-vendor"
                  type="text"
                  value={draft.vendorName}
                  onChange={(e) => updateField('vendorName', e.target.value)}
                  className={fieldCls}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-invno" className="text-xs font-medium">Invoice / Receipt Number *</label>
                  <ConfidenceLabel value={draft.fieldConfidence.invoiceNumber} />
                </div>
                <input
                  id="ex-invno"
                  type="text"
                  value={draft.invoiceNumber}
                  onChange={(e) => updateField('invoiceNumber', e.target.value)}
                  className={`${fieldCls} font-mono`}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-taxid" className="text-xs font-medium">Tax Identification Number</label>
                  <ConfidenceLabel value={draft.taxId ? draft.fieldConfidence.taxId || 85 : 0} />
                </div>
                <input
                  id="ex-taxid"
                  type="text"
                  placeholder="Missing — enter VAT / EIN / TIN"
                  value={draft.taxId}
                  onChange={(e) => updateField('taxId', e.target.value)}
                  className={`${fieldCls} font-mono ${!draft.taxId ? 'border-[#E9A23B]' : ''}`}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-date" className="text-xs font-medium">Invoice / Document Date *</label>
                  <ConfidenceLabel value={draft.fieldConfidence.invoiceDate} />
                </div>
                <input
                  id="ex-date"
                  type="date"
                  value={draft.invoiceDate}
                  onChange={(e) => updateField('invoiceDate', e.target.value)}
                  className={fieldCls}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-due" className="text-xs font-medium">Due Date</label>
                  <ConfidenceLabel value={draft.dueDate ? draft.fieldConfidence.dueDate || 85 : undefined} />
                </div>
                <input
                  id="ex-due"
                  type="date"
                  value={draft.dueDate ?? ''}
                  onChange={(e) => updateField('dueDate', e.target.value || undefined)}
                  className={fieldCls}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-currency" className="text-xs font-medium">Currency</label>
                  <ConfidenceLabel value={draft.fieldConfidence.currency} />
                </div>
                <select
                  id="ex-currency"
                  value={draft.currency}
                  onChange={(e) => updateField('currency', e.target.value as CurrencyCode)}
                  className={fieldCls}
                >
                  <option value="LKR">LKR — Sri Lankan Rupee</option>
                  <option value="USD">USD — US Dollar</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-paystatus" className="text-xs font-medium">Payment Status</label>
                  <ConfidenceLabel value={draft.fieldConfidence.paymentStatus} />
                </div>
                <select
                  id="ex-paystatus"
                  value={draft.paymentStatus}
                  onChange={(e) => updateField('paymentStatus', e.target.value as InvoicePaymentStatus)}
                  className={fieldCls}
                >
                  <option value="paid">Paid</option>
                  <option value="unpaid">Unpaid</option>
                  <option value="partially_paid">Partially Paid</option>
                  <option value="overdue">Overdue</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-method" className="text-xs font-medium">Payment Method</label>
                  <ConfidenceLabel value={draft.fieldConfidence.paymentMethod} />
                </div>
                <select
                  id="ex-method"
                  value={draft.paymentMethod}
                  onChange={(e) => updateField('paymentMethod', e.target.value as PaymentMethod)}
                  className={fieldCls}
                >
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-subtotal" className="text-xs font-medium">Subtotal ({draft.currency})</label>
                  <ConfidenceLabel value={draft.fieldConfidence.subtotal} />
                </div>
                <input
                  id="ex-subtotal"
                  type="number"
                  step="0.01"
                  value={draft.subtotal}
                  onChange={(e) => updateField('subtotal', Number(e.target.value))}
                  className={`${fieldCls} font-mono tabular-nums`}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-tax" className="text-xs font-medium">Tax ({draft.currency})</label>
                  <ConfidenceLabel value={draft.fieldConfidence.tax} />
                </div>
                <input
                  id="ex-tax"
                  type="number"
                  step="0.01"
                  value={draft.tax}
                  onChange={(e) => updateField('tax', Number(e.target.value))}
                  className={`${fieldCls} font-mono tabular-nums`}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-discount" className="text-xs font-medium">Discount ({draft.currency})</label>
                  <ConfidenceLabel value={draft.fieldConfidence.discount} />
                </div>
                <input
                  id="ex-discount"
                  type="number"
                  step="0.01"
                  value={draft.discount}
                  onChange={(e) => updateField('discount', Number(e.target.value))}
                  className={`${fieldCls} font-mono tabular-nums`}
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-total" className="text-xs font-medium">Total Amount ({draft.currency}) *</label>
                  <ConfidenceLabel value={draft.fieldConfidence.totalAmount} />
                </div>
                <input
                  id="ex-total"
                  type="number"
                  step="0.01"
                  value={draft.totalAmount}
                  onChange={(e) => updateField('totalAmount', Number(e.target.value))}
                  className={`${fieldCls} font-mono tabular-nums font-semibold`}
                />
              </div>

              <div className="sm:col-span-2">
                <div className="flex justify-between mb-1">
                  <label htmlFor="ex-address" className="text-xs font-medium">Vendor Address</label>
                  <ConfidenceLabel value={draft.vendorAddress ? draft.fieldConfidence.vendorAddress || 80 : 0} />
                </div>
                <input
                  id="ex-address"
                  type="text"
                  value={draft.vendorAddress}
                  onChange={(e) => updateField('vendorAddress', e.target.value)}
                  className={fieldCls}
                />
              </div>
            </div>

            {/* Extended Phase 2 Extracted Metadata */}
            {structured && (
              <div className="mt-5 pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B]">
                <button
                  type="button"
                  onClick={() => setShowExtended((v) => !v)}
                  className="flex items-center justify-between w-full text-xs font-semibold text-[#635BFF] dark:text-[#8B83FF]"
                >
                  <span>Additional extracted details (vendor contact, fees, payment ref, bank, notes)</span>
                  {showExtended ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showExtended && (
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {[
                      ['Document Title', structured.document.title],
                      ['Reference / PO #', structured.document.referenceNumber],
                      ['Receipt #', structured.document.receiptNumber],
                      ['Language', structured.document.language],
                      ['Vendor Email', structured.vendor.email],
                      ['Vendor Phone', structured.vendor.phone],
                      ['Vendor Website', structured.vendor.website],
                      ['Business Reg #', structured.vendor.registrationNumber],
                      ['Tax Percentage', structured.financials.taxPercentage !== null ? `${structured.financials.taxPercentage}%` : null],
                      ['Service Charge', structured.financials.serviceCharge],
                      ['Shipping Cost', structured.financials.shippingCost],
                      ['Amount Paid', structured.financials.amountPaid],
                      ['Outstanding Balance', structured.financials.outstandingBalance],
                      ['Transaction Reference', structured.payment.transactionReference],
                      ['Payment Date', structured.payment.paymentDate],
                      ['Bank Account Details', structured.document.bankDetails],
                      ['Additional Notes', structured.document.notes],
                      ['Terms & Conditions', structured.document.termsAndConditions],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="pb-2 border-b border-[#ECEFF6] dark:border-[#242A3B]">
                        <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">{label}</p>
                        <p
                          className={`mt-0.5 break-words ${
                            val === null || val === undefined || val === ''
                              ? 'text-[#737B8C] italic'
                              : 'text-[#172033] dark:text-[#F5F6FA] font-mono tabular-nums'
                          }`}
                        >
                          {displayNullable(val as string | number | null | undefined)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Itemised Line Items Table */}
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
              <div>
                <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                  Itemised line items
                </h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                  Adjust quantities, unit prices, or tax values
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={recalculateTotals}
                  className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
                >
                  Recalculate totals
                </button>
                <button
                  type="button"
                  onClick={addLineItem}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#635BFF]/10 dark:bg-[#8B83FF]/15 text-[#635BFF] dark:text-[#8B83FF]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add row
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                    <th className="py-2.5 px-4">Item Description</th>
                    <th className="py-2.5 px-2 w-16 text-right">Qty</th>
                    <th className="py-2.5 px-2 w-28 text-right">Unit Price</th>
                    <th className="py-2.5 px-2 w-24 text-right">Tax</th>
                    <th className="py-2.5 px-3 w-28 text-right">Total</th>
                    <th className="py-2.5 px-3 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                  {draft.lineItems.map((item) => (
                    <tr key={item.id}>
                      <td className="p-2 pl-4">
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => updateLineItem(item.id, { description: e.target.value })}
                          className="w-full h-8 px-2 text-xs rounded bg-transparent border border-transparent hover:border-[#E4E7F0] dark:hover:border-[#2C3346] focus:border-[#635BFF] focus:bg-[#F7F8FC] dark:focus:bg-[#10121A] focus:outline-none"
                          aria-label="Item description"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => updateLineItem(item.id, { quantity: Number(e.target.value) })}
                          className="w-full h-8 px-2 text-xs text-right font-mono tabular-nums rounded bg-transparent border border-transparent hover:border-[#E4E7F0] dark:hover:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
                          aria-label="Quantity"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={item.unitPrice}
                          onChange={(e) => updateLineItem(item.id, { unitPrice: Number(e.target.value) })}
                          className="w-full h-8 px-2 text-xs text-right font-mono tabular-nums rounded bg-transparent border border-transparent hover:border-[#E4E7F0] dark:hover:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
                          aria-label="Unit price"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={item.tax}
                          onChange={(e) => updateLineItem(item.id, { tax: Number(e.target.value) })}
                          className="w-full h-8 px-2 text-xs text-right font-mono tabular-nums rounded bg-transparent border border-transparent hover:border-[#E4E7F0] dark:hover:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
                          aria-label="Tax"
                        />
                      </td>
                      <td className="p-2 px-3 text-right font-mono tabular-nums font-medium">
                        {formatMoney(item.total, draft.currency)}
                      </td>
                      <td className="p-2 pr-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeLineItem(item.id)}
                          className="p-1 rounded text-[#737B8C] hover:text-[#E05252] transition-colors"
                          aria-label="Remove line item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
