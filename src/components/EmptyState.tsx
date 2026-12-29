import React from 'react';
import { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-11 h-11 rounded-xl bg-[#F1F3F9] dark:bg-[#23293A] flex items-center justify-center text-[#737B8C] dark:text-[#A1A7B5] mb-3.5">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F5F6FA]">
        {title}
      </h3>
      <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1 max-w-sm leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white hover:bg-[#5148E5] transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
