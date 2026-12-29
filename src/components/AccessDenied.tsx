import { ShieldAlert } from 'lucide-react';
import { useAppState } from '../hooks/useAppState';

interface AccessDeniedProps {
  title?: string;
  description?: string;
}

export function AccessDenied({
  title = 'Access restricted',
  description = 'Your current workspace role does not have permission to view this page.',
}: AccessDeniedProps) {
  const { navigate, currentRole } = useAppState();

  return (
    <div className="max-w-lg mx-auto my-12 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-8 text-center space-y-4">
      <div className="w-12 h-12 rounded-xl bg-[#E05252]/10 text-[#E05252] mx-auto flex items-center justify-center">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <div>
        <h2 className="text-lg font-semibold text-[#172033] dark:text-[#F5F6FA]">
          {title}
        </h2>
        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1.5 leading-relaxed">
          {description}
        </p>
        {currentRole && (
          <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-2">
            Current role: <span className="font-medium text-[#172033] dark:text-[#F5F6FA]">{currentRole}</span>
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => navigate('overview')}
        className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
      >
        Return to Overview
      </button>
    </div>
  );
}
