import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while loading this view.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed.error) {
        message = parsed.error.includes('Quota exceeded')
          ? parsed.error
          : 'A permission or data error occurred. Please try refreshing or signing in again.';
      }
    } catch {
      if (error.message) message = error.message;
    }
    return { hasError: true, message };
  }

  override componentDidCatch(error: Error): void {
    console.error('Unhandled application error:', error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] p-6 text-[#172033] dark:text-[#F5F6FA]">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#E05252]/10 flex items-center justify-center text-[#E05252] shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Application recovery</h2>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                  Your saved records remain intact.
                </p>
              </div>
            </div>
            <p className="text-xs text-[#596275] dark:text-[#A1A7B5] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
