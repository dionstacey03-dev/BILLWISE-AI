import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const SIZE_CLASSES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-[#10121A]/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full ${SIZE_CLASSES[size]} max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] shadow-[0_20px_50px_rgba(16,18,26,0.18)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.55)]`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E4E7F0] dark:border-[#2C3346] shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#172033] dark:text-[#F5F6FA] leading-snug">
              {title}
            </h2>
            {description && (
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#737B8C] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#23293A] hover:text-[#172033] dark:hover:text-[#F5F6FA] transition-colors shrink-0"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 px-6 py-3.5 border-t border-[#E4E7F0] dark:border-[#2C3346] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
