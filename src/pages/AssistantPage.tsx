import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { exportAsCsv, exportAsPdf } from '../services/exportService';
import { buildCompactAssistantContext } from '../services/financialIntelligenceService';
import { GeminiClientError } from '../services/geminiService';
import { askFinancialAssistant } from '../services/intelligenceApi';
import type { DisplayCurrencyMode } from '../types';
import type { AssistantMessage, AssistantSupportingRef } from '../types/intelligence';
import { formatMoney } from '../utils/format';

const SUGGESTED_QUESTIONS = [
  'How much did we spend this month?',
  'Which vendor received the most payments?',
  'Compare this month with last month.',
  'Which invoices are overdue?',
  'What are our biggest expense categories?',
  'Find unusual spending.',
  'How much tax was recorded across our records?',
  'Summarise our financial performance.',
];

export function AssistantPage() {
  const { markSessionExpired } = useAuth();
  const {
    documents,
    vendors,
    activeWorkspace,
    currentRole,
    settings,
    assistantMessages,
    setAssistantMessages,
    navigate,
    recordAuditEvent,
  } = useAppState();
  const { pushToast } = useToast();

  const [input, setInput] = useState('');
  const [currency, setCurrency] = useState<DisplayCurrencyMode>(settings.baseCurrency);
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const fx = activeWorkspace.exchangeRateUsdToLkr;

  const docMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  const scrollBottom = () => {
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 50);
  };

  const handleAsk = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || loading) return;

    const userMsg: AssistantMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      content: q,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = assistantMessages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setAssistantMessages((prev) => [...prev, userMsg]);
    if (!questionText) setInput('');
    setLoading(true);
    scrollBottom();

    try {
      const compactContext = buildCompactAssistantContext(documents, vendors, {
        workspaceName: activeWorkspace.name,
        workspaceRole: currentRole,
        currency,
        fxUsdToLkr: fx,
        query: q,
      });

      const res = await askFinancialAssistant({
        workspaceId: activeWorkspace.id,
        question: q,
        history: nextHistory,
        context: compactContext,
      });

      const supportingRefs: AssistantSupportingRef[] = res.supportingDocumentIds
        .map((id) => docMap.get(id))
        .filter((d): d is NonNullable<typeof d> => Boolean(d))
        .map((d) => ({
          documentId: d.id,
          label: `${d.vendorName} (${d.invoiceNumber})`,
          date: d.invoiceDate,
          amountLabel: formatMoney(d.totalAmount, d.currency),
        }));

      const assistantMsg: AssistantMessage = {
        id: `msg-a-${Date.now()}`,
        role: 'assistant',
        content: res.answer,
        timestamp: res.generatedAt,
        dateRange: res.dateRange,
        keyFigures: res.keyFigures,
        supportingRefs,
        limitations: res.limitations,
        suggestedFollowUps: res.suggestedFollowUps,
        model: res.model,
        usage: res.usage,
      };
      setAssistantMessages((prev) => [...prev, assistantMsg]);
      void recordAuditEvent(
        'settings_updated',
        `Queried AI Financial Assistant (${currency}).`,
        'assistant',
        activeWorkspace.id
      );
      scrollBottom();
    } catch (err) {
      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to reach AI Financial Assistant.';
      setAssistantMessages((prev) => [
        ...prev,
        {
          id: `msg-e-${Date.now()}`,
          role: 'assistant',
          content: message,
          timestamp: new Date().toISOString(),
          error: true,
        },
      ]);
      scrollBottom();
    } finally {
      setLoading(false);
    }
  };

  const handleExportConversation = (format: 'csv' | 'pdf') => {
    if (assistantMessages.length === 0) return;
    const payload = {
      title: `AI Financial Assistant Transcript — ${activeWorkspace.name}`,
      subtitle: `Display currency: ${currency} (1 USD = ${fx} LKR) · ${assistantMessages.length} message(s)`,
      fileNameBase: `billwise-assistant-${new Date().toISOString().slice(0, 10)}`,
      columns: ['Time', 'Role', 'Message', 'Date Range'],
      rows: assistantMessages.map((m) => [
        new Date(m.timestamp).toLocaleString(),
        m.role === 'user' ? 'User' : 'Assistant',
        m.content.replace(/\s+/g, ' ').slice(0, 500),
        m.dateRange ?? '—',
      ]),
    };
    if (format === 'csv') exportAsCsv(payload);
    else exportAsPdf(payload);
    void recordAuditEvent(
      'export_generated',
      `Exported AI Assistant transcript (${format.toUpperCase()}).`,
      'assistant',
      activeWorkspace.id,
      { format }
    );
    pushToast({ title: `Exported ${format.toUpperCase()}`, variant: 'success' });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            AI Financial Assistant
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Ask questions grounded in your authorized workspace records. Only minimal aggregated context is sent server-side.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          {assistantMessages.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => handleExportConversation('csv')}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] bg-white dark:bg-[#191D29] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => handleExportConversation('pdf')}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] bg-white dark:bg-[#191D29] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
              >
                <Download className="w-3.5 h-3.5" />
                PDF
              </button>
              <button
                type="button"
                onClick={() => setAssistantMessages([])}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg text-[#E05252] border border-[#E05252]/30 hover:bg-[#E05252]/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {/* Chat card */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] flex flex-col min-h-[540px] max-h-[72vh]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {assistantMessages.length === 0 ? (
            <div className="py-8 space-y-6">
              <div className="max-w-lg mx-auto text-center space-y-2">
                <div className="w-11 h-11 rounded-xl bg-[#635BFF]/10 dark:bg-[#8B83FF]/15 text-[#635BFF] dark:text-[#8B83FF] flex items-center justify-center mx-auto">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold">Ask about {activeWorkspace.name}</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                  {documents.length} authorized document(s) and {vendors.length} vendor(s) ready for analysis. Converted summaries use 1 USD = {fx} LKR; native totals are kept separate.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-2xl mx-auto">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={loading}
                    onClick={() => void handleAsk(q)}
                    className="text-left px-3.5 py-2.5 rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] hover:border-[#635BFF] dark:hover:border-[#8B83FF] text-xs font-medium text-[#172033] dark:text-[#F5F6FA] transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            assistantMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-xs leading-relaxed space-y-3 ${
                    msg.role === 'user'
                      ? 'bg-[#635BFF] dark:bg-[#8B83FF] text-white'
                      : msg.error
                        ? 'bg-[#E05252]/10 border border-[#E05252]/30 text-[#E05252]'
                        : 'bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] text-[#172033] dark:text-[#F5F6FA]'
                  }`}
                >
                  {msg.error && (
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Unable to answer</span>
                    </div>
                  )}

                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {msg.keyFigures && msg.keyFigures.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-[#E4E7F0] dark:border-[#242A3B]">
                      {msg.keyFigures.map((kf, idx) => (
                        <div key={idx} className="rounded-lg bg-white dark:bg-[#191D29] px-2.5 py-1.5 border border-[#E4E7F0] dark:border-[#242A3B]">
                          <p className="text-[10px] text-[#737B8C] dark:text-[#A1A7B5]">{kf.label}</p>
                          <p className="text-[11px] font-semibold font-mono tabular-nums mt-0.5">{kf.value}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.supportingRefs && msg.supportingRefs.length > 0 && (
                    <div className="pt-2 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#737B8C] dark:text-[#A1A7B5]">
                        Supporting Records
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.supportingRefs.map((ref) => (
                          <button
                            key={ref.documentId}
                            type="button"
                            onClick={() => navigate('extraction', { documentId: ref.documentId })}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] text-[11px] hover:border-[#635BFF] dark:hover:border-[#8B83FF]"
                          >
                            <span>{ref.label}</span>
                            <span className="font-mono text-[#737B8C]">{ref.amountLabel}</span>
                            <ExternalLink className="w-3 h-3 text-[#635BFF] dark:text-[#8B83FF]" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.role === 'assistant' && !msg.error && (
                    <div className="pt-2 border-t border-[#E4E7F0] dark:border-[#242A3B] text-[10px] text-[#737B8C] dark:text-[#A1A7B5] space-y-0.5">
                      <p>Period: {msg.dateRange || 'All records'} · Generated {new Date(msg.timestamp).toLocaleTimeString()}</p>
                      {msg.limitations && <p>Limitations: {msg.limitations}</p>}
                    </div>
                  )}

                  {msg.suggestedFollowUps && msg.suggestedFollowUps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {msg.suggestedFollowUps.map((f) => (
                        <button
                          key={f}
                          type="button"
                          disabled={loading}
                          onClick={() => void handleAsk(f)}
                          className="text-[11px] text-[#635BFF] dark:text-[#8B83FF] hover:underline text-left"
                        >
                          &rarr; {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] text-xs text-[#737B8C]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#635BFF] dark:text-[#8B83FF]" />
                <span>Analyzing authorized workspace records…</span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk();
          }}
          className="p-3 sm:p-4 border-t border-[#E4E7F0] dark:border-[#242A3B] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={1000}
            placeholder="Ask about spending, overdue invoices, vendors, taxes, or trends…"
            className="flex-1 h-10 px-3.5 text-xs rounded-xl bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#635BFF] dark:bg-[#8B83FF] text-white text-xs font-medium disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}
