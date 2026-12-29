import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Sparkles,
  Tags,
} from 'lucide-react';
import { EXPENSE_CATEGORIES } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { detectDuplicatePairs } from '../services/duplicateDetectionService';
import {
  detectSpendingAnomalies,
  suggestExpenseCategory,
} from '../services/financialIntelligenceService';
import { GeminiClientError } from '../services/geminiService';
import {
  classifyCategoryRemote,
  explainAnomaliesRemote,
} from '../services/intelligenceApi';
import { hasPermission } from '../services/permissions';
import type { ExpenseCategory, FinancialDocument } from '../types';
import { formatDate, formatMoney } from '../utils/format';

type InsightTab = 'anomalies' | 'duplicates' | 'categories';

export function InsightsPage() {
  const { markSessionExpired } = useAuth();
  const {
    documents,
    activeWorkspace,
    currentRole,
    settings,
    confirmDocumentCategory,
    navigate,
  } = useAppState();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<InsightTab>('anomalies');
  const [aiExplanations, setAiExplanations] = useState<
    Record<string, { explanation: string; suggestedAction: string }>
  >({});
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);

  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, ExpenseCategory>>({});
  const [aiCategorizingId, setAiCategorizingId] = useState<string | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<
    Record<string, { category: ExpenseCategory; confidence: number; reason: string; source: 'gemini_api' }>
  >({});

  const canEditCategories = hasPermission(currentRole, 'documents.edit_own');

  const anomalies = useMemo(() => detectSpendingAnomalies(documents), [documents]);
  const duplicatePairs = useMemo(() => detectDuplicatePairs(documents), [documents]);

  const categorizedRows = useMemo(
    () =>
      documents.map((doc) => {
        const local = suggestExpenseCategory(doc);
        const ai = aiSuggestions[doc.id];
        return {
          doc,
          suggestion: ai ?? {
            category: doc.suggestedCategory ?? local.category,
            confidence: doc.suggestedCategoryConfidence ?? local.confidence,
            reason: doc.suggestedCategoryReason ?? local.reason,
            source: 'deterministic' as const,
          },
        };
      }),
    [documents, aiSuggestions]
  );

  const handleExplainAnomalies = async () => {
    if (anomalies.length === 0) return;
    setExplaining(true);
    try {
      const res = await explainAnomaliesRemote({
        workspaceId: activeWorkspace.id,
        anomalies,
      });
      const nextMap: Record<string, { explanation: string; suggestedAction: string }> = {};
      for (const item of res.explanations) {
        nextMap[item.id] = {
          explanation: item.explanation,
          suggestedAction: item.suggestedAction,
        };
      }
      setAiExplanations(nextMap);
      setAiSummary(res.summary);
      pushToast({ title: 'AI explanations generated', variant: 'success' });
    } catch (err) {
      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return;
      }
      pushToast({
        title: 'Could not generate explanations',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setExplaining(false);
    }
  };

  const handleAiRecategorize = async (doc: FinancialDocument) => {
    if (doc.categoryConfirmed) {
      pushToast({
        title: 'Category is manually confirmed',
        description: 'Confirmed categories are never overwritten automatically.',
        variant: 'info',
      });
      return;
    }
    setAiCategorizingId(doc.id);
    try {
      const res = await classifyCategoryRemote({
        workspaceId: activeWorkspace.id,
        vendorName: doc.vendorName,
        fileName: doc.fileName,
        notes: doc.notes,
        lineItemDescriptions: doc.lineItems.map((li) => li.description),
      });
      setAiSuggestions((prev) => ({
        ...prev,
        [doc.id]: {
          category: res.category,
          confidence: res.confidence,
          reason: res.reason,
          source: 'gemini_api',
        },
      }));
      setCategoryDrafts((prev) => ({ ...prev, [doc.id]: res.category }));
    } catch (err) {
      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return;
      }
      pushToast({
        title: 'AI classification failed',
        description: err instanceof Error ? err.message : 'Try again shortly.',
        variant: 'error',
      });
    } finally {
      setAiCategorizingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
          Expense Insights
        </h2>
        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
          Statistical anomaly detection, side-by-side duplicate review, and smart expense categorisation across {documents.length} authorized records.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-[#E4E7F0] dark:border-[#242A3B] overflow-x-auto">
        {([
          { id: 'anomalies', label: `Spending Anomalies (${anomalies.length})`, icon: AlertTriangle },
          { id: 'duplicates', label: `Duplicate Intelligence (${duplicatePairs.length})`, icon: Copy },
          { id: 'categories', label: `Smart Categorisation (${documents.length})`, icon: Tags },
        ] as const).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#635BFF] dark:border-[#8B83FF] text-[#635BFF] dark:text-[#8B83FF]'
                  : 'border-transparent text-[#737B8C] dark:text-[#A1A7B5] hover:text-[#172033] dark:hover:text-[#F5F6FA]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Anomaly Detection Tab */}
      {tab === 'anomalies' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
              Statistical flags highlight unusual patterns for review — never labeled fraudulent automatically.
            </p>
            <button
              type="button"
              disabled={explaining || anomalies.length === 0}
              onClick={() => void handleExplainAnomalies()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white disabled:opacity-50 self-start"
            >
              {explaining ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Explain with Gemini
            </button>
          </div>

          {aiSummary && (
            <div className="rounded-xl bg-[#635BFF]/[0.06] dark:bg-[#8B83FF]/10 border border-[#635BFF]/25 p-4 text-xs leading-relaxed">
              <p className="font-semibold text-[#635BFF] dark:text-[#8B83FF] mb-1">
                AI Pattern Summary
              </p>
              <p>{aiSummary}</p>
            </div>
          )}

          {anomalies.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-10 text-center text-xs text-[#737B8C]">
              No statistical spending anomalies detected in your current workspace records.
            </div>
          ) : (
            <div className="space-y-3">
              {anomalies.map((a) => {
                const aiExp = aiExplanations[a.id];
                const severityColor =
                  a.severity === 'high'
                    ? 'text-[#E05252]'
                    : a.severity === 'medium'
                      ? 'text-[#E9A23B]'
                      : 'text-[#737B8C]';
                return (
                  <div
                    key={a.id}
                    className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                          {a.title}
                        </p>
                        <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                          <span className={`font-semibold uppercase ${severityColor}`}>{a.severity}</span> · {a.type.replace(/_/g, ' ')} · Period {a.dateRange}
                        </p>
                      </div>
                      <div className="text-left sm:text-right font-mono tabular-nums text-xs shrink-0">
                        <p className="font-semibold">{formatMoney(a.amount, a.currency)}</p>
                        <p className="text-[11px] text-[#737B8C]">
                          Baseline {formatMoney(a.baselineAmount, a.currency)}
                          {a.deviationPct !== null ? ` (${a.deviationPct >= 0 ? '+' : ''}${a.deviationPct}%)` : ''}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-[#172033] dark:text-[#F5F6FA] leading-relaxed">
                      {aiExp?.explanation ?? a.explanation}
                    </p>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-[#ECEFF6] dark:border-[#242A3B] text-[11px]">
                      <span className="text-[#737B8C] dark:text-[#A1A7B5]">
                        Suggested action: <span className="text-[#172033] dark:text-[#F5F6FA]">{aiExp?.suggestedAction ?? a.suggestedAction}</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {a.supportingDocumentIds.slice(0, 3).map((docId) => (
                          <button
                            key={docId}
                            type="button"
                            onClick={() => navigate('extraction', { documentId: docId })}
                            className="inline-flex items-center gap-1 text-[#635BFF] dark:text-[#8B83FF] hover:underline"
                          >
                            View doc <ExternalLink className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Duplicate Intelligence Tab */}
      {tab === 'duplicates' && (
        <div className="space-y-4">
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
            Compares SHA-256 content hashes, vendor, invoice number, date, total amount, and description overlap. Records are never automatically deleted or merged.
          </p>

          {duplicatePairs.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-10 text-center text-xs text-[#737B8C]">
              No exact or possible duplicate records found.
            </div>
          ) : (
            <div className="space-y-4">
              {duplicatePairs.map((pair) => (
                <div
                  key={pair.id}
                  className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <span
                        className={`font-semibold uppercase ${
                          pair.classification === 'exact' ? 'text-[#E05252]' : 'text-[#E9A23B]'
                        }`}
                      >
                        {pair.classification} duplicate
                      </span>
                      <span className="text-[#737B8C] dark:text-[#A1A7B5]">
                        {' '}· Match score {pair.score}/100 · {pair.reasons.join(' · ')}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {([
                      { label: 'Original Record', doc: pair.original },
                      { label: 'Suspected Duplicate', doc: pair.duplicate },
                    ] as const).map(({ label, doc }) => (
                      <div
                        key={doc.id}
                        className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-4 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-[#737B8C]">{label}</span>
                          <button
                            type="button"
                            onClick={() => navigate('extraction', { documentId: doc.id })}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline"
                          >
                            Open <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="font-semibold">{doc.vendorName}</p>
                        <p className="font-mono text-[11px] text-[#737B8C]">
                          {doc.invoiceNumber} · {formatDate(doc.invoiceDate, settings.dateFormat)}
                        </p>
                        <p className="font-mono tabular-nums font-semibold">
                          {formatMoney(doc.totalAmount, doc.currency)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Smart Categorisation Tab */}
      {tab === 'categories' && (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E7F0] dark:border-[#242A3B] text-xs text-[#737B8C] dark:text-[#A1A7B5]">
            Manually confirmed categories are locked and never overwritten automatically.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="bg-[#F7F8FC] dark:bg-[#131622] border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                <tr>
                  <th className="px-4 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Current</th>
                  <th className="px-4 py-3 font-medium">Suggested</th>
                  <th className="px-4 py-3 font-medium">Reason</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                {categorizedRows.map(({ doc, suggestion }) => {
                  const selected = categoryDrafts[doc.id] ?? (doc.categoryConfirmed ? doc.expenseCategory : suggestion.category);
                  return (
                    <tr key={doc.id} className="hover:bg-[#F7F8FC]/60 dark:hover:bg-[#1F2433]">
                      <td className="px-4 py-3">
                        <p className="font-medium">{doc.vendorName}</p>
                        <p className="text-[11px] text-[#737B8C] font-mono">
                          {doc.invoiceNumber} · {formatMoney(doc.totalAmount, doc.currency)}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span>{doc.expenseCategory}</span>
                        {doc.categoryConfirmed && (
                          <span className="block text-[10px] text-[#16A36A] font-medium">
                            Confirmed
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="font-medium">{suggestion.category}</p>
                        <p className="text-[10px] text-[#737B8C] font-mono tabular-nums">
                          {Math.round(suggestion.confidence)}% · {suggestion.source === 'gemini_api' ? 'Gemini' : 'Rules'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-[#737B8C] dark:text-[#A1A7B5] max-w-xs">
                        {suggestion.reason}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {canEditCategories && (
                            <>
                              <select
                                value={selected}
                                aria-label={`Category for ${doc.vendorName}`}
                                onChange={(e) =>
                                  setCategoryDrafts((prev) => ({
                                    ...prev,
                                    [doc.id]: e.target.value as ExpenseCategory,
                                  }))
                                }
                                className="h-8 px-2 text-[11px] rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346]"
                              >
                                {EXPENSE_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>{c}</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={doc.categoryConfirmed || aiCategorizingId === doc.id}
                                title="Ask Gemini for category suggestion"
                                onClick={() => void handleAiRecategorize(doc)}
                                className="h-8 px-2 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] disabled:opacity-40"
                              >
                                {aiCategorizingId === doc.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5 text-[#635BFF] dark:text-[#8B83FF]" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  confirmDocumentCategory(
                                    doc.id,
                                    selected,
                                    suggestion.confidence,
                                    suggestion.reason
                                  )
                                }
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white text-[11px] font-medium"
                              >
                                <Check className="w-3 h-3" />
                                Confirm
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
