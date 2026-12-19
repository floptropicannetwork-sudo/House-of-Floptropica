import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--hof-page)] text-[var(--hof-ink)]">
          <div className="max-w-md w-full bg-[var(--hof-paper)] border border-[var(--hof-line)] p-6">
            <h1 className="text-lg font-bold mb-2">Something went wrong</h1>
            <p className="text-sm text-[var(--hof-mute)] font-normal mb-5 break-words">
              The page encountered an error while loading live standings. Reload to try again.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-bold text-white bg-[var(--hof-navy)] rounded-sm hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
