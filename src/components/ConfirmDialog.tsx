import React, { useEffect } from 'react';
import { AlertTriangle, HelpCircle, ShieldAlert, X } from 'lucide-react';
import { usePressPilot } from '../context/PressPilotContext';

export function ConfirmDialog() {
  const { confirmDialog, resolveConfirm } = usePressPilot();

  useEffect(() => {
    if (!confirmDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        resolveConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDialog, resolveConfirm]);

  if (!confirmDialog) return null;

  const tone = confirmDialog.tone || 'primary';

  const Icon =
    tone === 'danger' ? ShieldAlert : tone === 'warning' ? AlertTriangle : HelpCircle;

  const iconBgClass =
    tone === 'danger'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : tone === 'warning'
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-slate-100 text-[#1E3A5F] border-slate-200';

  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-rose-700 hover:bg-rose-800 text-white'
      : tone === 'warning'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4"
      onClick={() => resolveConfirm(false)}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-md shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${iconBgClass}`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="confirm-dialog-title"
                className="text-sm font-semibold text-slate-900 leading-snug"
              >
                {confirmDialog.title}
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {confirmDialog.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => resolveConfirm(false)}
            className="p-1 text-slate-400 hover:text-slate-700 rounded shrink-0"
            aria-label="Tutup dialog konfirmasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => resolveConfirm(false)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {confirmDialog.cancelLabel || 'Batal'}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => resolveConfirm(true)}
            className={`px-4 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${confirmBtnClass}`}
          >
            {confirmDialog.confirmLabel || 'Ya, Lanjutkan'}
          </button>
        </div>
      </div>
    </div>
  );
}
