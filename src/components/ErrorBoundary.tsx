import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { toFriendlyAppError } from '../lib/friendlyErrors';

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, friendlyMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      friendlyMessage: toFriendlyAppError(
        error,
        'Un problema inesperado interrumpió esta vista. Vuelve a tus propiedades e inténtalo de nuevo.'
      ),
    };
  }

  handleReset = () => {
    this.setState({ hasError: false, friendlyMessage: '' });
    window.location.assign('/');
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-3 mb-4">
            <div className="h-10 w-10 rounded-lg bg-red-50 text-red-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Algo salió mal</h1>
              <p className="text-xs text-slate-500">Tu sesión sigue activa</p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            {this.state.friendlyMessage}
          </p>

          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Volver a propiedades</span>
          </button>
        </div>
      </div>
    );
  }
}
