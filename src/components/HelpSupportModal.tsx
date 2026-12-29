import React from 'react';
import { BookOpen, LifeBuoy, Mail, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { useAppState } from '../hooks/useAppState';

interface HelpSupportModalProps {
  open: boolean;
  onClose: () => void;
}

export function HelpSupportModal({ open, onClose }: HelpSupportModalProps) {
  const { resetDemoData } = useAppState();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Help & Support"
      description="Phase 1 demonstration workspace guide and integration overview."
      size="md"
    >
      <div className="space-y-5">
        <div className="space-y-3">
          <div className="flex items-start gap-3 pb-4 border-b border-[#E4E7F0] dark:border-[#2C3346]">
            <BookOpen className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-medium text-[#172033] dark:text-[#F5F6FA]">
                Phase 1 Demonstration Environment
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1 leading-relaxed">
                All 25 invoices and receipts, 10 vendors, and AI Scanner results run locally in your
                browser using typed mock services. Changes persist in browser storage until reset.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 pb-4 border-b border-[#E4E7F0] dark:border-[#2C3346]">
            <LifeBuoy className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-medium text-[#172033] dark:text-[#F5F6FA]">
                Ready for Phase 2 Integration
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1 leading-relaxed">
                Service interfaces are separated under <span className="font-mono">src/services/</span> so
                Google Gemini API extraction and Neon PostgreSQL persistence can be connected without
                rewriting UI components.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Mail className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-medium text-[#172033] dark:text-[#F5F6FA]">
                Support Contact
              </h3>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
                For architecture or Phase 2 onboarding questions: support@billwise-ai.example
              </p>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E4E7F0] dark:border-[#2C3346] flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA]">
              Restore Original Sample Data
            </p>
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              Reverts edited, added, or deleted documents to the initial 25 records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetDemoData();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo
          </button>
        </div>
      </div>
    </Modal>
  );
}
