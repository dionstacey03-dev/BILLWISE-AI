import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Edit3,
  Eye,
  FileText,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { PaymentStatusText } from '../components/StatusText';
import { EXPENSE_CATEGORIES } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useToast } from '../hooks/useToast';
import {
  CurrencyCode,
  ExpenseCategory,
  FinancialDocument,
  InvoicePaymentStatus,
  PaymentMethod,
} from '../types';
import { formatDate, formatMoney, isInvoiceOverdue } from '../utils/format';

type InvStatusFilter = 'all' | InvoicePaymentStatus;

export function InvoicesPage() {
  const {
    documents,
    activeWorkspace,
    settings,
    addDocument,
    updateDocument,
    deleteDocument,
    navigate,
  } = useAppState();
  const { pushToast } = useToast();

  const invoices = useMemo(
    () => documents.filter((d) => d.documentType === 'invoice'),
    [documents]
  );

  const [statusFilter, setStatusFilter] = useState<InvStatusFilter>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialDocument | null>(null);
  const [detailInvoice, setDetailInvoice] = useState<FinancialDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinancialDocument | null>(null);

  const [form, setForm] = useState({
    vendorName: '',
    vendorAddress: '',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    currency: 'LKR' as CurrencyCode,
    subtotal: 0,
    tax: 0,
    paymentStatus: 'unpaid' as InvoicePaymentStatus,
    paymentMethod: 'Bank Transfer' as PaymentMethod,
    expenseCategory: 'Software & Technology' as ExpenseCategory,
    taxId: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices
      .filter((inv) => {
        if (statusFilter !== 'all' && inv.paymentStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          inv.vendorName.toLowerCase().includes(q) ||
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.expenseCategory.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
  }, [invoices, statusFilter, search]);

  const overdueCount = invoices.filter(
    (inv) => inv.paymentStatus === 'overdue' || isInvoiceOverdue(inv.dueDate, inv.paymentStatus)
  ).length;

  const openCreate = () => {
    setEditing(null);
    setForm({
      vendorName: '',
      vendorAddress: '',
      invoiceNumber: `INV-2026-${Math.floor(1000 + Math.random() * 8999)}`,
      invoiceDate: new Date().toISOString().slice(0, 10),
      dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      currency: settings.baseCurrency,
      subtotal: 0,
      tax: 0,
      paymentStatus: 'unpaid',
      paymentMethod: 'Bank Transfer',
      expenseCategory: 'Software & Technology',
      taxId: '',
    });
    setModalOpen(true);
  };

  const openEdit = (inv: FinancialDocument) => {
    setEditing(inv);
    setForm({
      vendorName: inv.vendorName,
      vendorAddress: inv.vendorAddress,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate ?? inv.invoiceDate,
      currency: inv.currency,
      subtotal: inv.subtotal,
      tax: inv.tax,
      paymentStatus: inv.paymentStatus,
      paymentMethod: inv.paymentMethod,
      expenseCategory: inv.expenseCategory,
      taxId: inv.taxId,
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vendorName.trim() || !form.invoiceNumber.trim()) {
      pushToast({ title: 'Vendor name and invoice number are required', variant: 'error' });
      return;
    }

    const totalAmount = Number((Number(form.subtotal) + Number(form.tax)).toFixed(form.currency === 'LKR' ? 0 : 2));

    if (editing) {
      updateDocument(editing.id, {
        vendorName: form.vendorName.trim(),
        vendorAddress: form.vendorAddress.trim(),
        invoiceNumber: form.invoiceNumber.trim(),
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        currency: form.currency,
        subtotal: Number(form.subtotal),
        tax: Number(form.tax),
        totalAmount,
        paymentStatus: form.paymentStatus,
        paymentMethod: form.paymentMethod,
        expenseCategory: form.expenseCategory,
        taxId: form.taxId.trim(),
      });
      pushToast({ title: 'Invoice updated', description: form.invoiceNumber, variant: 'success' });
    } else {
      const now = new Date().toISOString();
      const newDoc: FinancialDocument = {
        id: `doc-inv-${Date.now()}`,
        workspaceId: activeWorkspace.id,
        fileName: `${form.invoiceNumber.toLowerCase()}.pdf`,
        fileSizeBytes: 120400,
        mimeType: 'application/pdf',
        documentType: 'invoice',
        vendorName: form.vendorName.trim(),
        vendorAddress: form.vendorAddress.trim(),
        taxId: form.taxId.trim(),
        invoiceNumber: form.invoiceNumber.trim(),
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        currency: form.currency,
        subtotal: Number(form.subtotal),
        tax: Number(form.tax),
        discount: 0,
        totalAmount,
        paymentStatus: form.paymentStatus,
        paymentMethod: form.paymentMethod,
        expenseCategory: form.expenseCategory,
        processingStatus: 'processed',
        verified: true,
        extractionSource: 'manual',
        confidenceOverall: 100,
        fieldConfidence: {
          documentType: 100,
          vendorName: 100,
          invoiceNumber: 100,
          invoiceDate: 100,
          dueDate: 100,
          currency: 100,
          subtotal: 100,
          tax: 100,
          discount: 100,
          totalAmount: 100,
          paymentStatus: 100,
          paymentMethod: 100,
          vendorAddress: 100,
          taxId: 100,
        },
        missingFields: [],
        lineItems: [
          {
            id: `li-${Date.now()}`,
            description: `${form.expenseCategory} invoice entry`,
            quantity: 1,
            unitPrice: Number(form.subtotal),
            tax: Number(form.tax),
            total: Number(form.subtotal),
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      addDocument(newDoc);
      pushToast({ title: 'Invoice created', description: newDoc.invoiceNumber, variant: 'success' });
    }
    setModalOpen(false);
  };

  const inputCls =
    'w-full h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] focus:outline-none';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Invoices
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Track due dates, payment statuses, and vendor billing across {invoices.length} invoices.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white text-xs font-medium self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Create Invoice
        </button>
      </div>

      {overdueCount > 0 && (
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#E05252]/[0.07] border border-[#E05252]/25 text-xs">
          <AlertCircle className="w-4 h-4 text-[#E05252] shrink-0" />
          <span className="text-[#172033] dark:text-[#F5F6FA]">
            <strong className="font-semibold text-[#E05252]">{overdueCount} overdue</strong>{' '}
            {overdueCount === 1 ? 'invoice requires' : 'invoices require'} payment attention.
          </span>
        </div>
      )}

      {/* Status tabs & search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {([
            { id: 'all', label: 'All' },
            { id: 'paid', label: 'Paid' },
            { id: 'unpaid', label: 'Unpaid' },
            { id: 'partially_paid', label: 'Partially Paid' },
            { id: 'overdue', label: 'Overdue' },
          ] as { id: InvStatusFilter; label: string }[]).map((st) => {
            const count =
              st.id === 'all'
                ? invoices.length
                : invoices.filter((i) => i.paymentStatus === st.id).length;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  statusFilter === st.id
                    ? 'bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#8B83FF]/15 dark:text-[#8B83FF]'
                    : 'text-[#737B8C] dark:text-[#A1A7B5] hover:bg-[#ECEFF6] dark:hover:bg-[#191D29]'
                }`}
              >
                {st.label} <span className="ml-1 font-mono tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-[#737B8C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoices..."
            className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No invoices match your filter"
            description="Try a different payment status or create a new invoice record."
            actionLabel="Create Invoice"
            onAction={openCreate}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead>
                <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                  <th className="py-3 px-5">Invoice #</th>
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">Issued</th>
                  <th className="py-3 px-4">Due Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                {filtered.map((inv) => {
                  const overdue = inv.paymentStatus === 'overdue' || isInvoiceOverdue(inv.dueDate, inv.paymentStatus);
                  return (
                    <tr key={inv.id} className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838] transition-colors">
                      <td className="py-3 px-5 font-mono font-medium text-[#172033] dark:text-[#F5F6FA] whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#172033] dark:text-[#F5F6FA] truncate max-w-[180px]">
                          {inv.vendorName}
                        </p>
                        <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                          {inv.expenseCategory}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-[#737B8C] dark:text-[#A1A7B5] tabular-nums whitespace-nowrap">
                        {formatDate(inv.invoiceDate, settings.dateFormat)}
                      </td>
                      <td
                        className={`py-3 px-4 tabular-nums whitespace-nowrap ${
                          overdue ? 'text-[#E05252] font-medium' : 'text-[#737B8C] dark:text-[#A1A7B5]'
                        }`}
                      >
                        {formatDate(inv.dueDate, settings.dateFormat)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA] whitespace-nowrap">
                        {formatMoney(inv.totalAmount, inv.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <PaymentStatusText status={inv.paymentStatus} />
                      </td>
                      <td className="py-3 px-5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailInvoice(inv)}
                            className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#635BFF] hover:bg-[#635BFF]/10"
                            aria-label={`View ${inv.invoiceNumber}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(inv)}
                            className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#635BFF] hover:bg-[#635BFF]/10"
                            aria-label={`Edit ${inv.invoiceNumber}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(inv)}
                            className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#E05252] hover:bg-[#E05252]/10"
                            aria-label={`Delete ${inv.invoiceNumber}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit invoice ${editing.invoiceNumber}` : 'Create invoice record'}
        description="Store vendor invoice details locally in the demonstration workspace."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="invoice-form"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
            >
              {editing ? 'Save Changes' : 'Create Invoice'}
            </button>
          </>
        }
      >
        <form id="invoice-form" onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Vendor Name *</label>
            <input
              type="text"
              required
              value={form.vendorName}
              onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Invoice Number *</label>
            <input
              type="text"
              required
              value={form.invoiceNumber}
              onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Category</label>
            <select
              value={form.expenseCategory}
              onChange={(e) => setForm({ ...form, expenseCategory: e.target.value as ExpenseCategory })}
              className={inputCls}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Invoice Date</label>
            <input
              type="date"
              value={form.invoiceDate}
              onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Due Date</label>
            <input
              type="date"
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Currency</label>
            <select
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value as CurrencyCode })}
              className={inputCls}
            >
              <option value="LKR">LKR</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Payment Status</label>
            <select
              value={form.paymentStatus}
              onChange={(e) => setForm({ ...form, paymentStatus: e.target.value as InvoicePaymentStatus })}
              className={inputCls}
            >
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="overdue">Overdue</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Subtotal ({form.currency})</label>
            <input
              type="number"
              step="0.01"
              value={form.subtotal}
              onChange={(e) => setForm({ ...form, subtotal: Number(e.target.value) })}
              className={`${inputCls} font-mono tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Tax ({form.currency})</label>
            <input
              type="number"
              step="0.01"
              value={form.tax}
              onChange={(e) => setForm({ ...form, tax: Number(e.target.value) })}
              className={`${inputCls} font-mono tabular-nums`}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Vendor Address</label>
            <input
              type="text"
              value={form.vendorAddress}
              onChange={(e) => setForm({ ...form, vendorAddress: e.target.value })}
              className={inputCls}
            />
          </div>
        </form>
      </Modal>

      {/* Invoice Detail Modal */}
      <Modal
        open={Boolean(detailInvoice)}
        onClose={() => setDetailInvoice(null)}
        title={detailInvoice ? `Invoice ${detailInvoice.invoiceNumber}` : ''}
        description={detailInvoice?.vendorName}
        size="md"
        footer={
          detailInvoice && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = detailInvoice;
                  setDetailInvoice(null);
                  navigate('extraction', { documentId: target.id });
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346]"
              >
                Open Full Extraction View
              </button>
              {detailInvoice.paymentStatus !== 'paid' && (
                <button
                  type="button"
                  onClick={() => {
                    updateDocument(detailInvoice.id, { paymentStatus: 'paid' });
                    setDetailInvoice({ ...detailInvoice, paymentStatus: 'paid' });
                    pushToast({ title: 'Invoice marked as paid', variant: 'success' });
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#16A36A] text-white"
                >
                  Mark as Paid
                </button>
              )}
            </>
          )
        }
      >
        {detailInvoice && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 pb-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
              <div>
                <p className="text-[#737B8C] dark:text-[#A1A7B5]">Status</p>
                <div className="mt-1"><PaymentStatusText status={detailInvoice.paymentStatus} /></div>
              </div>
              <div>
                <p className="text-[#737B8C] dark:text-[#A1A7B5]">Payment Method</p>
                <p className="mt-1 font-medium">{detailInvoice.paymentMethod}</p>
              </div>
              <div>
                <p className="text-[#737B8C] dark:text-[#A1A7B5]">Issued Date</p>
                <p className="mt-1 tabular-nums">{formatDate(detailInvoice.invoiceDate, settings.dateFormat)}</p>
              </div>
              <div>
                <p className="text-[#737B8C] dark:text-[#A1A7B5]">Due Date</p>
                <p className="mt-1 tabular-nums">{formatDate(detailInvoice.dueDate, settings.dateFormat)}</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#737B8C] dark:text-[#A1A7B5]">Subtotal</span>
                <span className="font-mono tabular-nums">{formatMoney(detailInvoice.subtotal, detailInvoice.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#737B8C] dark:text-[#A1A7B5]">Tax</span>
                <span className="font-mono tabular-nums">{formatMoney(detailInvoice.tax, detailInvoice.currency)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold pt-2 border-t border-[#E4E7F0] dark:border-[#242A3B]">
                <span>Total Amount</span>
                <span className="font-mono tabular-nums text-[#635BFF] dark:text-[#8B83FF]">
                  {formatMoney(detailInvoice.totalAmount, detailInvoice.currency)}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteDocument(deleteTarget.id);
            pushToast({ title: 'Invoice deleted', variant: 'info' });
          }
        }}
        title="Delete invoice?"
        message={`Remove invoice ${deleteTarget?.invoiceNumber} from ${deleteTarget?.vendorName}?`}
      />
    </div>
  );
}
