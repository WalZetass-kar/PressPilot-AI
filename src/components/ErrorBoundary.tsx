import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  details?: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'Terjadi kesalahan tidak terduga pada antarmuka.';
    let details: string | undefined;

    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && parsed.error && parsed.operationType) {
        message = `Akses data Firestore (${parsed.operationType}) gagal pada ${parsed.path || 'koleksi'}.`;
        details = parsed.error;
      }
    } catch {
      // Plain Error message
    }

    return { hasError: true, message, details };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('PressPilot ErrorBoundary caught:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '', details: undefined });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-md p-6">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-md bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-rose-700" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900">
                  Terjadi Gangguan pada Tampilan
                </h2>
                <p className="mt-1 text-sm text-slate-600">{this.state.message}</p>
                {this.state.details && (
                  <pre className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-700 overflow-x-auto whitespace-pre-wrap">
                    {this.state.details}
                  </pre>
                )}
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={this.handleReset}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Coba Muat Ulang Bagian Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-3 py-1.5 text-sm font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Muat Ulang Halaman
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
