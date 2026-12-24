import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrandLogo } from './BrandLogo';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = 'Something went wrong while rendering this view.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error) {
        message = parsed.error.includes('Missing or insufficient permissions')
          ? 'You do not have permission to view or modify this record.'
          : String(parsed.error);
      }
    } catch {
      if (error.message && error.message.length < 220) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI Error:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B0E17] px-6 py-12">
          <div className="max-w-md w-full bg-white dark:bg-[#111624] border border-slate-200 dark:border-[#232D45] rounded-2xl p-8 text-center">
            <div className="flex justify-center mb-5">
              <BrandLogo size="lg" showWordmark={false} />
            </div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Unable to load view
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-medium text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
