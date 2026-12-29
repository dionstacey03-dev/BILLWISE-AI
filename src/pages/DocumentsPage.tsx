import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderOpen,
  LayoutGrid,
  List,
  Receipt,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DocumentPreviewPanel } from '../components/DocumentPreviewPanel';
import { EmptyState } from '../components/EmptyState';
import { ProcessingStatusText } from '../components/StatusText';
import { useAppState } from '../hooks/useAppState';
import { useToast } from '../hooks/useToast';
import { exportAsPdf } from '../services/exportService';
import { FinancialDocument } from '../types';
import { formatDate, formatMoney } from '../utils/format';

type DocTab = 'all' | 'invoice' | 'receipt' | 'pending' | 'processed' | 'failed';
type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'vendor_asc';

const PAGE_SIZE = 8;

export function DocumentsPage() {
  const { documents, settings, deleteDocument, navigate } = useAppState();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<DocTab>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortOption>('date_desc');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<FinancialDocument | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (tab === 'invoice' && d.documentType !== 'invoice') return false;
      if (tab === 'receipt' && d.documentType !== 'receipt') return false;
      if (tab === 'pending' && d.processingStatus !== 'pending') return false;
      if (tab === 'processed' && d.processingStatus !== 'processed') return false;
      if (tab === 'failed' && d.processingStatus !== 'failed') return false;
      if (!q) return true;
      return (
        d.fileName.toLowerCase().includes(q) ||
        d.vendorName.toLowerCase().includes(q) ||
        d.invoiceNumber.toLowerCase().includes(q) ||
        d.expenseCategory.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sort === 'date_desc') return b.invoiceDate.localeCompare(a.invoiceDate);
      if (sort === 'date_asc') return a.invoiceDate.localeCompare(b.invoiceDate);
      if (sort === 'vendor_asc') return a.vendorName.localeCompare(b.vendorName);
      const valA = a.currency === 'USD' ? a.totalAmount * 300 : a.totalAmount;
      const valB = b.currency === 'USD' ? b.totalAmount * 300 : b.totalAmount;
      return sort === 'amount_desc' ? valB - valA : valA - valB;
    });

    return list;
  }, [documents, tab, search, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const handleDownload = (doc: FinancialDocument) => {
    exportAsPdf({
      title: `${doc.documentType === 'invoice' ? 'Invoice' : 'Receipt'} Summary — ${doc.invoiceNumber}`,
      subtitle: `${doc.vendorName} · ${doc.invoiceDate} · ${doc.paymentStatus}`,
      fileNameBase: doc.fileName.replace(/\.[^.]+$/, ''),
      columns: ['Description', 'Quantity', 'Unit Price', 'Tax', 'Total'],
      rows: doc.lineItems.map((li) => [
        li.description,
        li.quantity,
        formatMoney(li.unitPrice, doc.currency),
        formatMoney(li.tax, doc.currency),
        formatMoney(li.total, doc.currency),
      ]),
    });
    pushToast({ title: 'PDF summary downloaded', description: doc.fileName, variant: 'success' });
  };

  const tabItems: { id: DocTab; label: string; count: number }[] = [
    { id: 'all', label: 'All Documents', count: documents.length },
    { id: 'invoice', label: 'Invoices', count: documents.filter((d) => d.documentType === 'invoice').length },
    { id: 'receipt', label: 'Receipts', count: documents.filter((d) => d.documentType === 'receipt').length },
    { id: 'pending', label: 'Pending', count: documents.filter((d) => d.processingStatus === 'pending').length },
    { id: 'processed', label: 'Processed', count: documents.filter((d) => d.processingStatus === 'processed').length },
    { id: 'failed', label: 'Failed', count: documents.filter((d) => d.processingStatus === 'failed').length },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Document vault
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Search, filter, inspect, and manage all uploaded invoices and receipts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('scanner')}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white text-xs font-medium self-start sm:self-auto whitespace-nowrap"
        >
          <ScanLine className="w-3.5 h-3.5" />
          Upload Document
        </button>
      </div>

      {/* Category filter tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {tabItems.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#8B83FF]/15 dark:text-[#8B83FF]'
                : 'text-[#737B8C] dark:text-[#A1A7B5] hover:bg-[#ECEFF6] dark:hover:bg-[#191D29]'
            }`}
          >
            {t.label}{' '}
            <span className="ml-1 font-mono tabular-nums opacity-75">{t.count}</span>
          </button>
        ))}
      </div>

      {/* Search, Sort & View Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#737B8C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by file name, vendor, ref, or category..."
            className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortOption)}
            aria-label="Sort documents"
            className="h-9 px-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] focus:outline-none"
          >
            <option value="date_desc">Date: Newest first</option>
            <option value="date_asc">Date: Oldest first</option>
            <option value="amount_desc">Amount: High to low</option>
            <option value="amount_asc">Amount: Low to high</option>
            <option value="vendor_asc">Vendor: A to Z</option>
          </select>

          <div className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                  : 'text-[#737B8C] dark:text-[#A1A7B5]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                  : 'text-[#737B8C] dark:text-[#A1A7B5]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Results */}
      {paged.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]">
          <EmptyState
            icon={FolderOpen}
            title="No documents found"
            description="Adjust your search query or status filter, or upload a new invoice or receipt."
            actionLabel="Clear Filters"
            onAction={() => {
              setTab('all');
              setSearch('');
            }}
          />
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead>
                <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                  <th className="py-3 px-5">Document Name</th>
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                {paged.map((doc) => (
                  <tr
                    key={doc.id}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838] transition-colors"
                  >
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => navigate('extraction', { documentId: doc.id })}
                        className="text-left group"
                      >
                        <p className="font-medium text-[#172033] dark:text-[#F5F6FA] group-hover:text-[#635BFF] dark:group-hover:text-[#8B83FF] truncate max-w-[210px]">
                          {doc.fileName}
                        </p>
                        <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] font-mono">
                          {doc.invoiceNumber}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#172033] dark:text-[#F5F6FA] truncate max-w-[170px]">
                      {doc.vendorName}
                    </td>
                    <td className="py-3 px-4 text-[#737B8C] dark:text-[#A1A7B5] capitalize whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {doc.documentType === 'invoice' ? (
                          <FileText className="w-3.5 h-3.5" />
                        ) : (
                          <Receipt className="w-3.5 h-3.5" />
                        )}
                        {doc.documentType}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#737B8C] dark:text-[#A1A7B5] tabular-nums whitespace-nowrap">
                      {formatDate(doc.invoiceDate, settings.dateFormat)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA] whitespace-nowrap">
                      {formatMoney(doc.totalAmount, doc.currency)}
                    </td>
                    <td className="py-3 px-4">
                      <ProcessingStatusText status={doc.processingStatus} />
                    </td>
                    <td className="py-3 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => navigate('extraction', { documentId: doc.id })}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#635BFF] hover:bg-[#635BFF]/10 transition-colors"
                          title="View & edit"
                          aria-label={`View ${doc.fileName}`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('extraction', { documentId: doc.id })}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#635BFF] hover:bg-[#635BFF]/10 transition-colors"
                          title="Edit extracted fields"
                          aria-label={`Edit ${doc.fileName}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownload(doc)}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#16A36A] hover:bg-[#16A36A]/10 transition-colors"
                          title="Download PDF summary"
                          aria-label={`Download ${doc.fileName}`}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                          title="Delete document"
                          aria-label={`Delete ${doc.fileName}`}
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
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {paged.map((doc) => (
            <div
              key={doc.id}
              className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-4 flex flex-col justify-between gap-3"
            >
              <button
                type="button"
                onClick={() => navigate('extraction', { documentId: doc.id })}
                className="text-left block w-full"
              >
                <DocumentPreviewPanel doc={doc} compact />
                <p className="mt-3 text-sm font-semibold text-[#172033] dark:text-[#F5F6FA] truncate">
                  {doc.vendorName}
                </p>
                <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] truncate">
                  {doc.invoiceNumber} · {formatDate(doc.invoiceDate, settings.dateFormat)}
                </p>
              </button>

              <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] flex items-center justify-between gap-2">
                <span className="font-mono tabular-nums text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">
                  {formatMoney(doc.totalAmount, doc.currency)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleDownload(doc)}
                    className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#16A36A]"
                    aria-label={`Download ${doc.fileName}`}
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(doc)}
                    className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#E05252]"
                    aria-label={`Delete ${doc.fileName}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between text-xs text-[#737B8C] dark:text-[#A1A7B5] pt-1">
          <span className="tabular-nums">
            Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} of{' '}
            {filtered.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] disabled:opacity-40 hover:bg-white dark:hover:bg-[#191D29]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="px-2 font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] disabled:opacity-40 hover:bg-white dark:hover:bg-[#191D29]"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteDocument(deleteTarget.id);
            pushToast({
              title: 'Document deleted',
              description: `${deleteTarget.fileName} removed from workspace.`,
              variant: 'info',
            });
          }
        }}
        title="Delete document?"
        message={`Are you sure you want to delete "${deleteTarget?.fileName}" (${deleteTarget?.vendorName})? This removes the record from your local demo workspace.`}
        confirmLabel="Delete Document"
      />
    </div>
  );
}
