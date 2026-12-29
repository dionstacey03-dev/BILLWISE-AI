import React from 'react';
import { FileText, Receipt } from 'lucide-react';
import { FinancialDocument } from '../types';
import { formatDate, formatMoney } from '../utils/format';

interface DocumentPreviewPanelProps {
  doc: Partial<FinancialDocument>;
  compact?: boolean;
}

export function DocumentPreviewPanel({ doc, compact = false }: DocumentPreviewPanelProps) {
  const isPdf = doc.mimeType === 'application/pdf';
  const hasImagePreview = Boolean(doc.previewUrl) && !isPdf;

  if (hasImagePreview) {
    return (
      <div className="relative w-full h-full flex items-center justify-center bg-[#F1F3F9] dark:bg-[#131622] rounded-xl overflow-hidden border border-[#E4E7F0] dark:border-[#2C3346]">
        <img
          src={doc.previewUrl}
          alt={doc.fileName || 'Document preview'}
          referrerPolicy="no-referrer"
          className={`w-full ${compact ? 'h-40 object-cover object-top' : 'max-h-[680px] object-contain p-3'}`}
        />
      </div>
    );
  }

  if (doc.previewUrl && isPdf && doc.previewUrl.startsWith('blob:')) {
    return (
      <div className="w-full h-[540px] rounded-xl overflow-hidden border border-[#E4E7F0] dark:border-[#2C3346] bg-[#F1F3F9] dark:bg-[#131622]">
        <iframe
          src={doc.previewUrl}
          title={doc.fileName || 'PDF preview'}
          className="w-full h-full"
        />
      </div>
    );
  }

  // Realistic clean paper facsimile when no raw raster preview is attached to a demo record
  const isInvoice = doc.documentType !== 'receipt';

  return (
    <div
      className={`w-full rounded-xl border border-[#E4E7F0] dark:border-[#2C3346] bg-[#F1F3F9] dark:bg-[#131622] ${
        compact ? 'p-3' : 'p-6 sm:p-8'
      } flex items-center justify-center`}
    >
      <div
        className={`w-full ${compact ? 'p-3.5 text-[10px]' : 'max-w-md p-6 sm:p-7 text-xs'} bg-white dark:bg-[#1E2333] border border-[#E4E7F0] dark:border-[#2C3346] rounded-lg text-[#172033] dark:text-[#F5F6FA] shadow-[0_6px_20px_rgba(23,32,51,0.06)]`}
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E4E7F0] dark:border-[#2C3346]">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[#635BFF] dark:text-[#8B83FF] font-semibold mb-1">
              {isInvoice ? <FileText className="w-3.5 h-3.5" /> : <Receipt className="w-3.5 h-3.5" />}
              <span>{isInvoice ? 'Invoice' : 'Receipt'}</span>
            </div>
            <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold truncate`}>
              {doc.vendorName || 'Untitled Vendor'}
            </p>
            {!compact && doc.vendorAddress && (
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 leading-snug">
                {doc.vendorAddress}
              </p>
            )}
          </div>
          <div className="text-right shrink-0">
            <p className="font-mono text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              {doc.invoiceNumber || 'NO-REF'}
            </p>
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 tabular-nums">
              {formatDate(doc.invoiceDate)}
            </p>
          </div>
        </div>

        {!compact && (
          <div className="py-4 space-y-2 border-b border-[#E4E7F0] dark:border-[#2C3346]">
            {(doc.lineItems ?? []).length > 0 ? (
              doc.lineItems!.slice(0, 5).map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3">
                  <span className="text-[#172033] dark:text-[#F5F6FA] leading-snug">
                    {item.quantity} × {item.description}
                  </span>
                  <span className="font-mono tabular-nums shrink-0 text-[#737B8C] dark:text-[#A1A7B5]">
                    {formatMoney(item.total, doc.currency ?? 'USD')}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-[#737B8C] dark:text-[#A1A7B5]">No line items recorded.</p>
            )}
          </div>
        )}

        <div className={`${compact ? 'pt-2.5' : 'pt-4'} space-y-1.5`}>
          {!compact && (
            <>
              <div className="flex justify-between text-[#737B8C] dark:text-[#A1A7B5]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(doc.subtotal ?? 0, doc.currency ?? 'USD')}
                </span>
              </div>
              <div className="flex justify-between text-[#737B8C] dark:text-[#A1A7B5]">
                <span>Tax</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(doc.tax ?? 0, doc.currency ?? 'USD')}
                </span>
              </div>
            </>
          )}
          <div className="flex justify-between font-semibold pt-1">
            <span>Total</span>
            <span className="font-mono tabular-nums text-[#635BFF] dark:text-[#8B83FF]">
              {formatMoney(doc.totalAmount ?? 0, doc.currency ?? 'USD')}
            </span>
          </div>
        </div>

        {!compact && (
          <p className="mt-5 pt-3 border-t border-dashed border-[#E4E7F0] dark:border-[#2C3346] text-[10px] text-[#737B8C] dark:text-[#A1A7B5] text-center">
            Rendered facsimile · {doc.fileName || 'Demo document'}
          </p>
        )}
      </div>
    </div>
  );
}
