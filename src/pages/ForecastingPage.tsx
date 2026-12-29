import { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, TrendingUp } from 'lucide-react';
import { useAppState } from '../hooks/useAppState';
import { computeFinancialForecast } from '../services/financialIntelligenceService';
import type { DisplayCurrencyMode } from '../types';
import { formatMoney } from '../utils/format';

export function ForecastingPage({ theme }: { theme: 'light' | 'dark' }) {
  const { documents, activeWorkspace, settings } = useAppState();
  const [currency, setCurrency] = useState<DisplayCurrencyMode>(settings.baseCurrency);
  const [includeFx, setIncludeFx] = useState(true);

  const fx = activeWorkspace.exchangeRateUsdToLkr;

  const forecast = useMemo(
    () => computeFinancialForecast(documents, currency, includeFx ? fx : undefined),
    [documents, currency, includeFx, fx]
  );

  const gridColor = theme === 'dark' ? '#242A3B' : '#ECEFF6';
  const textColor = theme === 'dark' ? '#A1A7B5' : '#737B8C';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Financial Forecasting
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Statistical expense projections derived strictly from historical workspace records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[#737B8C] dark:text-[#A1A7B5] cursor-pointer">
            <input
              type="checkbox"
              checked={includeFx}
              onChange={(e) => setIncludeFx(e.target.checked)}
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

      {!forecast.available ? (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-10 text-center space-y-2 max-w-xl mx-auto">
          <AlertCircle className="w-7 h-7 text-[#E9A23B] mx-auto" />
          <h3 className="text-sm font-semibold">Insufficient historical data for forecasting</h3>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] leading-relaxed">
            {forecast.reason}
          </p>
        </div>
      ) : (
        <>
          {/* KPI strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Next Month Estimate</p>
              <p className="text-xl font-semibold font-mono tabular-nums mt-1.5">
                {formatMoney(forecast.nextMonthForecast ?? 0, currency)}
              </p>
              <p className="text-[11px] text-[#737B8C] mt-1">Projection: {forecast.projectionPeriod}</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Historical Monthly Baseline</p>
              <p className="text-xl font-semibold font-mono tabular-nums mt-1.5">
                {formatMoney(forecast.historicalBaselineAvg ?? 0, currency)}
              </p>
              <p className="text-[11px] text-[#737B8C] mt-1">{forecast.monthsObserved} month(s) observed</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5">
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">Uncertainty Range</p>
              <p className="text-sm font-semibold font-mono tabular-nums mt-2">
                {formatMoney(forecast.uncertaintyLow ?? 0, currency)} – {formatMoney(forecast.uncertaintyHigh ?? 0, currency)}
              </p>
              <p className="text-[11px] text-[#737B8C] mt-1">Confidence: {forecast.confidenceLabel}</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 flex flex-col justify-between">
              <div className="flex items-center gap-1.5 text-xs text-[#635BFF] dark:text-[#8B83FF] font-medium">
                <TrendingUp className="w-4 h-4" />
                Model Type
              </div>
              <p className="text-xs text-[#172033] dark:text-[#F5F6FA] leading-snug mt-1">
                50% weighted 3-month average + 50% damped linear trend.
              </p>
            </div>
          </div>

          {/* Projection chart */}
          <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold">Actual vs Projected Monthly Spend ({currency})</h3>
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                Shaded upper band reflects historical variance; estimates are not guaranteed outcomes.
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={forecast.series} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: textColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: textColor, fontSize: 11 }} axisLine={false} tickLine={false} width={72} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatMoney(val, currency) : '—'
                    }
                    contentStyle={{
                      backgroundColor: theme === 'dark' ? '#191D29' : '#FFFFFF',
                      borderColor: theme === 'dark' ? '#2C3346' : '#E4E7F0',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="high" name="Upper range" stroke="none" fill="#635BFF" fillOpacity={0.12} connectNulls />
                  <Area type="monotone" dataKey="low" name="Lower range" stroke="none" fill={theme === 'dark' ? '#191D29' : '#FFFFFF'} fillOpacity={1} connectNulls />
                  <Line type="monotone" dataKey="actual" name="Actual spend" stroke="#635BFF" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="forecast" name="Forecast" stroke="#16A36A" strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 4 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Category & Vendor Projections */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E7F0] dark:border-[#242A3B]">
                <h3 className="text-sm font-semibold">Category Forecasts</h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F8FC] dark:bg-[#131622] text-[11px] text-[#737B8C]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Category</th>
                    <th className="px-4 py-2.5 font-medium text-right">Monthly Avg</th>
                    <th className="px-4 py-2.5 font-medium text-right">Next Month</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                  {forecast.categoryForecasts.map((c) => (
                    <tr key={c.category}>
                      <td className="px-4 py-2.5 font-medium">{c.category}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#737B8C]">
                        {formatMoney(c.historicalMonthlyAvg, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">
                        {formatMoney(c.forecastNextMonth, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E7F0] dark:border-[#242A3B]">
                <h3 className="text-sm font-semibold">Vendor Projections (2+ Active Months)</h3>
              </div>
              {forecast.vendorForecasts.length === 0 ? (
                <p className="p-6 text-xs text-[#737B8C]">
                  No vendors have two or more active months in this currency selection yet.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7F8FC] dark:bg-[#131622] text-[11px] text-[#737B8C]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Vendor</th>
                      <th className="px-4 py-2.5 font-medium text-right">Months</th>
                      <th className="px-4 py-2.5 font-medium text-right">Projected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                    {forecast.vendorForecasts.map((v) => (
                      <tr key={v.vendorName}>
                        <td className="px-4 py-2.5 font-medium">{v.vendorName}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#737B8C]">
                          {v.monthsObserved}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">
                          {formatMoney(v.forecastNextMonth, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Assumptions & Limitations */}
          <div className="rounded-2xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-5 text-xs space-y-2">
            <p className="font-semibold">Assumptions &amp; Limitations</p>
            <ul className="list-disc pl-5 space-y-1 text-[#737B8C] dark:text-[#A1A7B5]">
              {forecast.assumptions.map((a, idx) => (
                <li key={idx}>{a}</li>
              ))}
            </ul>
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] pt-1">
              {forecast.limitations}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
