import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MinusCircle,
} from 'lucide-react';
import { InvoicePaymentStatus, ProcessingStatus } from '../types';

export function PaymentStatusText({ status }: { status: InvoicePaymentStatus }) {
  switch (status) {
    case 'paid':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16A36A] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Paid
        </span>
      );
    case 'partially_paid':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E9A23B] whitespace-nowrap">
          <MinusCircle className="w-3.5 h-3.5 shrink-0" />
          Partially Paid
        </span>
      );
    case 'overdue':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E05252] whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Overdue
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#737B8C] dark:text-[#A1A7B5] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Unpaid
        </span>
      );
  }
}

export function ProcessingStatusText({ status }: { status: ProcessingStatus }) {
  switch (status) {
    case 'processed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16A36A] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Processed
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E9A23B] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Pending
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E05252] whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Failed
        </span>
      );
  }
}
