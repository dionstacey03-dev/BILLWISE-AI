import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  Clock,
  FileText,
  Info,
  LineChart,
  Receipt,
  ScanLine,
  Sparkles,
  TrendingUp,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import { CATEGORY_COLORS } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { detectDuplicatePairs } from '../services/duplicateDetectionService';
import {
  computeFinancialOverview,
  detectSpendingAnomalies,
} from '../services/financialIntelligenceService';
import { DisplayCurrencyMode, ExpenseCategory } from '../types';
import {
  convertCurrency,
  formatDate,
  formatMoney,
  formatRelativeTime,
  getInitials,
} from '../utils/format';
import { ProcessingStatusText } from '../components/StatusText';

interface OverviewPageProps {
  theme: 'light' | 'dark';
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function OverviewPage({ theme }: OverviewPageProps) {
  const {
    documents,
    vendors,
    activities,
    settings,
    activeWorkspace,
    navigate,
  } = useAppState();

  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrencyMode>(settings.baseCurrency);
  const [rangeMonths, setRangeMonths] = useState<6 | 12>(12);

  const fx = activeWorkspace.exchangeRateUsdToLkr;

  const stats = useMemo(() => {
    const totalDocs = documents.length;
    const totalExpenses = documents.reduce(
      (sum, d) => sum + convertCurrency(d.totalAmount, d.currency, displayCurrency, fx),
      0
    );
    const pendingInvoices = documents.filter(
      (d) =>
        d.documentType === 'invoice' &&
        (d.paymentStatus === 'unpaid' || d.paymentStatus === 'overdue' || d.paymentStatus === 'partially_paid')
    );
    const pendingAmount = pendingInvoices.reduce(
      (sum, d) => sum + convertCurrency(d.totalAmount, d.currency, displayCurrency, fx),
      0
    );
    const processedThisMonth = documents.filter((d) => d.invoiceDate.startsWith('2026-12') && d.processingStatus === 'processed').length;
    const processedCount = documents.filter((d) => d.processingStatus === 'processed').length;
    const pendingProcCount = documents.filter((d) => d.processingStatus === 'pending').length;
    const failedCount = documents.filter((d) => d.processingStatus === 'failed').length;
    const verifiedCount = documents.filter((d) => d.verified).length;

    return {
      totalDocs,
      totalExpenses,
      pendingInvoicesCount: pendingInvoices.length,
      pendingAmount,
      processedThisMonth,
      processedCount,
      pendingProcCount,
      failedCount,
      verifiedCount,
    };
  }, [documents, displayCurrency, fx]);

  const overviewIntel = useMemo(
    () =>
      computeFinancialOverview(documents, {
        displayCurrency,
        fxUsdToLkr: fx,
        fxSource: 'Workspace configured rate',
      }),
    [documents, displayCurrency, fx]
  );

  const anomalyCount = useMemo(
    () => detectSpendingAnomalies(documents).length,
    [documents]
  );

  const duplicatePairCount = useMemo(
    () => detectDuplicatePairs(documents).length,
    [documents]
  );

  const monthlySeries = useMemo(() => {
    const buckets = MONTH_LABELS.map((label, idx) => ({
      month: label,
      monthIndex: idx,
      invoices: 0,
      receipts: 0,
      total: 0,
    }));

    documents.forEach((doc) => {
      const m = Number(doc.invoiceDate.slice(5, 7)) - 1;
      if (m < 0 || m > 11) return;
      const amt = convertCurrency(doc.totalAmount, doc.currency, displayCurrency, fx);
      if (doc.documentType === 'invoice') buckets[m].invoices += amt;
      else buckets[m].receipts += amt;
      buckets[m].total += amt;
    });

    const sliced = rangeMonths === 6 ? buckets.slice(6) : buckets;
    return sliced.map((b) => ({
      ...b,
      total: Math.round(b.total),
      invoices: Math.round(b.invoices),
      receipts: Math.round(b.receipts),
    }));
  }, [documents, displayCurrency, fx, rangeMonths]);

  const categorySeries = useMemo(() => {
    const totals: Partial<Record<ExpenseCategory, number>> = {};
    documents.forEach((doc) => {
      const amt = convertCurrency(doc.totalAmount, doc.currency, displayCurrency, fx);
      totals[doc.expenseCategory] = (totals[doc.expenseCategory] ?? 0) + amt;
    });
    return Object.entries(totals)
      .map(([name, value]) => ({
        name: name as ExpenseCategory,
        value: Math.round(value ?? 0),
        color: CATEGORY_COLORS[name as ExpenseCategory],
      }))
      .sort((a, b) => b.value - a.value);
  }, [documents, displayCurrency, fx]);

  const topVendors = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number; color: string; id?: string }>();
    documents.forEach((d) => {
      const current = map.get(d.vendorName) ?? {
        name: d.vendorName,
        count: 0,
        total: 0,
        color: vendors.find((v) => v.name === d.vendorName)?.accentColor ?? '#635BFF',
        id: vendors.find((v) => v.name === d.vendorName)?.id,
      };
      current.count += 1;
      current.total += convertCurrency(d.totalAmount, d.currency, displayCurrency, fx);
      map.set(d.vendorName, current);
    });
    return Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
  }, [documents, vendors, displayCurrency, fx]);

  const recentDocs = useMemo(
    () =>
      [...documents]
        .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate))
        .slice(0, 6),
    [documents]
  );

  const axisColor = theme === 'dark' ? '#A1A7B5' : '#737B8C';
  const gridColor = theme === 'dark' ? '#242A3B' : '#ECEFF6';
  const tooltipBg = theme === 'dark' ? '#191D29' : '#FFFFFF';
  const tooltipBorder = theme === 'dark' ? '#2C3346' : '#E4E7F0';

  const maxVendorTotal = topVendors[0]?.total || 1;
  const successRate = stats.totalDocs > 0 ? Math.round((stats.processedCount / stats.totalDocs) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Intro Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA] tracking-tight">
            Financial overview
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Demonstration workspace · {activeWorkspace.name} · Converted totals use 1 USD = {fx} LKR
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]"
            role="group"
            aria-label="Display currency"
          >
            {(['LKR', 'USD'] as DisplayCurrencyMode[]).map((curr) => (
              <button
                key={curr}
                type="button"
                onClick={() => setDisplayCurrency(curr)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  displayCurrency === curr
                    ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                    : 'text-[#737B8C] dark:text-[#A1A7B5] hover:text-[#172033] dark:hover:text-[#F5F6FA]'
                }`}
              >
                {curr}
              </button>
            ))}
          </div>
          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]"
            role="group"
            aria-label="Chart period"
          >
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRangeMonths(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  rangeMonths === m
                    ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                    : 'text-[#737B8C] dark:text-[#A1A7B5] hover:text-[#172033] dark:hover:text-[#F5F6FA]'
                }`}
              >
                {m}M
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Key financial metrics">
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#737B8C] dark:text-[#A1A7B5]">
              Total Documents
            </span>
            <FileText className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-[#172033] dark:text-[#F5F6FA] font-mono tabular-nums tracking-tight">
            {stats.totalDocs}
          </p>
          <p className="mt-1.5 text-xs text-[#737B8C] dark:text-[#A1A7B5]">
            {documents.filter((d) => d.documentType === 'invoice').length} invoices ·{' '}
            {documents.filter((d) => d.documentType === 'receipt').length} receipts
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#737B8C] dark:text-[#A1A7B5]">
              Total Expenses
            </span>
            <TrendingUp className="w-4 h-4 text-[#16A36A]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-[#172033] dark:text-[#F5F6FA] font-mono tabular-nums tracking-tight">
            {formatMoney(stats.totalExpenses, displayCurrency, { compact: true })}
          </p>
          <p className="mt-1.5 text-xs text-[#737B8C] dark:text-[#A1A7B5] tabular-nums">
            {formatMoney(stats.totalExpenses, displayCurrency)} combined
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#737B8C] dark:text-[#A1A7B5]">
              Pending Invoices
            </span>
            <Clock className="w-4 h-4 text-[#E9A23B]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-[#172033] dark:text-[#F5F6FA] font-mono tabular-nums tracking-tight">
            {stats.pendingInvoicesCount}
          </p>
          <p className="mt-1.5 text-xs text-[#E9A23B] font-mono tabular-nums">
            {formatMoney(stats.pendingAmount, displayCurrency, { compact: true })} outstanding
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#737B8C] dark:text-[#A1A7B5]">
              Processed This Month
            </span>
            <ScanLine className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
          </div>
          <p className="mt-3 text-2xl font-semibold text-[#172033] dark:text-[#F5F6FA] font-mono tabular-nums tracking-tight">
            {stats.processedThisMonth}
          </p>
          <p className="mt-1.5 text-xs text-[#16A36A] tabular-nums">
            {successRate}% workspace completion rate
          </p>
        </div>
      </section>

      {/* AI Financial Intelligence Summary */}
      <section
        className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6 space-y-4"
        aria-label="Financial intelligence summary"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Financial intelligence summary
              </h3>
            </div>
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
              Live figures calculated strictly from authorised workspace records · Native currencies shown separately
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('assistant')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white text-xs font-medium transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => navigate('insights')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] text-xs font-medium text-[#172033] dark:text-[#F5F6FA]"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-[#E9A23B]" />
              Insights ({anomalyCount + duplicatePairCount})
            </button>
            <button
              type="button"
              onClick={() => navigate('forecasting')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] text-xs font-medium text-[#172033] dark:text-[#F5F6FA]"
            >
              <LineChart className="w-3.5 h-3.5 text-[#635BFF] dark:text-[#8B83FF]" />
              Forecasting
            </button>
            <button
              type="button"
              onClick={() => navigate('tax')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] text-xs font-medium text-[#172033] dark:text-[#F5F6FA]"
            >
              <Calculator className="w-3.5 h-3.5 text-[#16A36A]" />
              Tax Summary
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-3.5">
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Invoice Breakdown ({displayCurrency})</p>
            <p className="mt-1 font-mono font-semibold tabular-nums text-[#16A36A]">
              Paid: {formatMoney(overviewIntel.convertedTotals?.paidInvoiceValue ?? 0, displayCurrency, { compact: true })}
            </p>
            <p className="mt-0.5 font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
              Outstanding: {formatMoney(overviewIntel.convertedTotals?.outstandingInvoiceValue ?? 0, displayCurrency, { compact: true })}
            </p>
            <p className="mt-0.5 font-mono tabular-nums text-[#E05252]">
              Overdue: {formatMoney(overviewIntel.convertedTotals?.overdueInvoiceValue ?? 0, displayCurrency, { compact: true })}
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-3.5">
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Native Currency Totals</p>
            <p className="mt-1 font-mono font-semibold tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {formatMoney(overviewIntel.byCurrency.LKR.totalExpenses, 'LKR', { compact: true })}
              <span className="text-[11px] font-normal text-[#737B8C] dark:text-[#A1A7B5]"> ({overviewIntel.byCurrency.LKR.documentCount} docs)</span>
            </p>
            <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {formatMoney(overviewIntel.byCurrency.USD.totalExpenses, 'USD', { compact: true })}
              <span className="text-[11px] font-normal text-[#737B8C] dark:text-[#A1A7B5]"> ({overviewIntel.byCurrency.USD.documentCount} docs)</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              Never mixed without FX label
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-3.5">
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Recorded Tax &amp; MoM Trend</p>
            <p className="mt-1 font-mono font-semibold tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {formatMoney(overviewIntel.convertedTotals?.recordedTax ?? 0, displayCurrency, { compact: true })} tax
            </p>
            <p className="mt-0.5 tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
              {overviewIntel.momChangePct !== null
                ? `${overviewIntel.momChangePct >= 0 ? '+' : ''}${overviewIntel.momChangePct.toFixed(1)}% vs prior month`
                : 'Prior month unavailable'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              {anomalyCount} unusual · {duplicatePairCount} duplicate pair{duplicatePairCount === 1 ? '' : 's'}
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Income vs Expense</span>
            </div>
            <p className="mt-1.5 font-medium text-[#172033] dark:text-[#F5F6FA]">
              No income records tracked yet
            </p>
            <p className="mt-0.5 text-[11px] text-[#737B8C] dark:text-[#A1A7B5] leading-snug">
              {overviewIntel.incomeUnavailableReason}
            </p>
          </div>
        </div>
      </section>

      {/* Main Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly Expense Trend */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Monthly expense trend
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                Invoices and receipts combined in {displayCurrency} ({rangeMonths}-month view)
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline whitespace-nowrap shrink-0"
            >
              View analytics
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlySeries} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="bwExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#635BFF" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#635BFF" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 11, fill: axisColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: axisColor }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v: number) =>
                    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                  }
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: theme === 'dark' ? '#F5F6FA' : '#172033',
                    boxShadow: '0 8px 24px rgba(16,18,26,0.12)',
                  }}
                  labelStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033', fontWeight: 600 }}
                  itemStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  formatter={(value) => [formatMoney(Number(value ?? 0), displayCurrency), 'Total']}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke="#635BFF"
                  strokeWidth={2.2}
                  fill="url(#bwExpenseGrad)"
                  activeDot={{ r: 5, fill: '#635BFF' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category Distribution Donut */}
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6 flex flex-col">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Expense by category
          </h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-3">
            Distribution in {displayCurrency}
          </p>

          <div className="h-[190px] w-full shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categorySeries}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={2}
                  stroke="none"
                >
                  {categorySeries.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: theme === 'dark' ? '#F5F6FA' : '#172033',
                  }}
                  labelStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033', fontWeight: 600 }}
                  itemStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  formatter={(value) => formatMoney(Number(value ?? 0), displayCurrency)}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 space-y-2 flex-1 overflow-y-auto">
            {categorySeries.slice(0, 5).map((cat) => {
              const pct = stats.totalExpenses > 0 ? Math.round((cat.value / stats.totalExpenses) * 100) : 0;
              return (
                <div key={cat.name} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-[#172033] dark:text-[#F5F6FA] truncate">{cat.name}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5] shrink-0">
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Recent Documents + Processing Stats */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Recent documents
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                Original document currencies shown clearly
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('documents')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline whitespace-nowrap"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                  <th className="py-3 px-5 sm:px-6">Vendor &amp; Ref</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-5 sm:px-6 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B] text-xs">
                {recentDocs.map((doc) => (
                  <tr
                    key={doc.id}
                    onClick={() => navigate('extraction', { documentId: doc.id })}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-5 sm:px-6">
                      <p className="font-medium text-[#172033] dark:text-[#F5F6FA] truncate max-w-[200px]">
                        {doc.vendorName}
                      </p>
                      <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] font-mono">
                        {doc.invoiceNumber}
                      </p>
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
                    <td className="py-3 px-5 sm:px-6 text-right">
                      <ProcessingStatusText status={doc.processingStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Document Processing Statistics */}
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
              Processing statistics
            </h3>
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
              Demo extraction status across all documents
            </p>

            <div className="mt-6 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[#172033] dark:text-[#F5F6FA] font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A]" />
                    Processed
                  </span>
                  <span className="font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                    {stats.processedCount} ({Math.round((stats.processedCount / (stats.totalDocs || 1)) * 100)}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#ECEFF6] dark:bg-[#242A3B] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#16A36A]"
                    style={{ width: `${(stats.processedCount / (stats.totalDocs || 1)) * 100}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[#172033] dark:text-[#F5F6FA] font-medium">
                    <Clock className="w-3.5 h-3.5 text-[#E9A23B]" />
                    Pending review
                  </span>
                  <span className="font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                    {stats.pendingProcCount} ({Math.round((stats.pendingProcCount / (stats.totalDocs || 1)) * 100)}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#ECEFF6] dark:bg-[#242A3B] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E9A23B]"
                    style={{ width: `${(stats.pendingProcCount / (stats.totalDocs || 1)) * 100}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[#172033] dark:text-[#F5F6FA] font-medium">
                    <AlertCircle className="w-3.5 h-3.5 text-[#E05252]" />
                    Failed / manual fix
                  </span>
                  <span className="font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                    {stats.failedCount} ({Math.round((stats.failedCount / (stats.totalDocs || 1)) * 100)}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#ECEFF6] dark:bg-[#242A3B] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E05252]"
                    style={{ width: `${(stats.failedCount / (stats.totalDocs || 1)) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B] flex items-center justify-between">
            <div>
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Verified records</p>
              <p className="text-base font-semibold font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
                {stats.verifiedCount} / {stats.totalDocs}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('scanner')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#635BFF]/10 dark:bg-[#8B83FF]/15 text-[#635BFF] dark:text-[#8B83FF] hover:bg-[#635BFF]/20 transition-colors"
            >
              Open Scanner
            </button>
          </div>
        </div>
      </section>

      {/* Top Vendors + Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Top vendors
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                Highest spend in {displayCurrency}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('vendors')}
              className="text-xs font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline"
            >
              Directory
            </button>
          </div>
          <div className="space-y-4">
            {topVendors.map((v) => (
              <button
                key={v.name}
                type="button"
                onClick={() => v.id && navigate('vendors', { vendorId: v.id })}
                className="w-full text-left group"
              >
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-semibold text-white shrink-0"
                      style={{ backgroundColor: v.color }}
                    >
                      {getInitials(v.name)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA] group-hover:text-[#635BFF] dark:group-hover:text-[#8B83FF] truncate transition-colors">
                        {v.name}
                      </p>
                      <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                        {v.count} {v.count === 1 ? 'transaction' : 'transactions'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA] shrink-0">
                    {formatMoney(v.total, displayCurrency, { compact: true })}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#ECEFF6] dark:bg-[#242A3B] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(8, (v.total / maxVendorTotal) * 100)}%`,
                      backgroundColor: v.color,
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Recent activity
          </h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-5">
            Latest document events and status updates
          </p>
          <ol className="space-y-4">
            {activities.slice(0, 6).map((act, idx) => (
              <li key={act.id} className="flex items-start gap-3">
                <div className="mt-1 shrink-0">
                  <span
                    className={`block w-2 h-2 rounded-full ${
                      act.type === 'verified' || act.type === 'payment'
                        ? 'bg-[#16A36A]'
                        : act.type === 'error'
                          ? 'bg-[#E05252]'
                          : 'bg-[#635BFF] dark:bg-[#8B83FF]'
                    }`}
                  />
                  {idx < 5 && (
                    <span className="block w-px h-6 bg-[#E4E7F0] dark:bg-[#242A3B] mx-auto mt-1" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA] truncate">
                      {act.title}
                    </p>
                    <span className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] whitespace-nowrap shrink-0">
                      {formatRelativeTime(act.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 leading-snug">
                    {act.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
