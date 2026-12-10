import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  Check,
  FileText,
  Loader2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import { evaluateEntryBudgetImpact } from '../services/budgetAlertService';
import {
  DEFAULT_CATEGORIES,
  DIRECT_THIRD_PARTY_METHOD,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  type EntryInput,
  type LedgerEntry,
  type MonthlyConfig,
  type QuickLogTemplate,
  type TransactionType,
  type UserCategory,
} from '../types';
import { formatCurrency, getTodayISO } from '../utils/formatters';
import { compressImageToJpeg, type CompressedImageResult } from '../utils/imageCompression';

interface QuickLogSheetProps {
  isOpen: boolean;
  initialType?: TransactionType;
  defaultMonthKey: string;
  accountNames: string[];
  categories: UserCategory[];
  suggestedTxCode: string;
  entries?: LedgerEntry[];
  monthlyConfigs?: Record<string, MonthlyConfig>;
  budgetAlertsEnabled?: boolean;
  onClose: () => void;
  onOpenFullForm: () => void;
  onSave: (input: EntryInput, newPhoto?: CompressedImageResult | null) => Promise<void>;
}

export const QuickLogSheet: React.FC<QuickLogSheetProps> = ({
  isOpen,
  initialType = 'expense',
  defaultMonthKey,
  accountNames,
  categories,
  suggestedTxCode,
  entries = [],
  monthlyConfigs = {},
  budgetAlertsEnabled = true,
  onClose,
  onOpenFullForm,
  onSave,
}) => {
  const { quickLogTemplates } = useAppPreferences();
  const [type, setType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [transferToAccount, setTransferToAccount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [pendingPhoto, setPendingPhoto] = useState<CompressedImageResult | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  const accountMethodOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...accountNames, ...PAYMENT_METHODS]) {
      const clean = (raw || '').trim();
      if (!clean || isNonAccountPaymentMethod(clean)) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(clean);
    }
    return list;
  }, [accountNames]);

  const methodOptions = useMemo(
    () => [...accountMethodOptions, DIRECT_THIRD_PARTY_METHOD],
    [accountMethodOptions]
  );

  const activeCategories = useMemo(() => {
    if (type === 'transfer') return [];
    if (categories.length > 0) {
      return categories.filter((c) => c.type === type);
    }
    return DEFAULT_CATEGORIES.filter((c) => c.type === type).map((c, idx) => ({
      id: `def-${idx}`,
      ownerId: '',
      name: c.name,
      type: c.type,
      subcategories: c.subcategories,
      sortOrder: idx,
    }));
  }, [categories, type]);

  useEffect(() => {
    if (!isOpen) return;
    const targetType: TransactionType =
      initialType === 'income' || initialType === 'transfer' ? initialType : 'expense';
    const defaultFrom = accountMethodOptions[0] || PAYMENT_METHODS[0] || 'Cash';
    const altTo =
      accountMethodOptions.find((m) => m.toLowerCase() !== defaultFrom.toLowerCase()) ||
      accountMethodOptions[1] ||
      '';

    setType(targetType);
    setAmountStr('');
    setPaymentMethod(defaultFrom);
    setTransferToAccount(altTo);

    if (targetType === 'transfer') {
      setCategory('Transfer');
      setSubcategory('');
    } else {
      const sourceCats = categories.length > 0 ? categories : DEFAULT_CATEGORIES;
      const firstMatch = sourceCats.find((c) => c.type === targetType);
      setCategory(
        firstMatch?.name || (targetType === 'income' ? 'Pocket Money' : 'University Travel')
      );
      setSubcategory(firstMatch?.subcategories?.[0] || '');
    }

    setDescription('');
    const today = getTodayISO();
    setDate(today.startsWith(defaultMonthKey) ? today : `${defaultMonthKey}-01`);
    setPendingPhoto(null);
    setErrorMsg(null);
    setSubmitting(false);
    setTimeout(() => amountInputRef.current?.focus(), 60);
  }, [isOpen, initialType, defaultMonthKey, categories, accountMethodOptions]);

  const parsedAmount = Number(amountStr);
  const targetMonthKey =
    VALIDATION_LIMITS.DATE_PATTERN.test(date) ? date.slice(0, 7) : defaultMonthKey;
  const liveBudgetImpact = useMemo(() => {
    if (!isOpen || !budgetAlertsEnabled || type !== 'expense') return null;
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return null;
    return evaluateEntryBudgetImpact({
      entries,
      monthlyConfig: monthlyConfigs[targetMonthKey],
      monthKey: targetMonthKey,
      category,
      newAmount: parsedAmount,
    });
  }, [isOpen, budgetAlertsEnabled, type, parsedAmount, entries, monthlyConfigs, targetMonthKey, category]);

  if (!isOpen) return null;

  const applyTemplate = (tpl: QuickLogTemplate) => {
    setErrorMsg(null);
    setType(tpl.type);
    if (tpl.type === 'transfer') {
      setCategory('Transfer');
      setSubcategory('');
      if (tpl.paymentMethod) setPaymentMethod(tpl.paymentMethod);
      if (tpl.transferToAccount) setTransferToAccount(tpl.transferToAccount);
    } else {
      setCategory(tpl.category);
      setSubcategory(tpl.subcategory || '');
      if (tpl.paymentMethod) setPaymentMethod(tpl.paymentMethod);
    }
    if (tpl.defaultAmount && tpl.defaultAmount > 0) {
      setAmountStr(String(tpl.defaultAmount));
    }
    setDescription(tpl.notes || tpl.label);
    amountInputRef.current?.focus();
  };

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    setErrorMsg(null);
    if (nextType === 'transfer') {
      setCategory('Transfer');
      setSubcategory('');
      const safeFrom =
        accountMethodOptions.find((m) => m.toLowerCase() === (paymentMethod || '').trim().toLowerCase()) ||
        accountMethodOptions[0] ||
        PAYMENT_METHODS[0] ||
        'Cash';
      if (safeFrom !== paymentMethod) {
        setPaymentMethod(safeFrom);
      }
      const hasValidDest =
        Boolean(transferToAccount) &&
        transferToAccount.trim().toLowerCase() !== safeFrom.toLowerCase() &&
        accountMethodOptions.some((m) => m.toLowerCase() === transferToAccount.trim().toLowerCase());
      if (!hasValidDest) {
        const alt = accountMethodOptions.find((m) => m.toLowerCase() !== safeFrom.toLowerCase()) || '';
        setTransferToAccount(alt);
      }
      return;
    }
    const list =
      categories.length > 0
        ? categories.filter((c) => c.type === nextType)
        : DEFAULT_CATEGORIES.filter((c) => c.type === nextType);
    setCategory(list[0]?.name || 'Other');
    setSubcategory(list[0]?.subcategories?.[0] || '');
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressing(true);
    setErrorMsg(null);
    try {
      const res = await compressImageToJpeg(file);
      setPendingPhoto(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to attach receipt image.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = Number(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter an amount greater than 0.');
      return;
    }

    if (type === 'transfer') {
      if (!transferToAccount || transferToAccount.toLowerCase() === paymentMethod.toLowerCase()) {
        setErrorMsg('Please choose a different destination account for this transfer.');
        return;
      }
    } else if (!category.trim()) {
      setErrorMsg('Please select a category.');
      return;
    }

    setSubmitting(true);
    try {
      await onSave(
        {
          txCode: suggestedTxCode,
          includeInShare: type !== 'transfer',
          type,
          amount: parsedAmount,
          category: type === 'transfer' ? 'Transfer' : category.trim(),
          subcategory:
            type === 'transfer'
              ? `${paymentMethod} → ${transferToAccount}`.slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX)
              : subcategory.trim(),
          date,
          paymentMethod,
          ...(type === 'transfer' ? { transferToAccount } : {}),
          description: description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
        },
        pendingPhoto
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save quick entry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Log Transaction"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="md:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Quick Log Entry
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullForm();
              }}
              className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Full Form</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quick log"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2 text-xs font-medium text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* 1-Tap Quick Chips */}
          {quickLogTemplates.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                1-Tap Student Shortcuts
              </p>
              <div className="flex flex-wrap gap-2">
                {quickLogTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-teal-600 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3-Mode Segmented Control */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleTypeChange('expense')}
              className={`min-h-[42px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'expense'
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Expense</span>
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('income')}
              className={`min-h-[42px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'income'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Income</span>
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('transfer')}
              className={`min-h-[42px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'transfer'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Transfer</span>
            </button>
          </div>

          {/* Large Amount Input */}
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-mono text-base font-bold text-slate-400">
              Rs.
            </span>
            <input
              ref={amountInputRef}
              type="number"
              inputMode="decimal"
              min="1"
              step="1"
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0"
              className="w-full min-h-[54px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-12 pr-4 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-950 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {liveBudgetImpact && (liveBudgetImpact.severity === 'exceeded' || liveBudgetImpact.severity === 'warning') && (
            <div
              role="status"
              className={`rounded-xl border px-3 py-2 flex items-start gap-2 text-xs ${
                liveBudgetImpact.severity === 'exceeded'
                  ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
              }`}
            >
              {liveBudgetImpact.severity === 'exceeded' ? (
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <span className="tabular-nums">
                {liveBudgetImpact.severity === 'exceeded' ? '100%+ Limit: ' : '80%+ Limit: '}
                <strong>{liveBudgetImpact.category}</strong> reaches{' '}
                <strong className="font-mono">{liveBudgetImpact.projectedPct.toFixed(0)}%</strong> of{' '}
                {formatCurrency(liveBudgetImpact.budget)}.
              </span>
            </div>
          )}

          {type === 'transfer' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  From Account
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => {
                    const nextFrom = e.target.value;
                    setPaymentMethod(nextFrom);
                    if (transferToAccount.toLowerCase() === nextFrom.toLowerCase()) {
                      const alt = accountMethodOptions.find(
                        (m) => m.toLowerCase() !== nextFrom.toLowerCase()
                      );
                      setTransferToAccount(alt || '');
                    }
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white"
                >
                  {accountMethodOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  To Account
                </label>
                <select
                  value={transferToAccount}
                  onChange={(e) => setTransferToAccount(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white"
                >
                  {accountMethodOptions
                    .filter((m) => m.toLowerCase() !== paymentMethod.toLowerCase())
                    .map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setCategory(nextCat);
                      const found = activeCategories.find((c) => c.name === nextCat);
                      setSubcategory(found?.subcategories?.[0] || '');
                    }}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Account / Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    {methodOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {isNonAccountPaymentMethod(paymentMethod) && (
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-1.5">
                  Paid directly — does not affect Cash or Bank balances
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Short Note
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note..."
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <button
              type="button"
              disabled={compressing}
              onClick={() => photoInputRef.current?.click()}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {compressing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4 text-teal-600" />
              )}
              <span>{pendingPhoto ? 'Receipt Attached' : 'Receipt Photo'}</span>
            </button>

            {pendingPhoto && (
              <div className="flex items-center gap-1.5">
                <img
                  src={pendingPhoto.dataUrl}
                  alt="Attached receipt"
                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                />
                <button
                  type="button"
                  onClick={() => setPendingPhoto(null)}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center text-rose-600 cursor-pointer"
                  aria-label="Remove receipt photo"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || compressing}
              className="flex-1 min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{submitting ? 'Saving...' : 'Save Now'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
