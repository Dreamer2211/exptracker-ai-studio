import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, Trash2, X } from 'lucide-react';
import {
  LOAN_PURPOSE_SUGGESTIONS,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  type LoanEntryType,
  type WaqasLoanEntry,
  type WaqasLoanInput,
} from '../types';
import { getTodayISO } from '../utils/formatters';

interface WaqasLoanModalProps {
  isOpen: boolean;
  editingLoan: WaqasLoanEntry | null;
  suggestedCode: string;
  accountNames?: string[];
  defaultPaymentMethod?: string;
  onClose: () => void;
  onSave: (input: WaqasLoanInput, existingId?: string) => Promise<void>;
  onDelete?: (loan: WaqasLoanEntry) => Promise<void>;
}

export const WaqasLoanModal: React.FC<WaqasLoanModalProps> = ({
  isOpen,
  editingLoan,
  suggestedCode,
  accountNames,
  defaultPaymentMethod,
  onClose,
  onSave,
  onDelete,
}) => {
  const [entryType, setEntryType] = useState<LoanEntryType>('repayment');
  const [loanCode, setLoanCode] = useState(suggestedCode);
  const [amountStr, setAmountStr] = useState('');
  const [purpose, setPurpose] = useState<string>(LOAN_PURPOSE_SUGGESTIONS[0]);
  const [date, setDate] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const methodOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const acc of accountNames || []) pushUnique(acc);
    for (const m of PAYMENT_METHODS) pushUnique(m);
    if (editingLoan?.paymentMethod) pushUnique(editingLoan.paymentMethod);
    if (defaultPaymentMethod) pushUnique(defaultPaymentMethod);
    return list;
  }, [accountNames, editingLoan, defaultPaymentMethod]);

  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }

    const sessionKey = editingLoan
      ? `edit:${editingLoan.id}`
      : `new:${defaultPaymentMethod || ''}`;

    if (initializedKeyRef.current === sessionKey) {
      return;
    }
    initializedKeyRef.current = sessionKey;

    setErrorMsg(null);
    setConfirmingDelete(false);
    setSubmitting(false);

    if (editingLoan) {
      setEntryType(editingLoan.entryType);
      setLoanCode(editingLoan.loanCode || suggestedCode);
      setAmountStr(String(editingLoan.amount));
      setPurpose(editingLoan.purpose);
      setDate(editingLoan.date);
      setPaymentMethod(editingLoan.paymentMethod);
      setDescription(editingLoan.description || '');
    } else {
      setEntryType('repayment');
      setLoanCode(suggestedCode);
      setAmountStr('');
      setPurpose(LOAN_PURPOSE_SUGGESTIONS[0]);
      setDate(getTodayISO());
      setPaymentMethod(defaultPaymentMethod || methodOptions[0] || PAYMENT_METHODS[0]);
      setDescription('');
    }
  }, [isOpen, editingLoan, suggestedCode, defaultPaymentMethod, methodOptions]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = Number(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid amount greater than zero.');
      return;
    }

    const cleanPurpose = purpose.trim().slice(0, VALIDATION_LIMITS.LOAN_PURPOSE_MAX);
    if (!cleanPurpose) {
      setErrorMsg('Please choose or enter a category / purpose.');
      return;
    }

    setSubmitting(true);
    try {
      await onSave(
        {
          loanCode: loanCode.trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || suggestedCode,
          entryType,
          amount: parsedAmount,
          purpose: cleanPurpose,
          date,
          paymentMethod,
          description: description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
        },
        editingLoan?.id
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save loan entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingLoan || !onDelete) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onDelete(editingLoan);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete loan entry.');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-modal-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="md:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2 id="loan-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {editingLoan ? 'Edit Waqas Loan Entry' : 'New Waqas Loan Entry'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close loan form"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {/* Entry Type Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setEntryType('repayment');
                if (purpose === 'Partial Repayment' || purpose === 'Full Settlement') {
                  setPurpose('Personal Loan');
                }
              }}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                entryType === 'repayment'
                  ? 'bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Received (Income)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('lent');
                if (purpose === 'Personal Loan') {
                  setPurpose('Partial Repayment');
                }
              }}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                entryType === 'lent'
                  ? 'bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Repaid (Outflow)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="loan-amount" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Amount (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400 pointer-events-none">
                  Rs.
                </span>
                <input
                  id="loan-amount"
                  type="number"
                  inputMode="decimal"
                  step="1"
                  min="1"
                  max={VALIDATION_LIMITS.AMOUNT_MAX}
                  required
                  autoFocus
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-11 pr-3 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="loan-code" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Loan ID
              </label>
              <input
                id="loan-code"
                type="text"
                maxLength={VALIDATION_LIMITS.CODE_MAX}
                value={loanCode}
                onChange={(e) => setLoanCode(e.target.value)}
                placeholder="WL-001"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 font-mono text-sm font-bold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Category / Purpose */}
          <div>
            <label htmlFor="loan-purpose" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Category / Purpose
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {LOAN_PURPOSE_SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setPurpose(item)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    purpose === item
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
            <input
              id="loan-purpose"
              type="text"
              required
              maxLength={VALIDATION_LIMITS.LOAN_PURPOSE_MAX}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Enter category or purpose..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="loan-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Date
              </label>
              <input
                id="loan-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="loan-method" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Payment Method
              </label>
              <select
                id="loan-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              >
                {methodOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="loan-notes" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Description / Notes
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {description.length}/{VALIDATION_LIMITS.DESCRIPTION_MAX}
              </span>
            </div>
            <textarea
              id="loan-notes"
              rows={2}
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Reference, transfer note, or repayment agreement..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none resize-none"
            />
          </div>

          <div className="pt-2 pb-safe flex items-center gap-3">
            {editingLoan && onDelete && !confirmingDelete && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmingDelete(true)}
                className="min-h-[48px] px-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold text-sm flex items-center justify-center gap-1.5 hover:bg-rose-100 dark:hover:bg-rose-950/80 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            )}

            {editingLoan && confirmingDelete ? (
              <div className="w-full flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmingDelete(false)}
                  className="flex-1 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDelete}
                  className="flex-1 min-h-[48px] rounded-xl bg-rose-600 text-white font-semibold text-sm hover:bg-rose-700 cursor-pointer"
                >
                  {submitting ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[48px] rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white flex items-center justify-center gap-2 hover:bg-teal-800 disabled:opacity-60 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {submitting ? 'Saving...' : editingLoan ? 'Update Loan Entry' : 'Save Loan Entry'}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
