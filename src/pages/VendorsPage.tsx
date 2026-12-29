import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Building2,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { PaymentStatusText } from '../components/StatusText';
import { EXPENSE_CATEGORIES } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { computeVendorIntelligence } from '../services/financialIntelligenceService';
import { GeminiClientError } from '../services/geminiService';
import { summarizeVendorRemote } from '../services/intelligenceApi';
import { ExpenseCategory, Vendor } from '../types';
import { convertCurrency, formatDate, formatMoney, getInitials } from '../utils/format';

export function VendorsPage() {
  const {
    vendors,
    documents,
    activeWorkspace,
    settings,
    selectedVendorId,
    setSelectedVendorId,
    addVendor,
    navigate,
  } = useAppState();
  const { markSessionExpired } = useAuth();
  const { pushToast } = useToast();

  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [aiVendorSummaries, setAiVendorSummaries] = useState<
    Record<string, { summary: string; keyObservations: string[]; limitations: string; model: string }>
  >({});
  const [summarizingVendorId, setSummarizingVendorId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    taxId: '',
    country: 'Sri Lanka',
    defaultCategory: 'Software & Technology' as ExpenseCategory,
  });

  const fx = activeWorkspace.exchangeRateUsdToLkr;
  const baseCurr = settings.baseCurrency;

  const vendorIntelList = useMemo(
    () =>
      computeVendorIntelligence(documents, vendors, {
        displayCurrency: baseCurr,
        fxUsdToLkr: fx,
      }),
    [documents, vendors, baseCurr, fx]
  );

  const vendorIntelMap = useMemo(
    () => new Map(vendorIntelList.map((m) => [m.vendorId, m])),
    [vendorIntelList]
  );

  const vendorStats = useMemo(() => {
    const map = new Map<string, { count: number; total: number; lastDate: string }>();
    vendors.forEach((v) => {
      const related = documents.filter(
        (d) => d.vendorId === v.id || d.vendorName.toLowerCase() === v.name.toLowerCase()
      );
      const total = related.reduce(
        (s, d) => s + convertCurrency(d.totalAmount, d.currency, baseCurr, fx),
        0
      );
      const lastDate = related.length
        ? related.map((r) => r.invoiceDate).sort().reverse()[0]
        : '';
      map.set(v.id, { count: related.length, total, lastDate });
    });
    return map;
  }, [vendors, documents, baseCurr, fx]);

  const selectedVendor = vendors.find((v) => v.id === selectedVendorId) ?? null;

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors.filter(
      (v) =>
        !q ||
        v.name.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        v.defaultCategory.toLowerCase().includes(q) ||
        v.country.toLowerCase().includes(q)
    );
  }, [vendors, search]);

  const handleAddVendor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const colors = ['#635BFF', '#16A36A', '#E9A23B', '#0EA5E9', '#8B5CF6', '#E05252'];
    const vendor: Vendor = {
      id: `vnd-${Date.now()}`,
      workspaceId: activeWorkspace.id,
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      taxId: form.taxId.trim(),
      country: form.country.trim(),
      defaultCategory: form.defaultCategory,
      accentColor: colors[vendors.length % colors.length],
    };
    addVendor(vendor);
    setAddOpen(false);
    setForm({ name: '', email: '', phone: '', address: '', taxId: '', country: 'Sri Lanka', defaultCategory: 'Software & Technology' });
    pushToast({ title: 'Vendor added', description: vendor.name, variant: 'success' });
  };

  // Vendor Detail View
  if (selectedVendor) {
    const relatedDocs = documents
      .filter(
        (d) =>
          d.vendorId === selectedVendor.id ||
          d.vendorName.toLowerCase() === selectedVendor.name.toLowerCase()
      )
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
    const st = vendorStats.get(selectedVendor.id) ?? { count: 0, total: 0, lastDate: '' };
    const intel =
      vendorIntelMap.get(selectedVendor.id) ??
      vendorIntelList.find((m) => m.vendorName.toLowerCase() === selectedVendor.name.toLowerCase());
    const aiSummary = aiVendorSummaries[selectedVendor.id];

    const handleGenerateAiSummary = async () => {
      if (!intel) return;
      setSummarizingVendorId(selectedVendor.id);
      try {
        const res = await summarizeVendorRemote({
          workspaceId: activeWorkspace.id,
          vendorMetrics: intel,
        });
        setAiVendorSummaries((prev) => ({
          ...prev,
          [selectedVendor.id]: {
            summary: res.summary,
            keyObservations: res.keyObservations,
            limitations: res.limitations,
            model: res.model,
          },
        }));
        pushToast({ title: 'Vendor AI summary ready', variant: 'success' });
      } catch (err) {
        if (err instanceof GeminiClientError && err.statusCode === 401) {
          markSessionExpired();
          return;
        }
        pushToast({
          title: 'Could not generate AI summary',
          description: err instanceof Error ? err.message : 'Please try again.',
          variant: 'error',
        });
      } finally {
        setSummarizingVendorId(null);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => setSelectedVendorId(null)}
              className="mt-1 p-2 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#737B8C] hover:text-[#172033] dark:hover:text-[#F5F6FA]"
              aria-label="Back to vendors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center text-base font-semibold text-white shrink-0"
                style={{ backgroundColor: selectedVendor.accentColor }}
              >
                {getInitials(selectedVendor.name)}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA] truncate">
                  {selectedVendor.name}
                </h2>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                  {selectedVendor.defaultCategory} · {selectedVendor.country}
                </p>
              </div>
            </div>
          </div>

          {intel && intel.transactionCount > 0 && (
            <button
              type="button"
              onClick={() => void handleGenerateAiSummary()}
              disabled={summarizingVendorId === selectedVendor.id}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] disabled:opacity-60 text-white text-xs font-medium self-start sm:self-auto"
            >
              {summarizingVendorId === selectedVendor.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Generate AI Summary
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Total spending ({baseCurr})</p>
            <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {formatMoney(st.total, baseCurr)}
            </p>
            {intel && intel.momChangePct !== null && (
              <p className="mt-1 text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                {intel.momChangePct >= 0 ? '+' : ''}{intel.momChangePct.toFixed(1)}% vs prior month
              </p>
            )}
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Transactions &amp; Avg</p>
            <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {st.count}
            </p>
            <p className="mt-1 text-[11px] font-mono text-[#737B8C] dark:text-[#A1A7B5]">
              Avg {formatMoney(intel?.averageTransactionValue ?? 0, baseCurr, { compact: true })}
            </p>
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Outstanding Invoices</p>
            <p className="mt-2 text-xl font-semibold font-mono tabular-nums text-[#E9A23B]">
              {formatMoney(intel?.outstandingAmount ?? 0, baseCurr, { compact: true })}
            </p>
            <p className="mt-1 text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              {intel?.outstandingCount ?? 0} unpaid · {intel?.paidCount ?? 0} paid
            </p>
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Last transaction</p>
            <p className="mt-2 text-xl font-semibold tabular-nums text-[#172033] dark:text-[#F5F6FA]">
              {st.lastDate ? formatDate(st.lastDate, settings.dateFormat) : '—'}
            </p>
          </div>
        </div>

        {/* Vendor Intelligence Summary + Monthly Trend */}
        {intel && intel.transactionCount > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Spending intelligence
              </h3>
              <p className="text-[#596275] dark:text-[#C4C9D6] leading-relaxed">
                {intel.deterministicSummary}
              </p>

              {intel.categoryDistribution.length > 0 && (
                <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-2">
                  <p className="text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                    Category distribution
                  </p>
                  {intel.categoryDistribution.map((cat) => (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[#172033] dark:text-[#F5F6FA] truncate">{cat.category}</span>
                        <span className="font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                          {cat.pct.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#ECEFF6] dark:bg-[#242A3B] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(4, cat.pct)}%`, backgroundColor: selectedVendor.accentColor }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {aiSummary && (
                <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[#635BFF] dark:text-[#8B83FF] font-semibold">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AI Narrative ({aiSummary.model})</span>
                  </div>
                  <p className="text-[#172033] dark:text-[#F5F6FA] leading-relaxed">
                    {aiSummary.summary}
                  </p>
                  {aiSummary.keyObservations.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[#596275] dark:text-[#A1A7B5]">
                      {aiSummary.keyObservations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[10.5px] text-[#737B8C] dark:text-[#A1A7B5] italic">
                    {aiSummary.limitations}
                  </p>
                </div>
              )}
            </div>

            <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Monthly spend trend ({baseCurr})
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 mb-4">
                Native totals: LKR {intel.currencyTotals.LKR.toLocaleString()} · USD {intel.currencyTotals.USD.toLocaleString()}
              </p>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={intel.monthlyTrend} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E7F0" strokeOpacity={0.35} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#737B8C' }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#737B8C' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                      tickFormatter={(v: number) =>
                        v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                      }
                    />
                    <Tooltip
                      formatter={(value) => [formatMoney(Number(value ?? 0), baseCurr), 'Spend']}
                      contentStyle={{
                        borderRadius: '10px',
                        fontSize: '12px',
                        borderColor: '#E4E7F0',
                      }}
                    />
                    <Bar dataKey="total" fill={selectedVendor.accentColor} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA] mb-2">
              Vendor profile
            </h3>
            <div className="flex items-start gap-2.5 text-[#737B8C] dark:text-[#A1A7B5]">
              <Mail className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span className="text-[#172033] dark:text-[#F5F6FA] break-all">{selectedVendor.email || '—'}</span>
            </div>
            <div className="flex items-start gap-2.5 text-[#737B8C] dark:text-[#A1A7B5]">
              <Phone className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span className="text-[#172033] dark:text-[#F5F6FA]">{selectedVendor.phone || '—'}</span>
            </div>
            <div className="flex items-start gap-2.5 text-[#737B8C] dark:text-[#A1A7B5]">
              <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span className="text-[#172033] dark:text-[#F5F6FA] leading-relaxed">{selectedVendor.address || '—'}</span>
            </div>
            <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B]">
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Tax ID</p>
              <p className="font-mono text-[#172033] dark:text-[#F5F6FA] mt-0.5">{selectedVendor.taxId || 'Not recorded'}</p>
            </div>
          </div>

          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Transaction history ({relatedDocs.length})
              </h3>
            </div>
            {relatedDocs.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No transactions yet"
                description="Documents matched to this vendor will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                      <th className="py-3 px-5">Ref</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-5">Payment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                    {relatedDocs.map((d) => (
                      <tr
                        key={d.id}
                        onClick={() => navigate('extraction', { documentId: d.id })}
                        className="hover:bg-[#F7F8FC] dark:hover:bg-[#222838] cursor-pointer"
                      >
                        <td className="py-3 px-5 font-mono text-[#172033] dark:text-[#F5F6FA]">{d.invoiceNumber}</td>
                        <td className="py-3 px-4 capitalize text-[#737B8C] dark:text-[#A1A7B5]">{d.documentType}</td>
                        <td className="py-3 px-4 tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                          {formatDate(d.invoiceDate, settings.dateFormat)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA]">
                          {formatMoney(d.totalAmount, d.currency)}
                        </td>
                        <td className="py-3 px-5"><PaymentStatusText status={d.paymentStatus} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const inputCls =
    'w-full h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Vendor directory
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            {vendors.length} suppliers across Sri Lanka and international billing · Totals shown in {baseCurr}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white text-xs font-medium self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Vendor
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#737B8C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search vendors by name, email, or category..."
          className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
        />
      </div>

      {filteredVendors.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]">
          <EmptyState
            icon={Building2}
            title="No vendors found"
            description="Add a new vendor or clear your search term."
            actionLabel="Add Vendor"
            onAction={() => setAddOpen(true)}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredVendors.map((v) => {
            const st = vendorStats.get(v.id) ?? { count: 0, total: 0, lastDate: '' };
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedVendorId(v.id)}
                className="text-left rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] hover:border-[#635BFF]/50 dark:hover:border-[#8B83FF]/50 p-5 transition-colors flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-xs font-semibold text-white shrink-0"
                    style={{ backgroundColor: v.accentColor }}
                  >
                    {getInitials(v.name)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA] truncate">
                      {v.name}
                    </p>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] truncate">
                      {v.email}
                    </p>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 truncate">
                      {v.phone} · {v.country}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Spent</p>
                    <p className="font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA] truncate">
                      {formatMoney(st.total, baseCurr, { compact: true })}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Records</p>
                    <p className="font-mono tabular-nums font-medium text-[#172033] dark:text-[#F5F6FA]">
                      {st.count}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">Last</p>
                    <p className="tabular-nums text-[#172033] dark:text-[#F5F6FA]">
                      {st.lastDate ? formatDate(st.lastDate, 'MMM DD, YYYY').replace(', 2026', '') : '—'}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add vendor"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="vendor-form"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
            >
              Save Vendor
            </button>
          </>
        }
      >
        <form id="vendor-form" onSubmit={handleAddVendor} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Vendor Name *</label>
            <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email</label>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone</label>
            <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Country</label>
            <input type="text" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Default Category</label>
            <select value={form.defaultCategory} onChange={(e) => setForm({ ...form, defaultCategory: e.target.value as ExpenseCategory })} className={inputCls}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Address</label>
            <input type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputCls} />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Tax ID / VAT</label>
            <input type="text" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} className={`${inputCls} font-mono`} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
