import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Check, Repeat, Share2, Trash2, X } from 'lucide-react';
import { generateOccurrenceDatesForRule, getRuleHorizonEndDate } from '../services/ledgerService';
import {
  DEFAULT_CATEGORIES,
  DIRECT_THIRD_PARTY_METHOD,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  type CategoryType,
  type RecurringFrequency,
  type RecurringRule,
  type RecurringRuleInput,
  type UserCategory,
} from '../types';
import { getTodayISO } from '../utils/formatters';

interface RecurringRuleModalProps {
  isOpen: boolean;
  editingRule: RecurringRule | null;
  defaultMonthKey: string;
  accountNames?: string[];
  categories: UserCategory[];
  onClose: () => void;
  onSave: (input: RecurringRuleInput, existingRule?: RecurringRule) => Promise<void>;
  onDelete?: (rule: RecurringRule, deleteFutureEntries: boolean) => Promise<void>;
}

const FREQUENCY_OPTIONS: Array<{ id: RecurringFrequency; label: string; unit: string }> = [
  { id: 'daily', label: 'Daily', unit: 'day(s)' },
  { id: 'weekly', label: 'Weekly', unit: 'week(s)' },
  { id: 'monthly', label: 'Monthly', unit: 'month(s)' },
];

export const RecurringRuleModal: React.FC<RecurringRuleModalProps> = ({
  isOpen,
  editingRule,
  defaultMonthKey,
  accountNames,
  categories,
  onClose,
  onSave,
  onDelete,
}) => {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CategoryType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [customSubcategory, setCustomSubcategory] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [intervalStr, setIntervalStr] = useState('1');
  const [startDate, setStartDate] = useState(getTodayISO());
  const [endDate, setEndDate] = useState('');
  const [forecastMonths, setForecastMonths] = useState(6);
  const [description, setDescription] = useState('');
  const [includeInShare, setIncludeInShare] = useState(true);
  const [active, setActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveCategories = useMemo(() => {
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
    if (category === '__custom__') return null;
    return effectiveCategories.find((c) => c.name === category) || null;
  }, [effectiveCategories, category]);

  const availableSubcategories = useMemo(
    () => activeCategoryObj?.subcategories || [],
    [activeCategoryObj]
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
    if (editingRule?.paymentMethod) pushUnique(editingRule.paymentMethod);
    if (
      editingRule?.paymentMethod &&
      isNonAccountPaymentMethod(editingRule.paymentMethod) &&
      editingRule.paymentMethod.trim().toLowerCase() !== DIRECT_THIRD_PARTY_METHOD.toLowerCase()
    ) {
      list.push(editingRule.paymentMethod.trim());
    }
    list.push(DIRECT_THIRD_PARTY_METHOD);
    return list;
  }, [accountNames, editingRule]);

  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }

    const sessionKey = editingRule ? `edit:${editingRule.id}` : `new:${defaultMonthKey}`;
    if (initializedKeyRef.current === sessionKey) return;
    initializedKeyRef.current = sessionKey;

    setErrorMsg(null);
    setConfirmingDelete(false);
    setSubmitting(false);

    if (editingRule) {
      setTitle(editingRule.title);
      setType(editingRule.type);
      setAmountStr(String(editingRule.amount));
      const matchedList =
        categories.length > 0
          ? categories.filter((c) => c.type === editingRule.type)
          : DEFAULT_CATEGORIES.filter((c) => c.type === editingRule.type);
      const matchedCat = matchedList.find((c) => c.name === editingRule.category);

      if (matchedCat) {
        setCategory(matchedCat.name);
        setCustomCategory('');
        const sub = (editingRule.subcategory || '').trim();
        if (!sub) {
          setSubcategory('');
          setCustomSubcategory('');
        } else if (matchedCat.subcategories.includes(sub)) {
          setSubcategory(sub);
          setCustomSubcategory('');
        } else {
          setSubcategory('__custom__');
          setCustomSubcategory(sub);
        }
      } else {
        setCategory('__custom__');
        setCustomCategory(editingRule.category);
        const sub = (editingRule.subcategory || '').trim();
        setSubcategory(sub ? '__custom__' : '');
        setCustomSubcategory(sub);
      }

      setPaymentMethod(editingRule.paymentMethod);
      setFrequency(editingRule.frequency);
      setIntervalStr(String(editingRule.interval || 1));
      setStartDate(editingRule.startDate);
      setEndDate(editingRule.endDate || '');
      setForecastMonths(editingRule.forecastMonths || 6);
      setDescription(editingRule.description || '');
      setIncludeInShare(editingRule.includeInShare !== false);
      setActive(editingRule.active !== false);
    } else {
      const expenseDefaults =
        categories.length > 0
          ? categories.filter((c) => c.type === 'expense')
          : DEFAULT_CATEGORIES.filter((c) => c.type === 'expense');
      const firstCat = expenseDefaults[0];

      setTitle('');
      setType('expense');
      setAmountStr('');
      setCategory(firstCat?.name || '');
      setCustomCategory('');
      setSubcategory(firstCat?.subcategories?.[0] || '');
      setCustomSubcategory('');
      setPaymentMethod(methodOptions[0] || PAYMENT_METHODS[0]);
      setFrequency('monthly');
      setIntervalStr('1');
      const today = getTodayISO();
      setStartDate(today.startsWith(defaultMonthKey) ? today : `${defaultMonthKey}-01`);
      setEndDate('');
      setForecastMonths(6);
      setDescription('');
      setIncludeInShare(true);
      setActive(true);
    }
  }, [isOpen, editingRule, defaultMonthKey, categories, methodOptions]);

  const previewDates = useMemo(() => {
    if (!VALIDATION_LIMITS.DATE_PATTERN.test(startDate)) return null;
    const parsedInterval = Math.max(1, Math.min(365, Math.floor(Number(intervalStr) || 1)));
    const horizonEnd = getRuleHorizonEndDate({ forecastMonths });
    const allDates = generateOccurrenceDatesForRule(
      {
        frequency,
        interval: parsedInterval,
        startDate,
        endDate: VALIDATION_LIMITS.DATE_PATTERN.test(endDate) ? endDate : '',
      },
      horizonEnd,
      450
    );
    return {
      totalCount: allDates.length,
      upcoming: allDates.slice(0, 4),
    };
  }, [startDate, endDate, frequency, intervalStr, forecastMonths]);

  if (!isOpen) return null;

  const handleTypeSwitch = (nextType: CategoryType) => {
    setType(nextType);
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

    const cleanTitle = title.trim().slice(0, VALIDATION_LIMITS.RECURRING_TITLE_MAX);
    if (!cleanTitle) {
      setErrorMsg('Please enter a schedule title (e.g., Hostel Rent or Monthly Salary).');
      return;
    }

    const parsedAmount = Number(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid amount greater than zero.');
      return;
    }
    if (parsedAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
      setErrorMsg(`Amount cannot exceed Rs. ${VALIDATION_LIMITS.AMOUNT_MAX.toLocaleString()}.`);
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

    const parsedInterval = Math.floor(Number(intervalStr) || 0);
    if (
      !Number.isFinite(parsedInterval) ||
      parsedInterval < VALIDATION_LIMITS.MIN_INTERVAL ||
      parsedInterval > VALIDATION_LIMITS.MAX_INTERVAL
    ) {
      setErrorMsg('Repeat interval must be between 1 and 365.');
      return;
    }

    if (!VALIDATION_LIMITS.DATE_PATTERN.test(startDate)) {
      setErrorMsg('Please select a valid start date.');
      return;
    }

    if (endDate && !VALIDATION_LIMITS.DATE_PATTERN.test(endDate)) {
      setErrorMsg('Please enter a valid end date or leave it blank.');
      return;
    }
    if (endDate && endDate < startDate) {
      setErrorMsg('End date cannot be earlier than start date.');
      return;
    }

    setSubmitting(true);
    try {
      await onSave(
        {
          title: cleanTitle,
          type,
          amount: parsedAmount,
          category: resolvedCategory,
          subcategory: resolvedSubcategory,
          paymentMethod,
          description: description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          frequency,
          interval: parsedInterval,
          startDate,
          endDate: endDate.trim(),
          forecastMonths,
          includeInShare,
          active,
        },
        editingRule || undefined
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save recurring rule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (deleteFutureEntries: boolean) => {
    if (!editingRule || !onDelete) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onDelete(editingRule, deleteFutureEntries);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete recurring rule.');
      setSubmitting(false);
    }
  };

  const freqUnit = FREQUENCY_OPTIONS.find((f) => f.id === frequency)?.unit || 'month(s)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="recurring-modal-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="md:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Repeat className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
            <h2 id="recurring-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
              {editingRule ? 'Edit Recurring Schedule' : 'New Recurring Transaction'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recurring form"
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

          {/* Type Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleTypeSwitch('expense')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                type === 'expense'
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Recurring Expense</span>
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('income')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                type === 'income'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Recurring Income</span>
            </button>
          </div>

          {/* Title & Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div className="sm:col-span-3">
              <label htmlFor="rec-title" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Schedule Title
              </label>
              <input
                id="rec-title"
                type="text"
                required
                autoFocus
                maxLength={VALIDATION_LIMITS.RECURRING_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={type === 'income' ? 'e.g., Monthly Salary' : 'e.g., Hostel Rent'}
                className="w-full min-h-[48px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="rec-amount" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Amount (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-400 pointer-events-none">
                  Rs.
                </span>
                <input
                  id="rec-amount"
                  type="number"
                  inputMode="decimal"
                  step="1"
                  min="1"
                  max={VALIDATION_LIMITS.AMOUNT_MAX}
                  required
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[48px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-3 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Frequency & Interval */}
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3">
            <div>
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Repeat Frequency
              </span>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900">
                {FREQUENCY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFrequency(opt.id)}
                    className={`min-h-[36px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      frequency === opt.id
                        ? 'bg-white dark:bg-slate-800 text-teal-800 dark:text-teal-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rec-interval" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Repeat Every
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="rec-interval"
                    type="number"
                    min={1}
                    max={365}
                    value={intervalStr}
                    onChange={(e) => setIntervalStr(e.target.value)}
                    className="w-20 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-center font-mono text-sm font-bold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  />
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{freqUnit}</span>
                </div>
              </div>

              <div>
                <label htmlFor="rec-horizon" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Auto-Populate Horizon
                </label>
                <select
                  id="rec-horizon"
                  value={forecastMonths}
                  onChange={(e) => setForecastMonths(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                >
                  <option value={1}>Current month only (1 mo)</option>
                  <option value={3}>Next 3 months</option>
                  <option value={6}>Next 6 months (Recommended)</option>
                  <option value={12}>Next 12 months</option>
                </select>
              </div>
            </div>

            {/* Start & End Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rec-start" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Start Date
                </label>
                <input
                  id="rec-start"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="rec-end" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    End Date <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  {endDate && (
                    <button
                      type="button"
                      onClick={() => setEndDate('')}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  id="rec-end"
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Schedule Preview */}
            {previewDates && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <CalendarClock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    {previewDates.totalCount}{' '}
                    {previewDates.totalCount === 1 ? 'occurrence' : 'occurrences'} in horizon
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
                    {previewDates.upcoming.length > 0
                      ? `Dates: ${previewDates.upcoming.join(' · ')}${previewDates.totalCount > 4 ? ' ...' : ''}`
                      : 'No dates within selected range'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Category & Subcategory */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="rec-category" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                id="rec-category"
                value={category}
                onChange={(e) => handleSelectCategory(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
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
                  placeholder="Custom category name"
                  className="mt-2 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
              )}
            </div>

            <div>
              <label htmlFor="rec-sub" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Subcategory {availableSubcategories.length > 0 ? <span className="text-rose-600">*</span> : <span className="text-slate-400 font-normal">(optional)</span>}
              </label>
              {availableSubcategories.length > 0 ? (
                <>
                  <select
                    id="rec-sub"
                    value={subcategory}
                    onChange={(e) => {
                      setSubcategory(e.target.value);
                      if (e.target.value !== '__custom__') setCustomSubcategory('');
                    }}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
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
                      placeholder="Custom subcategory"
                      className="mt-2 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                    />
                  )}
                </>
              ) : (
                <input
                  id="rec-sub"
                  type="text"
                  maxLength={VALIDATION_LIMITS.SUBCATEGORY_MAX}
                  value={customSubcategory}
                  onChange={(e) => {
                    setSubcategory('__custom__');
                    setCustomSubcategory(e.target.value);
                  }}
                  placeholder="Optional subcategory"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* Payment Method & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="rec-method" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Account / Payment Method
              </label>
              <select
                id="rec-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              >
                {methodOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rec-notes" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Notes <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="rec-notes"
                type="text"
                maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Note copied to generated entries"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2">
            <label className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <Repeat className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Active Schedule</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Automatically populate missing future occurrences
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="w-5 h-5 accent-teal-700 rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Include in Read-Only Share Link</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Mirror generated occurrences to active transaction share links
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
          </div>

          {/* Footer Actions */}
          <div className="pt-2 pb-safe flex flex-wrap items-center gap-2.5">
            {editingRule && onDelete && !confirmingDelete && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmingDelete(true)}
                className="min-h-[46px] px-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold text-sm flex items-center justify-center gap-1.5 hover:bg-rose-100 dark:hover:bg-rose-950/80 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            )}

            {editingRule && confirmingDelete ? (
              <div className="w-full space-y-2 rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/50 p-3">
                <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                  Delete &ldquo;{editingRule.title}&rdquo;?
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmingDelete(false)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDelete(false)}
                    className="min-h-[38px] px-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950 cursor-pointer"
                  >
                    Rule Only
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDelete(true)}
                    className="min-h-[38px] px-3 rounded-xl bg-rose-600 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
                  >
                    Rule &amp; Future Entries
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[46px] rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white flex items-center justify-center gap-2 hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Saving & Populating...'
                    : editingRule
                      ? 'Update Schedule'
                      : 'Create & Populate Schedule'}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
