import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('BAZAROOO ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isArabic =
      typeof document !== 'undefined' && document.documentElement.lang === 'ar';

    return (
      <div className="min-h-screen bg-[#FAFAFA] text-[#111111] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-neutral-200 p-8 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#FF5A1F] tracking-wide">BAZAROOO</p>
            <h1 className="text-xl font-extrabold text-[#111111]">
              {isArabic
                ? 'حدث خطأ غير متوقع في الواجهة'
                : 'Something went wrong while displaying this page'}
            </h1>
            <p className="text-xs text-neutral-500 leading-relaxed break-words">
              {this.state.errorMessage}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isArabic ? 'إعادة تحميل الصفحة' : 'Reload Page'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.history.pushState({}, '', '/home');
                window.location.reload();
              }}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 hover:bg-neutral-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{isArabic ? 'الصفحة الرئيسية' : 'Home'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
