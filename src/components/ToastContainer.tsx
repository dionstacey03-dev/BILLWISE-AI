import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useToast } from '../hooks/useToast';

export function ToastContainer() {
  const { toasts, dismissToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
      aria-label="Notifications"
    >
      {toasts.map((toast) => {
        const icon =
          toast.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0 mt-0.5" />
          ) : toast.variant === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#E05252] shrink-0 mt-0.5" />
          ) : toast.variant === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[#E9A23B] shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] shrink-0 mt-0.5" />
          );

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] p-3.5 shadow-[0_8px_24px_rgba(23,32,51,0.10)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.40)] transition-all duration-150"
          >
            {icon}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[#172033] dark:text-[#F5F6FA] leading-snug">
                {toast.title}
              </p>
              {toast.description && (
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5 leading-relaxed">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-[#737B8C] dark:text-[#A1A7B5] hover:text-[#172033] dark:hover:text-[#F5F6FA] p-0.5 rounded transition-colors"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
