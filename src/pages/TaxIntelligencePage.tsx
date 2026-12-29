import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Calculator, ExternalLink } from 'lucide-react';
import { useAppState } from '../hooks/useAppState';
import { computeTaxIntelligence } from '../services/financialIntelligenceService';
import type { DisplayCurrencyMode } from '../types';
import { formatDate, formatMoney } from '../utils/format';

export function TaxIntelligencePage({ theme }: { theme: 'light' | 'dark' }) {
  const { documents, activeWorkspace, settings, navigate } = useAppState();
  const [currency, setCurrency] = useState<DisplayCurrencyMode>(settings.baseCurrency);
  const [convertMixed, setConvertMixed] = useState(false);

  const fx = activeWorkspace.exchangeRateUsdToLkr;

  const summary = useMemo(
    () => computeTaxIntelligence(documents, currency, convertMixed ? fx : undefined),
    [documents, currency, convertMixed, fx]
  );

  const gridColor = theme === 'dark' ? '#242A3B' : '#ECEFF6';
  const textColor = theme === 'dark' ? '#A1A7B5' : '#737B8C';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Tax Intelligence
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Breakdown of recorded tax figures extracted from documents or confirmed by users. Currencies stay strictly separate unless conversion is enabled.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[#737B8C] dark:text-[#A1A7B5] cursor-pointer">
            <input
              type="checkbox"
              checked={convertMixed}
              onChange={(e) => setConvertMixed(e.target.checked)}
              className="accent-[#635BFF]"
            />
            Convert mixed currencies (1 USD = {fx} LKR)
          </label>
          <div className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346]">
            {(['LKR', 'USD'] as DisplayCurrencyMode[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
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

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Total Recorded Tax ({currency})</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-1.5">
            {formatMoney(summary.totalRecordedTax, currency)}
          </p>
          <p className="text-[11px] text-[#737B8C] mt-1">
            {summary.taxDocumentCount} document(s) with tax recorded
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">User-Confirmed Tax</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-[#16A36A] mt-1.5">
            {formatMoney(summary.confirmedTax, currency)}
          </p>
          <p className="text-[11px] text-[#737B8C] mt-1">From verified records</p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Extracted (Unconfirmed)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-[#E9A23B] mt-1.5">
            {formatMoney(summary.extractedTax, currency)}
          </p>
          <p className="text-[11px] text-[#737B8C] mt-1">Review before filing</p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Missing Tax Info Warnings</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-[#E05252] mt-1.5">
            {summary.missingTaxIdDocs.length}
          </p>
          <p className="text-[11px] text-[#737B8C] mt-1">
            Missing Tax ID · {summary.missingTaxAmountDocs.length} with zero/missing tax
          </p>
        </div>
      </div>

      {/* Disclaimer */}
      <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-4 flex items-start gap-2.5 text-xs text-[#737B8C] dark:text-[#A1A7B5]">
        <Calculator className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] shrink-0 mt-0.5" />
        <p>{summary.disclaimer}</p>
      </div>

      {/* Monthly Tax Chart */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-4">
        <h3 className="text-sm font-semibold">Monthly Recorded Tax ({currency})</h3>
        {summary.byMonth.length === 0 ? (
          <p className="text-xs text-[#737B8C] py-8 text-center">No tax records found for {currency}.</p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.byMonth}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: textColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: textColor, fontSize: 11 }} axisLine={false} tickLine={false} width={68} />
                <Tooltip
                  formatter={(v: unknown) => (typeof v === 'number' ? formatMoney(v, currency) : '—')}
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#191D29' : '#FFFFFF',
                    borderColor: theme === 'dark' ? '#2C3346' : '#E4E7F0',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="confirmedTax" name="Confirmed tax" stackId="a" fill="#16A36A" radius={[0, 0, 0, 0]} />
                <Bar dataKey="extractedTax" name="Extracted tax" stackId="a" fill="#E9A23B" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Vendor & Category breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E7F0] dark:border-[#242A3B]">
            <h3 className="text-sm font-semibold">Tax by Vendor</h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F7F8FC] dark:bg-[#131622] text-[11px] text-[#737B8C]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Vendor</th>
                <th className="px-4 py-2.5 font-medium text-right">Docs</th>
                <th className="px-4 py-2.5 font-medium text-right">Recorded Tax</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
              {summary.byVendor.map((v) => (
                <tr key={v.vendorName}>
                  <td className="px-4 py-2.5 font-medium">{v.vendorName}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#737B8C]">{v.docCount}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatMoney(v.tax, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E7F0] dark:border-[#242A3B]">
            <h3 className="text-sm font-semibold">Tax by Category</h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F7F8FC] dark:bg-[#131622] text-[11px] text-[#737B8C]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Category</th>
                <th className="px-4 py-2.5 font-medium text-right">Docs</th>
                <th className="px-4 py-2.5 font-medium text-right">Recorded Tax</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
              {summary.byCategory.map((c) => (
                <tr key={c.category}>
                  <td className="px-4 py-2.5 font-medium">{c.category}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#737B8C]">{c.docCount}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatMoney(c.tax, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Missing Tax ID Warning Table */}
      {summary.missingTaxIdDocs.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E7F0] dark:border-[#242A3B] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#E9A23B]" />
            <h3 className="text-sm font-semibold">Documents Missing Vendor Tax ID</h3>
          </div>
          <div className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
            {summary.missingTaxIdDocs.slice(0, 10).map((d) => (
              <div key={d.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-medium">{d.vendorName}</p>
                  <p className="text-[11px] text-[#737B8C] font-mono">
                    {d.invoiceNumber} · {formatDate(d.invoiceDate, settings.dateFormat)} · {formatMoney(d.totalAmount, d.currency)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('extraction', { documentId: d.id })}
                  className="inline-flex items-center gap-1 text-[#635BFF] dark:text-[#8B83FF] hover:underline shrink-0"
                >
                  Review <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
