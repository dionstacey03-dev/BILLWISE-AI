import React, { useMemo, useState } from 'react';
import { Eye, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { EXPENSE_CATEGORIES } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useToast } from '../hooks/useToast';
import { CurrencyCode, ExpenseCategory, FinancialDocument, PaymentMethod } from '../types';
import { formatDate, formatMoney } from '../utils/format';

export function ReceiptsPage() {
  const { documents, activeWorkspace, settings, addDocument, deleteDocument, navigate } = useAppState();
  const { pushToast } = useToast();

  const receipts = useMemo(
    () => documents.filter((d) => d.documentType === 'receipt'),
    [documents]
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailReceipt, setDetailReceipt] = useState<FinancialDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinancialDocument | null>(null);

  const [form, setForm] = useState({
    vendorName: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    expenseCategory: 'Food & Dining' as ExpenseCategory,
    paymentMethod: 'Corporate Card' as PaymentMethod,
    currency: 'LKR' as CurrencyCode,
    totalAmount: 0,
    invoiceNumber: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts
      .filter((r) => {
        if (categoryFilter !== 'all' && r.expenseCategory !== categoryFilter) return false;
        if (!q) return true;
        return (
          r.vendorName.toLowerCase().includes(q) ||
          r.invoiceNumber.toLowerCase().includes(q) ||
          r.expenseCategory.toLowerCase().includes(q) ||
          r.paymentMethod.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
  }, [receipts, categoryFilter, search]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vendorName.trim()) {
      pushToast({ title: 'Vendor name is required', variant: 'error' });
      return;
    }
    const now = new Date().toISOString();
    const ref = form.invoiceNumber.trim() || `RCP-${Math.floor(10000 + Math.random() * 89999)}`;
    const newDoc: FinancialDocument = {
      id: `doc-rcp-${Date.now()}`,
      workspaceId: activeWorkspace.id,
      fileName: `${ref.toLowerCase()}.jpg`,
      fileSizeBytes: 210000,
      mimeType: 'image/jpeg',
      documentType: 'receipt',
      vendorName: form.vendorName.trim(),
      vendorAddress: '',
      taxId: '',
      invoiceNumber: ref,
      invoiceDate: form.invoiceDate,
      currency: form.currency,
      subtotal: Number(form.totalAmount),
      tax: 0,
      discount: 0,
      totalAmount: Number(form.totalAmount),
      paymentStatus: 'paid',
      paymentMethod: form.paymentMethod,
      expenseCategory: form.expenseCategory,
      processingStatus: 'processed',
      verified: true,
      extractionSource: 'manual',
      confidenceOverall: 100,
      fieldConfidence: {
        documentType: 100, vendorName: 100, invoiceNumber: 100, invoiceDate: 100,
        dueDate: 0, currency: 100, subtotal: 100, tax: 100, discount: 100,
        totalAmount: 100, paymentStatus: 100, paymentMethod: 100, vendorAddress: 0, taxId: 0,
      },
      missingFields: [],
      lineItems: [
        {
          id: `li-${Date.now()}`,
          description: `${form.expenseCategory} purchase`,
          quantity: 1,
          unitPrice: Number(form.totalAmount),
          tax: 0,
          total: Number(form.totalAmount),
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    addDocument(newDoc);
    setCreateOpen(false);
    pushToast({ title: 'Receipt logged', description: newDoc.vendorName, variant: 'success' });
  };

  const inputCls =
    'w-full h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] focus:outline-none';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Receipts
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Organised expense receipts across all 8 spending categories ({receipts.length} records).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white text-xs font-medium self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Receipt
        </button>
      </div>

      {/* Category & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
              categoryFilter === 'all'
                ? 'bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#8B83FF]/15 dark:text-[#8B83FF]'
                : 'text-[#737B8C] dark:text-[#A1A7B5] hover:bg-[#ECEFF6] dark:hover:bg-[#191D29]'
            }`}
          >
            All Categories
          </button>
          {EXPENSE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                categoryFilter === cat
                  ? 'bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#8B83FF]/15 dark:text-[#8B83FF]'
                  : 'text-[#737B8C] dark:text-[#A1A7B5] hover:bg-[#ECEFF6] dark:hover:bg-[#191D29]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-4 h-4 text-[#737B8C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipts..."
            className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No receipts found"
            description="No receipts match your selected category or search query."
            actionLabel="Add Receipt"
            onAction={() => setCreateOpen(true)}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[740px]">
              <thead>
                <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                  <th className="py-3 px-5">Merchant</th>
                  <th className="py-3 px-4">Purchase Date</th>
                  <th className="py-3 px-4">Expense Category</th>
                  <th className="py-3 px-4">Payment Method</th>
                  <th className="py-3 px-4 text-right">Total Amount</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                {filtered.map((rcp) => (
                  <tr key={rcp.id} className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838] transition-colors">
                    <td className="py-3 px-5">
                      <p className="font-medium text-[#172033] dark:text-[#F5F6FA]">{rcp.vendorName}</p>
                      <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] font-mono">{rcp.invoiceNumber}</p>
                    </td>
                    <td className="py-3 px-4 text-[#737B8C] dark:text-[#A1A7B5] tabular-nums whitespace-nowrap">
                      {formatDate(rcp.invoiceDate, settings.dateFormat)}
                    </td>
                    <td className="py-3 px-4 text-[#172033] dark:text-[#F5F6FA] whitespace-nowrap">
                      {rcp.expenseCategory}
                    </td>
                    <td className="py-3 px-4 text-[#737B8C] dark:text-[#A1A7B5] whitespace-nowrap">
                      {rcp.paymentMethod}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA] whitespace-nowrap">
                      {formatMoney(rcp.totalAmount, rcp.currency)}
                    </td>
                    <td className="py-3 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailReceipt(rcp)}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#635BFF] hover:bg-[#635BFF]/10"
                          aria-label={`View receipt ${rcp.invoiceNumber}`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rcp)}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#E05252] hover:bg-[#E05252]/10"
                          aria-label={`Delete receipt ${rcp.invoiceNumber}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Receipt Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add receipt"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="receipt-form"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
            >
              Save Receipt
            </button>
          </>
        }
      >
        <form id="receipt-form" onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Merchant / Vendor *</label>
            <input
              type="text"
              required
              value={form.vendorName}
              onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Purchase Date</label>
            <input
              type="date"
              value={form.invoiceDate}
              onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Receipt Ref #</label>
            <input
              type="text"
              placeholder="Auto-generated"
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
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Payment Method</label>
            <select
              value={form.paymentMethod}
              onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
              className={inputCls}
            >
              {(['Corporate Card', 'Credit Card', 'Debit Card', 'Cash', 'Online Payment', 'Bank Transfer'] as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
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
            <label className="block text-xs font-medium mb-1">Total Amount</label>
            <input
              type="number"
              step="0.01"
              required
              value={form.totalAmount}
              onChange={(e) => setForm({ ...form, totalAmount: Number(e.target.value) })}
              className={`${inputCls} font-mono tabular-nums`}
            />
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailReceipt)}
        onClose={() => setDetailReceipt(null)}
        title={detailReceipt?.vendorName ?? ''}
        description={detailReceipt ? `${detailReceipt.invoiceNumber} · ${detailReceipt.expenseCategory}` : ''}
        size="md"
        footer={
          detailReceipt && (
            <button
              type="button"
              onClick={() => {
                const target = detailReceipt;
                setDetailReceipt(null);
                navigate('extraction', { documentId: target.id });
              }}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
            >
              Edit Extracted Details
            </button>
          )
        }
      >
        {detailReceipt && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-[#E4E7F0] dark:border-[#242A3B]">
              <div>
                <p className="text-[#737B8C] dark:text-[#A1A7B5]">Purchase Date</p>
                <p className="mt-1 tabular-nums">{formatDate(detailReceipt.invoiceDate, settings.dateFormat)}</p>
              </div>
              <div>
                <p className="text-[#737B8C] dark:text-[#A1A7B5]">Payment Method</p>
                <p className="mt-1">{detailReceipt.paymentMethod}</p>
              </div>
            </div>
            <div className="space-y-2">
              {detailReceipt.lineItems.map((li) => (
                <div key={li.id} className="flex justify-between gap-2">
                  <span>{li.quantity} × {li.description}</span>
                  <span className="font-mono tabular-nums">{formatMoney(li.total, detailReceipt.currency)}</span>
                </div>
              ))}
            </div>
            <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] flex justify-between text-sm font-semibold">
              <span>Total</span>
              <span className="font-mono tabular-nums text-[#635BFF] dark:text-[#8B83FF]">
                {formatMoney(detailReceipt.totalAmount, detailReceipt.currency)}
              </span>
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
            pushToast({ title: 'Receipt deleted', variant: 'info' });
          }
        }}
        title="Delete receipt?"
        message={`Remove receipt ${deleteTarget?.invoiceNumber} from ${deleteTarget?.vendorName}?`}
      />
    </div>
  );
}
