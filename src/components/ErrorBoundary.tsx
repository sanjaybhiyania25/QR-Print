import React from 'react';
import {AlertTriangle, RefreshCw} from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  State
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): State {
    let message = 'ऐप में एक अप्रत्याशित समस्या आ गई है। कृपया पेज रीलोड करें।';
    try {
      const parsed = JSON.parse(error.message) as {error?: string};
      if (parsed.error?.toLowerCase().includes('permission')) {
        message =
          'डेटाबेस अनुमति त्रुटि: कृपया सही दुकान मालिक के Google खाते से साइन-इन करें।';
      } else if (parsed.error?.toLowerCase().includes('quota')) {
        message =
          'दैनिक डेटाबेस सीमा पूरी हो गई है। कृपया कल दोबारा प्रयास करें।';
      }
    } catch {
      // Keep default friendly Hindi message
    }
    return {hasError: true, message};
  }

  componentDidCatch(error: Error): void {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
          <div className="max-w-md w-full rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold mb-2">कुछ गड़बड़ हो गई</h2>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-6 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              पेज रीलोड करें
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
