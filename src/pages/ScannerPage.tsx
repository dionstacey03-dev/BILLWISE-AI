import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Info,
  Loader2,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScanLine,
  StopCircle,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { DEMO_ASSETS } from '../data/demoData';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import {
  GeminiClientError,
  buildDocumentFromExtraction,
  liveGeminiService,
  mockGeminiService,
} from '../services/geminiService';
import { DocumentType, ScanQueueItem } from '../types';
import { formatFileSize } from '../utils/format';

export function ScannerPage() {
  const { markSessionExpired } = useAuth();
  const {
    scanQueue,
    setScanQueue,
    activeWorkspace,
    addDocument,
    registerUploadedFile,
    setExtractionBatchIds,
    aiHealth,
    refreshAiHealth,
    navigate,
  } = useAppState();
  const { pushToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [dragging, setDragging] = useState(false);
  const [docTypeMode, setDocTypeMode] = useState<'auto' | DocumentType>('auto');
  const [engineMode, setEngineMode] = useState<'live' | 'demo'>('live');
  const [isProcessing, setIsProcessing] = useState(false);

  // Sync default engine mode based on live backend availability
  useEffect(() => {
    if (aiHealth.status === 'ok' && aiHealth.geminiConfigured) {
      setEngineMode('live');
    } else if (aiHealth.status === 'ok' && !aiHealth.geminiConfigured) {
      setEngineMode('demo');
    }
  }, [aiHealth.status, aiHealth.geminiConfigured]);

  const maxUploadBytes = aiHealth.maxUploadMb * 1024 * 1024;

  const acceptFiles = (files: FileList | File[]) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    const added: ScanQueueItem[] = [];

    Array.from(files).forEach((file) => {
      const lower = file.name.toLowerCase();
      const validExt =
        lower.endsWith('.pdf') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.png') ||
        lower.endsWith('.webp');

      if (!allowed.includes(file.type.toLowerCase()) && !validExt) {
        pushToast({
          title: 'Unsupported file format',
          description: `${file.name} skipped. Select PDF, JPG, JPEG, PNG, or WEBP.`,
          variant: 'warning',
        });
        return;
      }

      if (file.size === 0) {
        pushToast({
          title: 'Empty file rejected',
          description: `${file.name} contains 0 bytes.`,
          variant: 'error',
        });
        return;
      }

      if (file.size > maxUploadBytes) {
        pushToast({
          title: 'File exceeds upload limit',
          description: `${file.name} is larger than ${aiHealth.maxUploadMb} MB.`,
          variant: 'error',
        });
        return;
      }

      const previewUrl = URL.createObjectURL(file);
      added.push({
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type || (lower.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
        previewUrl,
        requestedType: docTypeMode,
        status: 'queued',
        progress: 0,
        stage: 'queued',
        stageLabel: 'Ready to process',
      });
    });

    if (added.length > 0) {
      setScanQueue((prev) => [...prev, ...added]);
      pushToast({
        title: `${added.length} ${added.length === 1 ? 'file' : 'files'} queued`,
        description:
          engineMode === 'live'
            ? 'Click Scan Document to extract with Google Gemini AI.'
            : 'Click Scan Document to run demonstration extraction.',
        variant: 'info',
      });
    }
  };

  const addSampleFile = async (sampleKey: 'synergy_invoice' | 'daily_grind_receipt') => {
    const isInv = sampleKey === 'synergy_invoice';
    const url = isInv ? DEMO_ASSETS.invoiceScan : DEMO_ASSETS.receiptScan;
    const fileName = isInv ? 'synergy-systems-INV-2023-0915.jpg' : 'daily-grind-receipt-14oct.jpg';

    let fileObj: File | undefined;
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const blob = await resp.blob();
        fileObj = new File([blob], fileName, { type: 'image/jpeg' });
      }
    } catch {
      // Sample still works in Demo mode even if File construction fails
    }

    const item: ScanQueueItem = {
      id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      file: fileObj,
      fileName,
      fileSizeBytes: fileObj?.size ?? (isInv ? 842100 : 642800),
      mimeType: 'image/jpeg',
      previewUrl: url,
      requestedType: isInv ? 'invoice' : 'receipt',
      status: 'queued',
      progress: 0,
      stage: 'queued',
      stageLabel:
        engineMode === 'live' && fileObj ? 'Sample image ready for live Gemini AI' : 'Sample ready (demo)',
      sampleKey,
    };
    setScanQueue((prev) => [...prev, item]);
  };

  const removeItem = (id: string) => {
    setScanQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const processSingleItem = async (
    item: ScanQueueItem,
    forceReprocess = false,
    controller?: AbortController
  ): Promise<string | null> => {
    const useLive = engineMode === 'live';

    if (useLive && !aiHealth.geminiConfigured) {
      setScanQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'failed',
                stage: 'failed',
                stageLabel: 'Live Gemini AI unavailable',
                errorCode: 'GEMINI_NOT_CONFIGURED',
                errorMessage: 'GEMINI_API_KEY is not configured on the server. Switch to Demo Mode or configure your secret.',
              }
            : q
        )
      );
      return null;
    }

    const service = useLive ? liveGeminiService : mockGeminiService;

    setScanQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              status: 'scanning',
              progress: 0,
              stage: 'uploading',
              stageLabel: useLive ? 'Uploading document' : 'Preparing demo scan',
              errorMessage: undefined,
              errorCode: undefined,
            }
          : q
      )
    );

    try {
      const result = await service.extractDocument(
        {
          file: item.file,
          fileName: item.fileName,
          mimeType: item.mimeType,
          requestedType: item.requestedType === 'auto' ? docTypeMode : item.requestedType,
          workspaceId: activeWorkspace.id,
          sampleKey: item.sampleKey,
          forceReprocess,
          signal: controller?.signal,
        },
        (evt) => {
          setScanQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, stage: evt.stage, stageLabel: evt.stageLabel, progress: evt.progress }
                : q
            )
          );
        }
      );

      if (result.isSupported === false) {
        setScanQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'unsupported',
                  stage: 'unsupported',
                  progress: 100,
                  classifiedType: result.classification,
                  stageLabel: 'Unsupported document',
                  errorMessage:
                    result.unsupportedReason ||
                    'This file was not recognised as a supported invoice, receipt, credit note, or purchase order.',
                }
              : q
          )
        );
        pushToast({
          title: 'Unsupported document',
          description: `${item.fileName} is not a supported financial record.`,
          variant: 'warning',
        });
        return null;
      }

      const newDocId = `doc-scan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const builtDoc = buildDocumentFromExtraction(result, {
        id: newDocId,
        workspaceId: activeWorkspace.id,
        fileName: item.fileName,
        fileSizeBytes: item.fileSizeBytes,
        mimeType: item.mimeType,
        previewUrl: item.previewUrl,
      });

      if (item.file) {
        registerUploadedFile(newDocId, item.file);
      }
      addDocument(builtDoc);

      setScanQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'completed',
                progress: 100,
                stage: 'ready',
                stageLabel: result.cached ? 'Ready for review (cached)' : 'Ready for review',
                classifiedType: result.classification,
                cached: result.cached,
                documentHash: result.documentHash,
                extractedDocumentId: newDocId,
              }
            : q
        )
      );

      return newDocId;
    } catch (err) {
      if (err instanceof GeminiClientError && err.code === 'CANCELLED') {
        setScanQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: 'cancelled', stage: 'cancelled', stageLabel: 'Cancelled' }
              : q
          )
        );
        return null;
      }

      if (err instanceof GeminiClientError && err.statusCode === 401) {
        markSessionExpired();
        return null;
      }

      const message =
        err instanceof Error ? err.message : 'Unable to process document. Please retry.';
      const code = err instanceof GeminiClientError ? err.code : 'PROCESSING_ERROR';

      setScanQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'failed',
                stage: 'failed',
                stageLabel: 'Failed',
                errorCode: code,
                errorMessage: message,
              }
            : q
        )
      );
      pushToast({
        title: `Extraction failed: ${item.fileName}`,
        description: message,
        variant: 'error',
      });
      return null;
    }
  };

  const handleScanAll = async () => {
    const targets = scanQueue.filter(
      (item) => item.status === 'queued' || item.status === 'failed' || item.status === 'cancelled'
    );
    if (targets.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProcessing(true);

    const createdIds: string[] = [];
    for (const item of targets) {
      if (controller.signal.aborted) break;
      const docId = await processSingleItem(item, false, controller);
      if (docId) createdIds.push(docId);
    }

    abortControllerRef.current = null;
    setIsProcessing(false);

    if (createdIds.length > 0) {
      setExtractionBatchIds(createdIds);
      pushToast({
        title:
          engineMode === 'live'
            ? `Gemini extracted ${createdIds.length} ${createdIds.length === 1 ? 'document' : 'documents'}`
            : `Demo scan completed (${createdIds.length})`,
        description: 'Human verification required before marking records verified.',
        variant: 'success',
      });
      navigate('extraction', { documentId: createdIds[0] });
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleRetrySingle = async (item: ScanQueueItem, forceReprocess = false) => {
    if (isProcessing) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProcessing(true);
    const id = await processSingleItem(item, forceReprocess, controller);
    abortControllerRef.current = null;
    setIsProcessing(false);
    if (id) {
      navigate('extraction', { documentId: id });
    }
  };

  const pendingCount = scanQueue.filter(
    (i) => i.status === 'queued' || i.status === 'failed' || i.status === 'cancelled'
  ).length;

  const liveReady = aiHealth.status === 'ok' && aiHealth.geminiConfigured;

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Honest Engine Mode Banner */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border ${
          engineMode === 'live' && liveReady
            ? 'bg-[#16A36A]/[0.06] border-[#16A36A]/25'
            : 'bg-[#635BFF]/[0.06] dark:bg-[#8B83FF]/[0.10] border-[#635BFF]/20 dark:border-[#8B83FF]/25'
        }`}
      >
        <div className="flex items-start gap-3">
          {engineMode === 'live' && liveReady ? (
            <CheckCircle2 className="w-4 h-4 text-[#16A36A] mt-0.5 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] mt-0.5 shrink-0" />
          )}
          <div className="text-xs leading-relaxed">
            <p className="font-semibold text-[#172033] dark:text-[#F5F6FA]">
              {engineMode === 'live' && liveReady
                ? `Real Gemini AI active · Model: ${aiHealth.model}`
                : engineMode === 'demo'
                  ? 'Demonstration mode — using local sample extraction'
                  : 'Live Gemini AI processing is currently unavailable'}
            </p>
            <p className="text-[#596275] dark:text-[#A1A7B5] mt-0.5">
              {engineMode === 'live' && liveReady
                ? 'Documents are validated server-side and analysed by Google Gemini via secure backend routes. All extracted records require human review.'
                : liveReady
                  ? 'Demo mode runs locally with mock sample fields. Switch to Live AI for genuine Gemini extraction.'
                  : 'Check server connectivity or GEMINI_API_KEY configuration in Settings > Secrets, or use Demo Mode to explore the UI.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void refreshAiHealth()}
            className="p-2 rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#737B8C] hover:text-[#172033] dark:hover:text-[#F5F6FA]"
            title="Refresh AI server status"
            aria-label="Refresh AI server status"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]"
            role="group"
            aria-label="Extraction mode"
          >
            <button
              type="button"
              onClick={() => setEngineMode('live')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                engineMode === 'live'
                  ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                  : 'text-[#737B8C] dark:text-[#A1A7B5]'
              }`}
            >
              Real Gemini AI
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('demo')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                engineMode === 'demo'
                  ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                  : 'text-[#737B8C] dark:text-[#A1A7B5]'
              }`}
            >
              Demo Mode
            </button>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Upload invoices &amp; receipts
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Supports PDF, JPG, JPEG, PNG, and WEBP files up to {aiHealth.maxUploadMb} MB each.
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 rounded-lg bg-[#ECEFF6] dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B]"
          role="group"
          aria-label="Document type selector"
        >
          {([
            { id: 'auto', label: 'Auto Detect' },
            { id: 'invoice', label: 'Invoice' },
            { id: 'receipt', label: 'Receipt' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDocTypeMode(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                docTypeMode === opt.id
                  ? 'bg-white dark:bg-[#282F42] text-[#172033] dark:text-[#F5F6FA] shadow-sm'
                  : 'text-[#737B8C] dark:text-[#A1A7B5]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) {
            acceptFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors ${
          dragging
            ? 'border-[#635BFF] bg-[#635BFF]/[0.05] dark:border-[#8B83FF] dark:bg-[#8B83FF]/[0.08]'
            : 'border-[#CBD2E1] dark:border-[#323A52] bg-white dark:bg-[#191D29]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="sr-only"
          onChange={(e) => {
            if (e.target.files?.length) {
              acceptFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <div className="w-12 h-12 rounded-xl bg-[#635BFF]/10 dark:bg-[#8B83FF]/15 flex items-center justify-center text-[#635BFF] dark:text-[#8B83FF] mx-auto mb-4">
          <UploadCloud className="w-6 h-6" />
        </div>
        <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
          Drag and drop documents here
        </h3>
        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1.5">
          PDF, JPG, JPEG, PNG, or WEBP · Max {aiHealth.maxUploadMb} MB per document · Multiple selection enabled
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white transition-colors"
          >
            <UploadCloud className="w-4 h-4" />
            Choose Files
          </button>
          <button
            type="button"
            onClick={() => void addSampleFile('synergy_invoice')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            Try sample invoice
          </button>
          <button
            type="button"
            onClick={() => void addSampleFile('daily_grind_receipt')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] transition-colors"
          >
            <Receipt className="w-3.5 h-3.5" />
            Try sample receipt
          </button>
        </div>
      </div>

      {/* Queue List */}
      {scanQueue.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B]">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
                Document queue ({scanQueue.length})
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                {engineMode === 'live' ? `Live Gemini (${aiHealth.model})` : 'Demonstration Mode'} · Type:{' '}
                {docTypeMode === 'auto' ? 'Auto Detect' : docTypeMode}
              </p>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              {isProcessing ? (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E05252]/40 text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setScanQueue([])}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#737B8C] dark:text-[#A1A7B5] hover:text-[#E05252] transition-colors"
                >
                  Clear All
                </button>
              )}

              <button
                type="button"
                disabled={isProcessing || pendingCount === 0}
                onClick={() => void handleScanAll()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] text-white transition-colors disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Processing…
                  </>
                ) : (
                  <>
                    <ScanLine className="w-3.5 h-3.5" />
                    Scan Document{pendingCount > 1 ? 's' : ''}
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
            {scanQueue.map((item) => {
              const isPdf = item.mimeType === 'application/pdf';
              const isIndeterminate = engineMode === 'live' && item.status === 'scanning';

              return (
                <div key={item.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-16 h-20 rounded-lg overflow-hidden bg-[#F1F3F9] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#2C3346] flex items-center justify-center shrink-0">
                    {!isPdf && item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt={item.fileName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <FileText className="w-6 h-6 text-[#635BFF] dark:text-[#8B83FF]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#172033] dark:text-[#F5F6FA] truncate">
                          {item.fileName}
                        </p>
                        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] tabular-nums">
                          {formatFileSize(item.fileSizeBytes)} ·{' '}
                          {item.mimeType.replace('application/', '').replace('image/', '').toUpperCase()}
                          {item.classifiedType && ` · Classified: ${item.classifiedType.replace('_', ' ')}`}
                          {item.cached && ' · Cached'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                        {(item.status === 'failed' || item.status === 'cancelled') && (
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => void handleRetrySingle(item, false)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline disabled:opacity-40"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Retry
                          </button>
                        )}
                        {item.status === 'completed' && (
                          <>
                            {item.file && engineMode === 'live' && (
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => void handleRetrySingle(item, true)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#737B8C] hover:text-[#172033] dark:hover:text-[#F5F6FA] disabled:opacity-40"
                                title="Bypass cache and re-analyse with Gemini"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Reprocess
                              </button>
                            )}
                            {item.extractedDocumentId && (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate('extraction', { documentId: item.extractedDocumentId })
                                }
                                className="text-xs font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline whitespace-nowrap"
                              >
                                Review Results
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          disabled={item.status === 'scanning'}
                          onClick={() => removeItem(item.id)}
                          className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors disabled:opacity-40"
                          aria-label={`Remove ${item.fileName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Real Processing Stage Status */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            item.status === 'completed'
                              ? 'text-[#16A36A]'
                              : item.status === 'unsupported'
                                ? 'text-[#E9A23B]'
                                : item.status === 'failed'
                                  ? 'text-[#E05252]'
                                  : item.status === 'scanning'
                                    ? 'text-[#635BFF] dark:text-[#8B83FF]'
                                    : 'text-[#737B8C] dark:text-[#A1A7B5]'
                          }`}
                        >
                          {item.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {item.status === 'unsupported' && <AlertTriangle className="w-3.5 h-3.5" />}
                          {item.status === 'failed' && <AlertCircle className="w-3.5 h-3.5" />}
                          {item.status === 'scanning' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          {item.stageLabel}
                        </span>
                        {!isIndeterminate && item.status !== 'queued' && item.status !== 'failed' && item.status !== 'cancelled' && (
                          <span className="font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
                            {item.progress}%
                          </span>
                        )}
                        {isIndeterminate && (
                          <span className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                            Waiting for Gemini API
                          </span>
                        )}
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-[#ECEFF6] dark:bg-[#242A3B] overflow-hidden">
                        {isIndeterminate ? (
                          <div className="h-full w-2/5 rounded-full bg-[#635BFF] dark:bg-[#8B83FF] animate-[pulse_1.4s_ease-in-out_infinite] translate-x-[40%]" />
                        ) : (
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              item.status === 'completed'
                                ? 'bg-[#16A36A]'
                                : item.status === 'unsupported'
                                  ? 'bg-[#E9A23B]'
                                  : item.status === 'failed'
                                    ? 'bg-[#E05252]'
                                    : 'bg-[#635BFF] dark:bg-[#8B83FF]'
                            }`}
                            style={{ width: `${item.progress}%` }}
                          />
                        )}
                      </div>

                      {item.errorMessage && (
                        <p className="mt-1.5 text-[11px] text-[#E05252] dark:text-[#F27474] leading-relaxed">
                          {item.errorMessage}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
