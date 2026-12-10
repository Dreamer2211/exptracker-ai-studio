import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, Info, Trash2, X } from 'lucide-react';
import {
  DEFAULT_CATEGORIES,
  DIRECT_THIRD_PARTY_METHOD,
  LOAN_PURPOSE_SUGGESTIONS,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  type LoanEntryType,
  type UserCategory,
  type WaqasLoanCompanionExpense,
  type WaqasLoanEntry,
  type WaqasLoanInput,
} from '../types';
import { getTodayISO } from '../utils/formatters';

interface WaqasLoanModalProps {
  isOpen: boolean;
  editingLoan: WaqasLoanEntry | null;
  suggestedCode: string;
  accountNames?: string[];
  categories?: UserCategory[];
  defaultPaymentMethod?: string;
  onClose: () => void;
  onSave: (
    input: WaqasLoanInput,
    existingId?: string,
    companionExpense?: WaqasLoanCompanionExpense | null
  ) => Promise<void>;
  onDelete?: (loan: WaqasLoanEntry) => Promise<void>;
}

export const WaqasLoanModal: React.FC<WaqasLoanModalProps> = ({
  isOpen,
  editingLoan,
  suggestedCode,
  accountNames,
  categories,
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
  const [logMatchingExpense, setLogMatchingExpense] = useState(false);
  const [expenseCategory, setExpenseCategory] = useState<string>('Utilities & Bills');
  const [expenseSubcategory, setExpenseSubcategory] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const expenseCategories = useMemo(() => {
    const custom = (categories || [])
      .filter((c) => c.type === 'expense')
      .map((c) => ({ name: c.name, subcategories: c.subcategories || [] }));
    if (custom.length > 0) return custom;
    return DEFAULT_CATEGORIES.filter((c) => c.type === 'expense').map((c) => ({
      name: c.name,
      subcategories: c.subcategories || [],
    }));
  }, [categories]);

  const guessExpenseSelection = useCallback(
    (purposeText: string, notesText: string): { category: string; subcategory: string } => {
      const hay = `${purposeText} ${notesText}`.toLowerCase();
      const findCat = (matchers: string[]) =>
        expenseCategories.find((c) => {
          const lower = c.name.toLowerCase();
          return matchers.some((m) => lower.includes(m));
        });

      let chosen =
        (/\b(internet|wifi|wi-fi|jazz|zong|telenor|ufone|package|data|load|recharge|bill|electric|wapda|iesco|gas|water|utility|utilities)\b/.test(
          hay
        ) &&
          findCat(['util', 'bill'])) ||
        (/\b(food|canteen|tea|chai|snack|lunch|dinner|breakfast|meal|mess|restaurant)\b/.test(
          hay
        ) &&
          findCat(['food', 'dining'])) ||
        (/\b(bus|van|travel|fuel|petrol|rickshaw|indrive|bykea|fare|shuttle)\b/.test(hay) &&
          findCat(['travel', 'transport'])) ||
        (/\b(fee|tuition|challan|book|stationery|photocopy|exam|university|uni)\b/.test(hay) &&
          findCat(['education'])) ||
        (/\b(rent|hostel|room|maintenance)\b/.test(hay) && findCat(['housing', 'rent'])) ||
        findCat(['other']) ||
        expenseCategories[0];

      if (!chosen) {
        return { category: 'Other', subcategory: '' };
      }

      const subs = chosen.subcategories || [];
      let sub = subs[0] || '';
      if (/internet|wifi|wi-fi|broadband|fiber/.test(hay)) {
        sub =
          subs.find((s) => /internet|wi-fi|wifi/.test(s.toLowerCase())) ||
          subs.find((s) => /mobile|data/.test(s.toLowerCase())) ||
          sub;
      } else if (/jazz|zong|telenor|ufone|mobile|load|data|package/.test(hay)) {
        sub =
          subs.find((s) => /mobile|load|data/.test(s.toLowerCase())) ||
          subs.find((s) => /internet|wi-fi|wifi/.test(s.toLowerCase())) ||
          sub;
      }
      return { category: chosen.name, subcategory: sub };
    },
    [expenseCategories]
  );

  const methodOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean || isNonAccountPaymentMethod(clean)) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const acc of accountNames || []) pushUnique(acc);
    for (const m of PAYMENT_METHODS) pushUnique(m);
    if (editingLoan?.paymentMethod && !isNonAccountPaymentMethod(editingLoan.paymentMethod)) {
      pushUnique(editingLoan.paymentMethod);
    }
    if (defaultPaymentMethod && !isNonAccountPaymentMethod(defaultPaymentMethod)) {
      pushUnique(defaultPaymentMethod);
    }
    if (
      editingLoan?.paymentMethod &&
      isNonAccountPaymentMethod(editingLoan.paymentMethod) &&
      editingLoan.paymentMethod.trim().toLowerCase() !== DIRECT_THIRD_PARTY_METHOD.toLowerCase()
    ) {
      list.push(editingLoan.paymentMethod.trim());
    }
    list.push(DIRECT_THIRD_PARTY_METHOD);
    return list;
  }, [accountNames, editingLoan, defaultPaymentMethod]);

  const activeExpenseSubcategories = useMemo(() => {
    const match = expenseCategories.find((c) => c.name === expenseCategory);
    return match?.subcategories || [];
  }, [expenseCategories, expenseCategory]);

  const initializedKeyRef = useRef<string | null>(null);
  const expenseCatTouchedRef = useRef(false);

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
    expenseCatTouchedRef.current = false;

    setErrorMsg(null);
    setConfirmingDelete(false);
    setSubmitting(false);
    setLogMatchingExpense(false);

    if (editingLoan) {
      setEntryType(editingLoan.entryType);
      setLoanCode(editingLoan.loanCode || suggestedCode);
      setAmountStr(String(editingLoan.amount));
      setPurpose(editingLoan.purpose);
      setDate(editingLoan.date);
      setPaymentMethod(editingLoan.paymentMethod);
      setDescription(editingLoan.description || '');
      const guessed = guessExpenseSelection(editingLoan.purpose, editingLoan.description || '');
      setExpenseCategory(guessed.category);
      setExpenseSubcategory(guessed.subcategory);
    } else {
      const initialPurpose = LOAN_PURPOSE_SUGGESTIONS[0];
      setEntryType('repayment');
      setLoanCode(suggestedCode);
      setAmountStr('');
      setPurpose(initialPurpose);
      setDate(getTodayISO());
      setPaymentMethod(defaultPaymentMethod || methodOptions[0] || PAYMENT_METHODS[0]);
      setDescription('');
      const guessed = guessExpenseSelection(initialPurpose, '');
      setExpenseCategory(guessed.category);
      setExpenseSubcategory(guessed.subcategory);
    }
  }, [
    isOpen,
    editingLoan,
    suggestedCode,
    defaultPaymentMethod,
    methodOptions,
    guessExpenseSelection,
  ]);

  useEffect(() => {
    if (!isOpen || editingLoan || expenseCatTouchedRef.current) return;
    const guessed = guessExpenseSelection(purpose, description);
    setExpenseCategory(guessed.category);
    setExpenseSubcategory(guessed.subcategory);
  }, [isOpen, editingLoan, purpose, description, guessExpenseSelection]);

  if (!isOpen) return null;

  const isDirectPayment = isNonAccountPaymentMethod(paymentMethod);
  const showCompanionExpenseOption =
    !editingLoan && entryType === 'repayment' && isDirectPayment;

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

    const companionPayload: WaqasLoanCompanionExpense | null =
      showCompanionExpenseOption && logMatchingExpense && expenseCategory.trim()
        ? {
            category: expenseCategory.trim(),
            subcategory: expenseSubcategory.trim(),
          }
        : null;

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
        editingLoan?.id,
        companionPayload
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

          {isDirectPayment && (
            <div className="flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
              <Info className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
              <span>
                <strong>Direct / Third-Party:</strong> Paid directly — does not affect Cash or Bank balances (still updates the Waqas Loan balance).
              </span>
            </div>
          )}

          {showCompanionExpenseOption && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logMatchingExpense}
                  onChange={(e) => setLogMatchingExpense(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                />
                <div className="text-xs leading-snug">
                  <span className="font-bold text-slate-900 dark:text-white block">
                    Also log matching expense in Transactions (No account impact)
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Adds a matching expense under {expenseCategory} using Direct / Third-Party without changing Cash or Bank balances.
                  </span>
                </div>
              </label>

              {logMatchingExpense && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-200/70 dark:border-slate-700">
                  <div>
                    <label
                      htmlFor="loan-companion-cat"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Transaction Category
                    </label>
                    <select
                      id="loan-companion-cat"
                      value={expenseCategory}
                      onChange={(e) => {
                        expenseCatTouchedRef.current = true;
                        const nextCat = e.target.value;
                        setExpenseCategory(nextCat);
                        const found = expenseCategories.find((c) => c.name === nextCat);
                        setExpenseSubcategory(found?.subcategories[0] || '');
                      }}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                    >
                      {expenseCategories.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="loan-companion-sub"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Subcategory
                    </label>
                    {activeExpenseSubcategories.length > 0 ? (
                      <select
                        id="loan-companion-sub"
                        value={expenseSubcategory}
                        onChange={(e) => {
                          expenseCatTouchedRef.current = true;
                          setExpenseSubcategory(e.target.value);
                        }}
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                      >
                        <option value="">None</option>
                        {activeExpenseSubcategories.map((sub) => (
                          <option key={sub} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="loan-companion-sub"
                        type="text"
                        maxLength={VALIDATION_LIMITS.SUBCATEGORY_MAX}
                        value={expenseSubcategory}
                        onChange={(e) => {
                          expenseCatTouchedRef.current = true;
                          setExpenseSubcategory(e.target.value);
                        }}
                        placeholder="Optional subcategory"
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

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
