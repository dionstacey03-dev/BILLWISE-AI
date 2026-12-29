import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORY_COLORS } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { DisplayCurrencyMode, ExpenseCategory } from '../types';
import { convertCurrency, formatMoney } from '../utils/format';

interface AnalyticsPageProps {
  theme: 'light' | 'dark';
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function AnalyticsPage({ theme }: AnalyticsPageProps) {
  const { documents, settings, activeWorkspace } = useAppState();
  const [currency, setCurrency] = useState<DisplayCurrencyMode>(settings.baseCurrency);
  const [range, setRange] = useState<'3M' | '6M' | '12M' | 'YTD'>('12M');

  const fx = activeWorkspace.exchangeRateUsdToLkr;

  const filteredDocs = useMemo(() => {
    const minMonth = range === '3M' ? 10 : range === '6M' ? 7 : 1;
    return documents.filter((d) => {
      const m = Number(d.invoiceDate.slice(5, 7));
      return m >= minMonth;
    });
  }, [documents, range]);

  const monthlyData = useMemo(() => {
    const minMonthIdx = range === '3M' ? 9 : range === '6M' ? 6 : 0;
    const rows = MONTH_LABELS.map((month, idx) => ({
      month,
      idx,
      invoices: 0,
      receipts: 0,
      tax: 0,
      total: 0,
    }));

    filteredDocs.forEach((d) => {
      const m = Number(d.invoiceDate.slice(5, 7)) - 1;
      if (m < 0 || m > 11) return;
      const amt = convertCurrency(d.totalAmount, d.currency, currency, fx);
      const tx = convertCurrency(d.tax, d.currency, currency, fx);
      if (d.documentType === 'invoice') rows[m].invoices += amt;
      else rows[m].receipts += amt;
      rows[m].tax += tx;
      rows[m].total += amt;
    });

    return rows.slice(minMonthIdx).map((r) => ({
      ...r,
      invoices: Math.round(r.invoices),
      receipts: Math.round(r.receipts),
      tax: Math.round(r.tax),
      total: Math.round(r.total),
    }));
  }, [filteredDocs, range, currency, fx]);

  const categoryData = useMemo(() => {
    const map: Partial<Record<ExpenseCategory, number>> = {};
    filteredDocs.forEach((d) => {
      map[d.expenseCategory] =
        (map[d.expenseCategory] ?? 0) + convertCurrency(d.totalAmount, d.currency, currency, fx);
    });
    return Object.entries(map)
      .map(([name, value]) => ({
        name,
        value: Math.round(value ?? 0),
        color: CATEGORY_COLORS[name as ExpenseCategory],
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredDocs, currency, fx]);

  const vendorData = useMemo(() => {
    const map = new Map<string, number>();
    filteredDocs.forEach((d) => {
      map.set(
        d.vendorName,
        (map.get(d.vendorName) ?? 0) + convertCurrency(d.totalAmount, d.currency, currency, fx)
      );
    });
    return Array.from(map.entries())
      .map(([name, total]) => ({
        name: name.length > 18 ? `${name.slice(0, 17)}…` : name,
        fullName: name,
        total: Math.round(total),
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 7);
  }, [filteredDocs, currency, fx]);

  const paymentStatusData = useMemo(() => {
    const invoices = filteredDocs.filter((d) => d.documentType === 'invoice');
    const groups = [
      { name: 'Paid', color: '#16A36A', count: 0, amount: 0 },
      { name: 'Unpaid', color: '#635BFF', count: 0, amount: 0 },
      { name: 'Partially Paid', color: '#E9A23B', count: 0, amount: 0 },
      { name: 'Overdue', color: '#E05252', count: 0, amount: 0 },
    ];
    invoices.forEach((inv) => {
      const idx =
        inv.paymentStatus === 'paid'
          ? 0
          : inv.paymentStatus === 'unpaid'
            ? 1
            : inv.paymentStatus === 'partially_paid'
              ? 2
              : 3;
      groups[idx].count += 1;
      groups[idx].amount += convertCurrency(inv.totalAmount, inv.currency, currency, fx);
    });
    return groups.map((g) => ({ ...g, amount: Math.round(g.amount) }));
  }, [filteredDocs, currency, fx]);

  const summary = useMemo(() => {
    const totalSpend = filteredDocs.reduce(
      (s, d) => s + convertCurrency(d.totalAmount, d.currency, currency, fx),
      0
    );
    const totalTax = filteredDocs.reduce(
      (s, d) => s + convertCurrency(d.tax, d.currency, currency, fx),
      0
    );
    const processed = filteredDocs.filter((d) => d.processingStatus === 'processed').length;
    const avgConfidence =
      filteredDocs.length > 0
        ? Math.round(filteredDocs.reduce((s, d) => s + d.confidenceOverall, 0) / filteredDocs.length)
        : 0;
    return { totalSpend, totalTax, processed, avgConfidence };
  }, [filteredDocs, currency, fx]);

  const axisColor = theme === 'dark' ? '#A1A7B5' : '#737B8C';
  const gridColor = theme === 'dark' ? '#242A3B' : '#ECEFF6';
  const tooltipBg = theme === 'dark' ? '#191D29' : '#FFFFFF';
  const tooltipBorder = theme === 'dark' ? '#2C3346' : '#E4E7F0';

  const fmtTick = (v: number) =>
    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA] tracking-tight">
            Financial analytics
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Spending patterns, tax summaries, and vendor breakdown · {filteredDocs.length} records in {range}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]">
            {(['3M', '6M', '12M', 'YTD'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setRange(opt)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  range === opt
                    ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                    : 'text-[#737B8C] dark:text-[#A1A7B5]'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]">
            {(['LKR', 'USD'] as DisplayCurrencyMode[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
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
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Period spend ({range})</p>
          <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
            {formatMoney(summary.totalSpend, currency, { compact: true })}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Total tax captured</p>
          <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
            {formatMoney(summary.totalTax, currency, { compact: true })}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Processed documents</p>
          <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
            {summary.processed} / {filteredDocs.length}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Avg sample confidence</p>
          <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#16A36A]">
            {summary.avgConfidence}%
          </p>
        </div>
      </div>

      {/* Invoices vs Receipts Stacked Bar + Monthly Tax Line */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Invoices vs receipts spending
          </h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-5">
            Monthly comparison in {currency}
          </p>
          <div className="h-[270px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} width={52} tickFormatter={fmtTick} />
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: '10px', fontSize: '12px', color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  labelStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033', fontWeight: 600 }}
                  itemStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  formatter={(v) => formatMoney(Number(v ?? 0), currency)}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="invoices" name="Invoices" fill="#635BFF" radius={[4, 4, 0, 0]} />
                <Bar dataKey="receipts" name="Receipts" fill="#16A36A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Tax summary trend
          </h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-5">
            Recorded VAT and sales tax over time ({currency})
          </p>
          <div className="h-[270px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} width={52} tickFormatter={fmtTick} />
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: '10px', fontSize: '12px', color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  labelStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033', fontWeight: 600 }}
                  itemStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  formatter={(v) => [formatMoney(Number(v ?? 0), currency), 'Tax']}
                />
                <Line type="monotone" dataKey="tax" stroke="#E9A23B" strokeWidth={2.4} dot={{ r: 3.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Vendor Spending + Payment Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Vendor spending ranking
          </h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-5">
            Top suppliers by total spend ({currency})
          </p>
          <div className="h-[290px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={vendorData} layout="vertical" margin={{ left: 16, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} tickFormatter={fmtTick} />
                <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: '10px', fontSize: '12px', color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  labelStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033', fontWeight: 600 }}
                  itemStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  formatter={(v) => [formatMoney(Number(v ?? 0), currency), 'Spend']}
                />
                <Bar dataKey="total" fill="#8B83FF" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Invoice payment status
          </h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-4">
            Breakdown across recorded invoices
          </p>
          <div className="h-[180px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={paymentStatusData.filter((d) => d.count > 0)}
                  dataKey="count"
                  nameKey="name"
                  innerRadius={48}
                  outerRadius={72}
                  paddingAngle={3}
                  stroke="none"
                >
                  {paymentStatusData
                    .filter((d) => d.count > 0)
                    .map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                </Pie>
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: '10px', fontSize: '12px', color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                  labelStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033', fontWeight: 600 }}
                  itemStyle={{ color: theme === 'dark' ? '#F5F6FA' : '#172033' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 space-y-2.5">
            {paymentStatusData.map((item) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
                  <span className="text-[#172033] dark:text-[#F5F6FA]">{item.name}</span>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <span className="text-[#172033] dark:text-[#F5F6FA] font-medium">{item.count}</span>
                  <span className="text-[#737B8C] dark:text-[#A1A7B5] ml-2">
                    ({formatMoney(item.amount, currency, { compact: true })})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category Table Breakdown */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Expense category ledger ({currency})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                <th className="py-3 px-6">Category</th>
                <th className="py-3 px-4 text-right">Documents</th>
                <th className="py-3 px-4 text-right">Share</th>
                <th className="py-3 px-6 text-right">Total Spend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
              {categoryData.map((cat) => {
                const count = filteredDocs.filter((d) => d.expenseCategory === cat.name).length;
                const share = summary.totalSpend > 0 ? ((cat.value / summary.totalSpend) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={cat.name} className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838]">
                    <td className="py-3 px-6 font-medium text-[#172033] dark:text-[#F5F6FA]">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: cat.color }} />
                        {cat.name}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                      {count}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                      {share}%
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA]">
                      {formatMoney(cat.value, currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
