import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import type { LedgerEntry } from '../types';
import { formatSignedCurrency } from '../utils/formatters';

interface DeleteConfirmModalProps {
  entry: LedgerEntry | null;
  currency: string;
  onCancel: () => void;
  onConfirm: (entry: LedgerEntry) => Promise<void>;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  entry,
  currency,
  onCancel,
  onConfirm,
}) => {
  const [deleting, setDeleting] = useState(false);
  const { maskBalances } = useAppPreferences();

  if (!entry) return null;

  const handleConfirm = async () => {
    setDeleting(true);
    try {
      await onConfirm(entry);
      onCancel();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel deletion"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <h3 id="delete-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-white mt-3">
          Delete this entry?
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
          Remove <strong className="text-slate-900 dark:text-white">{entry.description || entry.category}</strong> (
          <span className="font-mono font-semibold tabular-nums">
            {maskBalances ? 'Rs. •••••' : formatSignedCurrency(entry.amount, entry.type, currency)}
          </span>
          ) on {entry.date}? This cannot be undone.
        </p>

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            Keep
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirm}
            className="flex-1 min-h-[44px] rounded-xl bg-rose-600 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
          >
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
};
