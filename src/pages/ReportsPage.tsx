import React, { useMemo, useState } from 'react';
import {
  Building2,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Receipt,
  Calculator,
  BarChart2,
  Sparkles,
} from 'lucide-react';
import { EXPENSE_CATEGORIES } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import {
  ExportTablePayload,
  exportAsCsv,
  exportAsExcel,
  exportAsPdf,
} from '../services/exportService';
import { authorizeExportRemote, GeminiClientError } from '../services/geminiService';
import { generateReportSpecRemote } from '../services/intelligenceApi';
import { DisplayCurrencyMode, ExpenseCategory } from '../types';
import { convertCurrency, formatDate, formatMoney } from '../utils/format';

type ReportType =
  | 'expense_summary'
  | 'invoice_report'
  | 'receipt_report'
  | 'vendor_spending'
  | 'tax_report'
  | 'category_comparison';

const REPORT_TYPES: { id: ReportType; label: string; description: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'expense_summary', label: 'Expense Summary', description: 'Complete ledger of invoices and receipts', icon: BarChart2 },
  { id: 'invoice_report', label: 'Invoice Report', description: 'Issued, due, paid, and overdue invoices', icon: FileText },
  { id: 'receipt_report', label: 'Receipt Report', description: 'Categorised receipts and payment methods', icon: Receipt },
  { id: 'vendor_spending', label: 'Vendor Spending', description: 'Aggregated spend by supplier', icon: Building2 },
  { id: 'tax_report', label: 'Tax Report', description: 'VAT and sales tax summary per record', icon: Calculator },
  { id: 'category_comparison', label: 'Category Comparison', description: 'Spend and share across expense categories', icon: Layers },
];

export function ReportsPage() {
  const { markSessionExpired } = useAuth();
  const { documents, vendors, settings, activeWorkspace, logActivity, recordAuditEvent } = useAppState();
  const { pushToast } = useToast();

  const [reportType, setReportType] = useState<ReportType>('expense_summary');
  const [currency, setCurrency] = useState<DisplayCurrencyMode>(settings.baseCurrency);
  const [fromMonth, setFromMonth] = useState('2026-01');
  const [toMonth, setToMonth] = useState('2026-12');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid' | 'partially_paid' | 'overdue'>('all');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');

  const [nlPrompt, setNlPrompt] = useState('');
  const [generatingSpec, setGeneratingSpec] = useState(false);
  const [generatedNote, setGeneratedNote] = useState<{
    title: string;
    explanation: string;
    limitations: string;
    model: string;
  } | null>(null);

  const fx = activeWorkspace.exchangeRateUsdToLkr;

  const rangedDocs = useMemo(
    () =>
      documents.filter((d) => {
        const ym = d.invoiceDate.slice(0, 7);
        if (ym < fromMonth || ym > toMonth) return false;
        if (statusFilter !== 'all' && d.paymentStatus !== statusFilter) return false;
        if (categoryFilter !== 'all' && d.expenseCategory !== categoryFilter) return false;
        return true;
      }),
    [documents, fromMonth, toMonth, statusFilter, categoryFilter]
  );

  const handleGenerateNlReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const requestText = nlPrompt.trim();
    if (!requestText || generatingSpec) return;
    setGeneratingSpec(true);
    try {
      const res = await generateReportSpecRemote({
        workspaceId: activeWorkspace.id,
        requestText,
        defaultCurrency: currency,
        availableFromMonth: '2026-01',
        availableToMonth: '2026-12',
      });
      setReportType(res.spec.reportType);
      setCurrency(res.spec.currency);
      setFromMonth(res.spec.fromMonth);
      setToMonth(res.spec.toMonth);
      setStatusFilter(res.spec.paymentStatusFilter ?? 'all');
      setCategoryFilter(res.spec.categoryFilter ?? 'all');
      setGeneratedNote({
        title: res.spec.title,
        explanation: res.spec.explanation,
        limitations: res.spec.limitations,
        model: res.model,
      });
      pushToast({ title: 'Report configured', description: res.spec.title, variant: 'success' });
    } catch (err) {
      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return;
      }
      pushToast({
        title: 'Could not configure report',
        description: err instanceof Error ? err.message : 'Try rephrasing your report request.',
        variant: 'error',
      });
    } finally {
      setGeneratingSpec(false);
    }
  };

  const payload = useMemo((): ExportTablePayload => {
    const subtitle = `Period ${fromMonth} to ${toMonth} · ${currency} (1 USD = ${fx} LKR)`;

    if (reportType === 'invoice_report') {
      const invs = rangedDocs.filter((d) => d.documentType === 'invoice');
      return {
        title: 'Invoice Report',
        subtitle,
        fileNameBase: `billwise-invoices-${fromMonth}-to-${toMonth}`,
        columns: ['Invoice #', 'Vendor', 'Issued', 'Due Date', 'Status', 'Original', `Converted (${currency})`],
        rows: invs.map((i) => [
          i.invoiceNumber,
          i.vendorName,
          formatDate(i.invoiceDate, settings.dateFormat),
          formatDate(i.dueDate, settings.dateFormat),
          i.paymentStatus.replace('_', ' '),
          formatMoney(i.totalAmount, i.currency),
          formatMoney(convertCurrency(i.totalAmount, i.currency, currency, fx), currency),
        ]),
      };
    }

    if (reportType === 'receipt_report') {
      const rcps = rangedDocs.filter((d) => d.documentType === 'receipt');
      return {
        title: 'Receipt Report',
        subtitle,
        fileNameBase: `billwise-receipts-${fromMonth}-to-${toMonth}`,
        columns: ['Receipt #', 'Merchant', 'Date', 'Category', 'Method', 'Original', `Converted (${currency})`],
        rows: rcps.map((r) => [
          r.invoiceNumber,
          r.vendorName,
          formatDate(r.invoiceDate, settings.dateFormat),
          r.expenseCategory,
          r.paymentMethod,
          formatMoney(r.totalAmount, r.currency),
          formatMoney(convertCurrency(r.totalAmount, r.currency, currency, fx), currency),
        ]),
      };
    }

    if (reportType === 'vendor_spending') {
      const map = new Map<string, { name: string; country: string; count: number; total: number; tax: number }>();
      rangedDocs.forEach((d) => {
        const v = vendors.find((vn) => vn.id === d.vendorId || vn.name === d.vendorName);
        const cur = map.get(d.vendorName) ?? {
          name: d.vendorName,
          country: v?.country ?? '—',
          count: 0,
          total: 0,
          tax: 0,
        };
        cur.count += 1;
        cur.total += convertCurrency(d.totalAmount, d.currency, currency, fx);
        cur.tax += convertCurrency(d.tax, d.currency, currency, fx);
        map.set(d.vendorName, cur);
      });
      return {
        title: 'Vendor Spending Report',
        subtitle,
        fileNameBase: `billwise-vendors-${fromMonth}-to-${toMonth}`,
        columns: ['Vendor', 'Country', 'Transactions', `Tax (${currency})`, `Total Spend (${currency})`],
        rows: Array.from(map.values())
          .sort((a, b) => b.total - a.total)
          .map((row) => [
            row.name,
            row.country,
            row.count,
            formatMoney(row.tax, currency),
            formatMoney(row.total, currency),
          ]),
      };
    }

    if (reportType === 'tax_report') {
      return {
        title: 'Tax Summary Report',
        subtitle,
        fileNameBase: `billwise-tax-${fromMonth}-to-${toMonth}`,
        columns: ['Date', 'Ref #', 'Vendor', 'Tax ID', 'Subtotal', 'Tax (Original)', `Tax (${currency})`],
        rows: rangedDocs.map((d) => [
          formatDate(d.invoiceDate, settings.dateFormat),
          d.invoiceNumber,
          d.vendorName,
          d.taxId || 'Missing',
          formatMoney(d.subtotal, d.currency),
          formatMoney(d.tax, d.currency),
          formatMoney(convertCurrency(d.tax, d.currency, currency, fx), currency),
        ]),
      };
    }

    if (reportType === 'category_comparison') {
      const catMap = new Map<ExpenseCategory, { count: number; total: number; tax: number }>();
      let grandTotal = 0;
      rangedDocs.forEach((d) => {
        const amt = convertCurrency(d.totalAmount, d.currency, currency, fx);
        const taxAmt = convertCurrency(d.tax, d.currency, currency, fx);
        grandTotal += amt;
        const cur = catMap.get(d.expenseCategory) ?? { count: 0, total: 0, tax: 0 };
        cur.count += 1;
        cur.total += amt;
        cur.tax += taxAmt;
        catMap.set(d.expenseCategory, cur);
      });
      return {
        title: 'Category Comparison Report',
        subtitle,
        fileNameBase: `billwise-categories-${fromMonth}-to-${toMonth}`,
        columns: ['Category', 'Documents', `Tax (${currency})`, `Total Spend (${currency})`, 'Share (%)'],
        rows: Array.from(catMap.entries())
          .sort((a, b) => b[1].total - a[1].total)
          .map(([cat, stats]) => [
            cat,
            stats.count,
            formatMoney(stats.tax, currency),
            formatMoney(stats.total, currency),
            grandTotal > 0 ? `${((stats.total / grandTotal) * 100).toFixed(1)}%` : '0.0%',
          ]),
      };
    }

    return {
      title: 'Expense Summary Report',
      subtitle,
      fileNameBase: `billwise-expenses-${fromMonth}-to-${toMonth}`,
      columns: ['Date', 'Ref #', 'Type', 'Vendor', 'Category', 'Original', `Converted (${currency})`],
      rows: rangedDocs.map((d) => [
        formatDate(d.invoiceDate, settings.dateFormat),
        d.invoiceNumber,
        d.documentType,
        d.vendorName,
        d.expenseCategory,
        formatMoney(d.totalAmount, d.currency),
        formatMoney(convertCurrency(d.totalAmount, d.currency, currency, fx), currency),
      ]),
    };
  }, [reportType, rangedDocs, vendors, currency, fromMonth, toMonth, fx, settings.dateFormat]);

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    try {
      await authorizeExportRemote(format, activeWorkspace.id);
      if (format === 'csv') exportAsCsv(payload);
      else if (format === 'xlsx') exportAsExcel(payload);
      else exportAsPdf(payload);

      logActivity({
        title: `${payload.title} exported`,
        description: `Downloaded ${payload.fileNameBase}.${format}`,
        type: 'export',
      });
      void recordAuditEvent(
        'export_generated',
        `Exported ${payload.title} (${format.toUpperCase()}, ${payload.rows.length} rows).`,
        'report',
        reportType,
        { format, rowCount: payload.rows.length }
      );
      pushToast({
        title: `Exported ${format.toUpperCase()}`,
        description: `${payload.fileNameBase}.${format} (${payload.rows.length} rows)`,
        variant: 'success',
      });
    } catch (err) {
      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return;
      }
      pushToast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Could not generate export file.',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
          Reports &amp; exports
        </h2>
        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
          Generate working client-side CSV, Excel (.xlsx), and PDF financial reports from your workspace records.
        </p>
      </div>

      {/* Natural Language Report Generator */}
      <form
        onSubmit={(e) => void handleGenerateNlReport(e)}
        className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Natural language report builder
          </h3>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={nlPrompt}
            onChange={(e) => setNlPrompt(e.target.value)}
            placeholder='e.g. "Show overdue invoices in USD from Q3 2026" or "Compare spending by category in LKR"'
            className="flex-1 h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={generatingSpec || !nlPrompt.trim()}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] disabled:opacity-60 text-white text-xs font-medium shrink-0"
          >
            {generatingSpec ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Configure Report
          </button>
        </div>
        {generatedNote && (
          <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] px-3.5 py-2.5 text-xs space-y-1">
            <p className="font-semibold text-[#172033] dark:text-[#F5F6FA]">
              {generatedNote.title}{' '}
              <span className="font-normal text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                ({generatedNote.model})
              </span>
            </p>
            <p className="text-[#596275] dark:text-[#C4C9D6]">{generatedNote.explanation}</p>
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] italic">{generatedNote.limitations}</p>
          </div>
        )}
      </form>

      {/* Report type selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {REPORT_TYPES.map((rt) => {
          const Icon = rt.icon;
          const active = reportType === rt.id;
          return (
            <button
              key={rt.id}
              type="button"
              onClick={() => setReportType(rt.id)}
              className={`text-left p-4 rounded-xl border transition-colors ${
                active
                  ? 'bg-[#635BFF]/[0.07] dark:bg-[#8B83FF]/15 border-[#635BFF] dark:border-[#8B83FF]'
                  : 'bg-white dark:bg-[#191D29] border-[#E4E7F0] dark:border-[#242A3B] hover:border-[#CBD2E1] dark:hover:border-[#3A435C]'
              }`}
            >
              <Icon
                className={`w-4 h-4 mb-2.5 ${
                  active ? 'text-[#635BFF] dark:text-[#8B83FF]' : 'text-[#737B8C] dark:text-[#A1A7B5]'
                }`}
              />
              <p className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">{rt.label}</p>
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 leading-snug">
                {rt.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter & Export toolbar */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="rpt-from" className="text-[#737B8C] dark:text-[#A1A7B5]">From</label>
            <input
              id="rpt-from"
              type="month"
              value={fromMonth}
              onChange={(e) => setFromMonth(e.target.value)}
              className="h-9 px-2.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] font-mono text-xs"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="rpt-to" className="text-[#737B8C] dark:text-[#A1A7B5]">To</label>
            <input
              id="rpt-to"
              type="month"
              value={toMonth}
              onChange={(e) => setToMonth(e.target.value)}
              className="h-9 px-2.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] font-mono text-xs"
            />
          </div>
          <select
            aria-label="Payment status filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="h-9 px-2.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-xs"
          >
            <option value="all">All statuses</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
            <option value="partially_paid">Partially paid</option>
            <option value="overdue">Overdue</option>
          </select>
          <select
            aria-label="Category filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as ExpenseCategory | 'all')}
            className="h-9 px-2.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-xs"
          >
            <option value="all">All categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <div className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346]">
            {(['LKR', 'USD'] as DisplayCurrencyMode[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  currency === c
                    ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                    : 'text-[#737B8C] dark:text-[#A1A7B5]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleExport('csv')}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#16A36A]" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => void handleExport('pdf')}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Preview table */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
          <div>
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
              {payload.title}
            </h3>
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
              {payload.subtitle} · {payload.rows.length} rows ready to export
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[720px]">
            <thead>
              <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                {payload.columns.map((col) => (
                  <th key={col} className="py-3 px-4 whitespace-nowrap">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
              {payload.rows.length === 0 ? (
                <tr>
                  <td colSpan={payload.columns.length} className="py-10 text-center text-[#737B8C] dark:text-[#A1A7B5]">
                    No records fall within {fromMonth} – {toMonth}.
                  </td>
                </tr>
              ) : (
                payload.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838]">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="py-2.5 px-4 text-[#172033] dark:text-[#F5F6FA] whitespace-nowrap font-mono tabular-nums first:font-sans"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
