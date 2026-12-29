import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  destructive = true,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`px-4 py-2 text-sm font-medium rounded-lg text-white transition-colors ${
              destructive
                ? 'bg-[#E05252] hover:bg-[#C94444]'
                : 'bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5]'
            }`}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        {destructive && (
          <div className="w-9 h-9 rounded-lg bg-[#E05252]/10 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-[#E05252]" />
          </div>
        )}
        <p className="text-sm text-[#737B8C] dark:text-[#A1A7B5] leading-relaxed">
          {message}
        </p>
      </div>
    </Modal>
  );
}
