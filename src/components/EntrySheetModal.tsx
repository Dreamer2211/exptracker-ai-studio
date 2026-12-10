import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  Check,
  FileImage,
  Loader2,
  Repeat,
  Settings,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { evaluateEntryBudgetImpact } from '../services/budgetAlertService';
import { extractCustomTransferNote } from '../services/ledgerService';
import {
  DEFAULT_CATEGORIES,
  DIRECT_THIRD_PARTY_METHOD,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  type AttachmentRecord,
  type EntryInput,
  type LedgerEntry,
  type MonthlyConfig,
  type RecurringFrequency,
  type RecurringRuleInput,
  type TransactionType,
  type UserCategory,
} from '../types';
import { formatCurrency, getTodayISO } from '../utils/formatters';
import { compressImageToJpeg, type CompressedImageResult } from '../utils/imageCompression';

interface EntrySheetModalProps {
  isOpen: boolean;
  editingEntry: LedgerEntry | null;
  duplicateFrom?: LedgerEntry | null;
  suggestedTxCode?: string;
  defaultMonthKey: string;
  defaultPaymentMethod?: string;
  accountNames?: string[];
  categories: UserCategory[];
  attachments?: Record<string, AttachmentRecord>;
  entries?: LedgerEntry[];
  monthlyConfigs?: Record<string, MonthlyConfig>;
  budgetAlertsEnabled?: boolean;
  onClose: () => void;
  onOpenSettings?: () => void;
  onSave: (
    input: EntryInput,
    existingId?: string,
    newPhoto?: CompressedImageResult | null,
    removeAttachmentId?: string
  ) => Promise<void>;
  onCreateRecurring?: (input: RecurringRuleInput) => Promise<void>;
  onDelete?: (entry: LedgerEntry) => Promise<void>;
}

export const EntrySheetModal: React.FC<EntrySheetModalProps> = ({
  isOpen,
  editingEntry,
  duplicateFrom = null,
  suggestedTxCode = 'TX-001',
  defaultMonthKey,
  defaultPaymentMethod,
  accountNames,
  categories,
  attachments = {},
  entries = [],
  monthlyConfigs = {},
  budgetAlertsEnabled = true,
  onClose,
  onOpenSettings,
  onSave,
  onCreateRecurring,
  onDelete,
}) => {
  const [type, setType] = useState<TransactionType>('expense');
  const [txCode, setTxCode] = useState(suggestedTxCode);
  const [includeInShare, setIncludeInShare] = useState(true);
  const [amountStr, setAmountStr] = useState('');
  const [category, setCategory] = useState<string>('');
  const [customCategory, setCustomCategory] = useState('');
  const [subcategory, setSubcategory] = useState<string>('');
  const [customSubcategory, setCustomSubcategory] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [transferToAccount, setTransferToAccount] = useState<string>(PAYMENT_METHODS[1] || 'JazzCash / EasyPaisa');
  const [description, setDescription] = useState('');
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatTitle, setRepeatTitle] = useState('');
  const [repeatFrequency, setRepeatFrequency] = useState<RecurringFrequency>('monthly');
  const [repeatInterval, setRepeatInterval] = useState('1');
  const [repeatHorizon, setRepeatHorizon] = useState(6);
  const [pendingPhoto, setPendingPhoto] = useState<CompressedImageResult | null>(null);
  const [existingAttachmentId, setExistingAttachmentId] = useState('');
  const [removedAttachmentId, setRemovedAttachmentId] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  const effectiveCategories = useMemo(() => {
    if (type === 'transfer') return [];
    if (categories.length > 0) {
      return categories.filter((c) => c.type === type);
    }
    return DEFAULT_CATEGORIES.filter((c) => c.type === type).map((c, idx) => ({
      id: `default-${idx}`,
      ownerId: '',
      name: c.name,
      type: c.type,
      subcategories: c.subcategories,
      sortOrder: idx,
    }));
  }, [categories, type]);

  const activeCategoryObj = useMemo(() => {
    if (category === '__custom__' || type === 'transfer') return null;
    return effectiveCategories.find((c) => c.name === category) || null;
  }, [effectiveCategories, category, type]);

  const availableSubcategories = useMemo(
    () => activeCategoryObj?.subcategories || [],
    [activeCategoryObj]
  );

  const accountMethodOptions = useMemo(() => {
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
    if (editingEntry?.paymentMethod) pushUnique(editingEntry.paymentMethod);
    if (editingEntry?.transferToAccount) pushUnique(editingEntry.transferToAccount);
    if (duplicateFrom?.paymentMethod) pushUnique(duplicateFrom.paymentMethod);
    if (duplicateFrom?.transferToAccount) pushUnique(duplicateFrom.transferToAccount);
    if (defaultPaymentMethod) pushUnique(defaultPaymentMethod);
    return list;
  }, [accountNames, editingEntry, duplicateFrom, defaultPaymentMethod]);

  const methodOptions = useMemo(() => {
    const list = [...accountMethodOptions];
    const seen = new Set(list.map((m) => m.toLowerCase()));
    const pushIfNonStandard = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      if (clean.toLowerCase() === DIRECT_THIRD_PARTY_METHOD.toLowerCase()) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    pushIfNonStandard(editingEntry?.paymentMethod);
    pushIfNonStandard(duplicateFrom?.paymentMethod);
    pushIfNonStandard(defaultPaymentMethod);
    list.push(DIRECT_THIRD_PARTY_METHOD);
    return list;
  }, [accountMethodOptions, editingEntry, duplicateFrom, defaultPaymentMethod]);

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }

    const sessionKey = editingEntry
      ? `edit:${editingEntry.id}`
      : duplicateFrom
        ? `dup:${duplicateFrom.id}`
        : `new:${defaultMonthKey}:${defaultPaymentMethod || ''}`;

    if (initializedKeyRef.current === sessionKey) {
      return;
    }
    initializedKeyRef.current = sessionKey;

    setErrorMsg(null);
    setConfirmingDelete(false);
    setSubmitting(false);
    setRepeatEnabled(false);
    setRepeatTitle('');
    setRepeatFrequency('monthly');
    setRepeatInterval('1');
    setRepeatHorizon(6);
    setPendingPhoto(null);
    setRemovedAttachmentId('');

    const sourceEntry = editingEntry || duplicateFrom;
    if (sourceEntry) {
      setType(sourceEntry.type);
      setTxCode(
        editingEntry
          ? editingEntry.txCode || suggestedTxCode
          : suggestedTxCode
      );
      setIncludeInShare(sourceEntry.type === 'transfer' ? false : sourceEntry.includeInShare !== false);
      setAmountStr(String(sourceEntry.amount));

      if (sourceEntry.type === 'transfer') {
        setCategory('Transfer');
        setCustomCategory('');
        setSubcategory('');
        setCustomSubcategory('');
      } else {
        const matchedList =
          categories.length > 0
            ? categories.filter((c) => c.type === sourceEntry.type)
            : DEFAULT_CATEGORIES.filter((c) => c.type === sourceEntry.type);
        const matchedCat = matchedList.find((c) => c.name === sourceEntry.category);

        if (matchedCat) {
          setCategory(matchedCat.name);
          setCustomCategory('');
          const entrySub = (sourceEntry.subcategory || '').trim();
          if (!entrySub) {
            setSubcategory('');
            setCustomSubcategory('');
          } else if (matchedCat.subcategories.includes(entrySub)) {
            setSubcategory(entrySub);
            setCustomSubcategory('');
          } else {
            setSubcategory('__custom__');
            setCustomSubcategory(entrySub);
          }
        } else {
          setCategory('__custom__');
          setCustomCategory(sourceEntry.category);
          const entrySub = (sourceEntry.subcategory || '').trim();
          setSubcategory(entrySub ? '__custom__' : '');
          setCustomSubcategory(entrySub);
        }
      }

      if (editingEntry) {
        setDate(editingEntry.date);
        setExistingAttachmentId(editingEntry.attachmentId || '');
      } else {
        const today = getTodayISO();
        setDate(today.startsWith(defaultMonthKey) ? today : `${defaultMonthKey}-01`);
        setExistingAttachmentId('');
      }
      setPaymentMethod(sourceEntry.paymentMethod || accountMethodOptions[0] || PAYMENT_METHODS[0] || 'Cash');
      const safeFrom =
        accountMethodOptions.find(
          (m) => m.toLowerCase() === (sourceEntry.paymentMethod || '').trim().toLowerCase()
        ) ||
        accountMethodOptions[0] ||
        PAYMENT_METHODS[0] ||
        'Cash';
      const defaultDest =
        (sourceEntry.transferToAccount || '').trim() ||
        accountMethodOptions.find((m) => m.toLowerCase() !== safeFrom.toLowerCase()) ||
        accountMethodOptions[1] ||
        '';
      setTransferToAccount(defaultDest);
      setDescription(
        sourceEntry.type === 'transfer'
          ? extractCustomTransferNote(sourceEntry.description || '')
          : sourceEntry.description || ''
      );
    } else {
      const expenseDefaults =
        categories.length > 0
          ? categories.filter((c) => c.type === 'expense')
          : DEFAULT_CATEGORIES.filter((c) => c.type === 'expense');
      setType('expense');
      setTxCode(suggestedTxCode);
      setIncludeInShare(true);
      setAmountStr('');
      const firstCat = expenseDefaults[0];
      setCategory(firstCat?.name || '');
      setCustomCategory('');
      setSubcategory(firstCat?.subcategories?.[0] || '');
      setCustomSubcategory('');
      const today = getTodayISO();
      setDate(today.startsWith(defaultMonthKey) ? today : `${defaultMonthKey}-01`);
      const initialFrom = defaultPaymentMethod || accountMethodOptions[0] || PAYMENT_METHODS[0] || 'Cash';
      setPaymentMethod(initialFrom);
      const safeTransferFrom = isNonAccountPaymentMethod(initialFrom)
        ? accountMethodOptions[0] || PAYMENT_METHODS[0] || 'Cash'
        : initialFrom;
      const initialTo =
        accountMethodOptions.find((m) => m.toLowerCase() !== safeTransferFrom.toLowerCase()) ||
        accountMethodOptions[1] ||
        '';
      setTransferToAccount(initialTo);
      setDescription('');
      setExistingAttachmentId('');
    }
  }, [isOpen, editingEntry, duplicateFrom, suggestedTxCode, defaultMonthKey, defaultPaymentMethod, accountMethodOptions, categories]);

  const resolvedExpenseCategory =
    type === 'expense'
      ? (category === '__custom__' ? customCategory : category).trim()
      : '';
  const targetBudgetMonthKey =
    VALIDATION_LIMITS.DATE_PATTERN.test(date) ? date.slice(0, 7) : defaultMonthKey;
  const parsedTypedAmount = Number(amountStr);
  const liveBudgetImpact = useMemo(() => {
    if (!isOpen || !budgetAlertsEnabled || type !== 'expense') return null;
    if (!Number.isFinite(parsedTypedAmount) || parsedTypedAmount <= 0) return null;
    return evaluateEntryBudgetImpact({
      entries,
      monthlyConfig: monthlyConfigs[targetBudgetMonthKey],
      monthKey: targetBudgetMonthKey,
      category: resolvedExpenseCategory,
      newAmount: parsedTypedAmount,
      excludeEntryId: editingEntry?.id,
    });
  }, [
    isOpen,
    budgetAlertsEnabled,
    type,
    parsedTypedAmount,
    entries,
    monthlyConfigs,
    targetBudgetMonthKey,
    resolvedExpenseCategory,
    editingEntry?.id,
  ]);

  if (!isOpen) return null;

  const existingAttachment =
    existingAttachmentId && attachments[existingAttachmentId]
      ? attachments[existingAttachmentId]
      : null;

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setCompressing(true);
    try {
      const compressed = await compressImageToJpeg(file);
      setPendingPhoto(compressed);
      if (existingAttachmentId) {
        setRemovedAttachmentId(existingAttachmentId);
        setExistingAttachmentId('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to compress image.');
    } finally {
      setCompressing(false);
    }
  };

  const handleTypeSwitch = (nextType: TransactionType) => {
    setType(nextType);
    setErrorMsg(null);
    if (nextType === 'transfer') {
      setRepeatEnabled(false);
      setIncludeInShare(false);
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
    setIncludeInShare(true);
    const nextList =
      categories.length > 0
        ? categories.filter((c) => c.type === nextType)
        : DEFAULT_CATEGORIES.filter((c) => c.type === nextType);
    const first = nextList[0];
    setCategory(first?.name || '');
    setCustomCategory('');
    setSubcategory(first?.subcategories?.[0] || '');
    setCustomSubcategory('');
  };

  const handleSelectCategory = (catName: string) => {
    setCategory(catName);
    if (catName === '__custom__') {
      setSubcategory('');
      setCustomSubcategory('');
      return;
    }
    setCustomCategory('');
    const matched = effectiveCategories.find((c) => c.name === catName);
    setSubcategory(matched?.subcategories?.[0] || '');
    setCustomSubcategory('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = Number(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid amount greater than zero.');
      return;
    }
    if (parsedAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
      setErrorMsg(`Amount cannot exceed Rs. ${VALIDATION_LIMITS.AMOUNT_MAX.toLocaleString()}.`);
      return;
    }

    if (!VALIDATION_LIMITS.DATE_PATTERN.test(date)) {
      setErrorMsg('Please select a valid date.');
      return;
    }

    if (type === 'transfer') {
      const dest = transferToAccount.trim();
      if (!dest) {
        setErrorMsg('Please choose a destination account.');
        return;
      }
      if (dest.toLowerCase() === paymentMethod.trim().toLowerCase()) {
        setErrorMsg('From Account and To Account cannot be the same.');
        return;
      }

      setSubmitting(true);
      try {
        await onSave(
          {
            txCode: txCode.trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || suggestedTxCode,
            includeInShare: false,
            type: 'transfer',
            amount: parsedAmount,
            category: 'Transfer',
            subcategory: '',
            date,
            paymentMethod,
            transferToAccount: dest,
            attachmentId: existingAttachmentId || undefined,
            description: description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          },
          editingEntry?.id,
          pendingPhoto,
          removedAttachmentId || undefined
        );
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to save transfer.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const resolvedCategory = (category === '__custom__' ? customCategory : category)
      .trim()
      .slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
    if (!resolvedCategory) {
      setErrorMsg('Please choose or enter a category.');
      return;
    }

    const resolvedSubcategory = (
      subcategory === '__custom__' ? customSubcategory : subcategory
    )
      .trim()
      .slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);

    if (availableSubcategories.length > 0 && !resolvedSubcategory) {
      setErrorMsg(`Please select a subcategory for "${resolvedCategory}".`);
      return;
    }

    setSubmitting(true);
    try {
      if (!editingEntry && repeatEnabled && onCreateRecurring) {
        const parsedInterval = Math.max(
          1,
          Math.min(365, Math.floor(Number(repeatInterval) || 1))
        );
        const fallbackTitle = (
          repeatTitle.trim() ||
          description.trim() ||
          resolvedSubcategory ||
          resolvedCategory
        ).slice(0, VALIDATION_LIMITS.RECURRING_TITLE_MAX);
        await onCreateRecurring({
          title: fallbackTitle,
          type,
          amount: parsedAmount,
          category: resolvedCategory,
          subcategory: resolvedSubcategory,
          paymentMethod,
          description: description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          frequency: repeatFrequency,
          interval: parsedInterval,
          startDate: date,
          endDate: '',
          forecastMonths: repeatHorizon,
          includeInShare,
          active: true,
        });
      } else {
        await onSave(
          {
            txCode: txCode.trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || suggestedTxCode,
            includeInShare,
            type,
            amount: parsedAmount,
            category: resolvedCategory,
            subcategory: resolvedSubcategory,
            date,
            paymentMethod,
            attachmentId: existingAttachmentId || undefined,
            description: description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          },
          editingEntry?.id,
          pendingPhoto,
          removedAttachmentId || undefined
        );
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingEntry || !onDelete) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onDelete(editingEntry);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete entry.');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-modal-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="md:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2 id="entry-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {editingEntry
              ? 'Edit Transaction'
              : duplicateFrom
                ? 'Duplicate Transaction'
                : 'New Transaction'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close entry form"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {editingEntry && (editingEntry.recurringRuleId || editingEntry.id.startsWith('rec_')) && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800 px-3.5 py-2 text-xs text-teal-900 dark:text-teal-200 flex items-center gap-2">
              <Repeat className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>
                Auto-populated from a recurring schedule. Changes here affect only this occurrence.
              </span>
            </div>
          )}

          {/* Type 3-Way Segmented Toggle */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleTypeSwitch('expense')}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                type === 'expense'
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Expense</span>
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('income')}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                type === 'income'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Income</span>
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('transfer')}
              className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                type === 'transfer'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Transfer</span>
            </button>
          </div>

          {/* Amount (PKR) & Tx ID */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="entry-amount" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Amount (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400 pointer-events-none">
                  Rs.
                </span>
                <input
                  id="entry-amount"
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
                  className="w-full min-h-[50px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-11 pr-4 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-950 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="entry-txcode" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Tx ID
              </label>
              <input
                id="entry-txcode"
                type="text"
                maxLength={VALIDATION_LIMITS.CODE_MAX}
                value={txCode}
                onChange={(e) => setTxCode(e.target.value)}
                placeholder="TX-001"
                className="w-full min-h-[50px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 font-mono text-sm font-bold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Category Budget Alert Warning */}
          {liveBudgetImpact && (liveBudgetImpact.severity === 'exceeded' || liveBudgetImpact.severity === 'warning') && (
            <div
              role="status"
              className={`rounded-2xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
                liveBudgetImpact.severity === 'exceeded'
                  ? 'border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
              }`}
            >
              {liveBudgetImpact.severity === 'exceeded' ? (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-bold">
                  {liveBudgetImpact.severity === 'exceeded'
                    ? `100%+ Budget Limit Reached · ${liveBudgetImpact.category}`
                    : `80%+ Budget Warning · ${liveBudgetImpact.category}`}
                </p>
                <p className="mt-0.5 tabular-nums">
                  Brings monthly spend to{' '}
                  <span className="font-mono font-bold">
                    {formatCurrency(liveBudgetImpact.projectedSpent)}
                  </span>{' '}
                  ({liveBudgetImpact.projectedPct.toFixed(0)}% of{' '}
                  {formatCurrency(liveBudgetImpact.budget)} limit
                  {liveBudgetImpact.overBy > 0
                    ? ` · Over by ${formatCurrency(liveBudgetImpact.overBy)}`
                    : ` · ${formatCurrency(liveBudgetImpact.remaining)} left`}
                  ).
                </p>
              </div>
            </div>
          )}

          {type === 'transfer' ? (
            <div className="rounded-2xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-3.5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-900 dark:text-sky-300">
                <ArrowLeftRight className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>Self-Transfer (Neutral to Monthly Income &amp; Expense)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="entry-from-account" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    From Account
                  </label>
                  <select
                    id="entry-from-account"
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
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  >
                    {accountMethodOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="entry-to-account" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    To Account
                  </label>
                  <select
                    id="entry-to-account"
                    value={transferToAccount}
                    onChange={(e) => setTransferToAccount(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  >
                    {accountMethodOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="entry-transfer-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Transfer Date
                </label>
                <input
                  id="entry-transfer-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <>
              {/* Category Quick Selector */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="entry-category" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Category
                  </label>
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      <Settings className="w-3 h-3" />
                      <span>Manage in Settings</span>
                    </button>
                  )}
                </div>

                <select
                  id="entry-category"
                  value={category}
                  onChange={(e) => handleSelectCategory(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                >
                  {effectiveCategories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom Category...</option>
                </select>

                {category === '__custom__' && (
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.CATEGORY_MAX}
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Enter custom category name"
                    className="mt-2.5 w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  />
                )}
              </div>

              {/* Subcategory Dropdown */}
              <div>
                <label htmlFor="entry-subcategory" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Subcategory{' '}
                  {availableSubcategories.length > 0 ? (
                    <span className="text-rose-600">*</span>
                  ) : (
                    <span className="text-slate-400 font-normal">(optional)</span>
                  )}
                </label>

                {availableSubcategories.length > 0 ? (
                  <>
                    <select
                      id="entry-subcategory"
                      value={subcategory}
                      onChange={(e) => {
                        setSubcategory(e.target.value);
                        if (e.target.value !== '__custom__') setCustomSubcategory('');
                      }}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">Select subcategory...</option>
                      {availableSubcategories.map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
                        </option>
                      ))}
                      <option value="__custom__">+ Custom Subcategory...</option>
                    </select>

                    {subcategory === '__custom__' && (
                      <input
                        type="text"
                        maxLength={VALIDATION_LIMITS.SUBCATEGORY_MAX}
                        value={customSubcategory}
                        onChange={(e) => setCustomSubcategory(e.target.value)}
                        placeholder="Enter custom subcategory name"
                        className="mt-2.5 w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                      />
                    )}
                  </>
                ) : (
                  <input
                    id="entry-subcategory"
                    type="text"
                    maxLength={VALIDATION_LIMITS.SUBCATEGORY_MAX}
                    value={customSubcategory}
                    onChange={(e) => {
                      setSubcategory('__custom__');
                      setCustomSubcategory(e.target.value);
                    }}
                    placeholder="Optional subcategory (e.g., Campus Canteen)"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  />
                )}
              </div>

              {/* Date & Payment Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="entry-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Date
                  </label>
                  <input
                    id="entry-date"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="entry-method" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Payment Method
                  </label>
                  <select
                    id="entry-method"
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

              <p
                className={`text-[11px] leading-snug ${
                  isNonAccountPaymentMethod(paymentMethod)
                    ? 'font-semibold text-slate-700 dark:text-slate-200 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-2'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isNonAccountPaymentMethod(paymentMethod)
                  ? 'Paid directly — does not affect Cash or Bank balances (still counts toward category totals).'
                  : 'Need no Cash or Bank balance change? Select "Direct / Third-Party" in Payment Method.'}
              </p>
            </>
          )}

          {/* Notes / Description */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="entry-notes" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Description / Notes
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {description.length}/{VALIDATION_LIMITS.DESCRIPTION_MAX}
              </span>
            </div>
            <textarea
              id="entry-notes"
              rows={2}
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                type === 'transfer'
                  ? `Optional note (defaults to "Transferred from ${paymentMethod} to ${transferToAccount || 'Account'}")`
                  : 'Route, fare details, merchant, or invoice note...'
              }
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none resize-none"
            />
          </div>

          {/* Compressed Receipt Photo Attachment */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileImage className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Receipt Photo <span className="font-normal text-slate-400">(optional)</span>
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Compressed locally &amp; saved offline with your transaction
                  </p>
                </div>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={compressing}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
              >
                {compressing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-teal-600" />
                )}
                <span>{pendingPhoto || existingAttachment ? 'Replace Photo' : 'Attach Photo'}</span>
              </button>
            </div>

            {(pendingPhoto || existingAttachment) && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={pendingPhoto?.dataUrl || existingAttachment?.dataUrl}
                    alt="Receipt preview"
                    className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      Compressed Receipt JPEG
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      ~{Math.max(1, Math.round((pendingPhoto?.sizeBytes || existingAttachment?.sizeBytes || 0) / 1024))} KB · Offline Ready
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (existingAttachmentId) {
                      setRemovedAttachmentId(existingAttachmentId);
                      setExistingAttachmentId('');
                    }
                    setPendingPhoto(null);
                  }}
                  aria-label="Remove receipt photo"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Optional Make Recurring Toggle (for new non-transfer entries) */}
          {!editingEntry && type !== 'transfer' && onCreateRecurring && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 p-3.5 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Repeat className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">Repeat this transaction</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Auto-populate future months on a daily, weekly, or monthly schedule
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={repeatEnabled}
                  onChange={(e) => setRepeatEnabled(e.target.checked)}
                  className="w-5 h-5 accent-teal-700 rounded cursor-pointer shrink-0"
                />
              </label>

              {repeatEnabled && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-2.5">
                  <div>
                    <label htmlFor="entry-repeat-title" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Schedule Label <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      id="entry-repeat-title"
                      type="text"
                      maxLength={VALIDATION_LIMITS.RECURRING_TITLE_MAX}
                      value={repeatTitle}
                      onChange={(e) => setRepeatTitle(e.target.value)}
                      placeholder="e.g., Hostel Rent or Salary (defaults to category)"
                      className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="entry-repeat-freq" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Frequency
                      </label>
                      <select
                        id="entry-repeat-freq"
                        value={repeatFrequency}
                        onChange={(e) => setRepeatFrequency(e.target.value as RecurringFrequency)}
                        className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="entry-repeat-int" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Every
                      </label>
                      <input
                        id="entry-repeat-int"
                        type="number"
                        min={1}
                        max={365}
                        value={repeatInterval}
                        onChange={(e) => setRepeatInterval(e.target.value)}
                        className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono font-bold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="entry-repeat-hor" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Horizon
                      </label>
                      <select
                        id="entry-repeat-hor"
                        value={repeatHorizon}
                        onChange={(e) => setRepeatHorizon(Number(e.target.value))}
                        className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                      >
                        <option value={3}>3 Months</option>
                        <option value={6}>6 Months</option>
                        <option value={12}>12 Months</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Shared? Toggle (hidden for transfers) */}
          {type !== 'transfer' && (
            <label className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Include in Read-Only Share Link</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sets the Shared? column to Yes or No for Transactions sharing
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={includeInShare}
                onChange={(e) => setIncludeInShare(e.target.checked)}
                className="w-5 h-5 accent-teal-700 rounded cursor-pointer shrink-0"
              />
            </label>
          )}

          {/* Footer Actions */}
          <div className="pt-2 pb-safe flex items-center gap-3">
            {editingEntry && onDelete && !confirmingDelete && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmingDelete(true)}
                className="min-h-[48px] px-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold text-sm flex items-center justify-center gap-1.5 hover:bg-rose-100 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            )}

            {editingEntry && confirmingDelete ? (
              <div className="w-full flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmingDelete(false)}
                  className="flex-1 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm hover:bg-slate-50 cursor-pointer"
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
                disabled={submitting || compressing}
                className="flex-1 min-h-[48px] rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white flex items-center justify-center gap-2 hover:bg-teal-800 active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Saving...'
                    : editingEntry
                      ? 'Update Entry'
                      : repeatEnabled
                        ? 'Save Recurring Schedule'
                        : type === 'transfer'
                          ? 'Save Transfer'
                          : 'Save Entry'}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
