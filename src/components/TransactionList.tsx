import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Copy,
  CreditCard,
  FileImage,
  FileSpreadsheet,
  Pencil,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import {
  isNonAccountPaymentMethod,
  type AttachmentRecord,
  type LedgerEntry,
  type TransactionType,
} from '../types';
import { formatCurrency, formatDateHeading, formatSignedCurrency, getTodayISO } from '../utils/formatters';
import { AccountBrandLogo } from './AccountBrandLogo';

export interface TransactionFilterIntent {
  category: string;
  type?: 'all' | TransactionType;
  nonce: number;
}

type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

interface TransactionListProps {
  entries: LedgerEntry[];
  currency: string;
  readOnly?: boolean;
  initialCategoryFilter?: TransactionFilterIntent | null;
  attachments?: Record<string, AttachmentRecord>;
  onPreviewAttachment?: (attachment: AttachmentRecord, title: string) => void;
  onEdit?: (entry: LedgerEntry) => void;
  onDuplicate?: (entry: LedgerEntry) => void;
  onDelete?: (entry: LedgerEntry) => void;
  onExportExcel?: () => void;
  onAddFirst?: () => void;
}

export const TransactionList: React.FC<TransactionListProps> = ({
  entries,
  currency,
  readOnly = false,
  initialCategoryFilter = null,
  attachments = {},
  onPreviewAttachment,
  onEdit,
  onDuplicate,
  onDelete,
  onExportExcel,
  onAddFirst,
}) => {
  const { maskBalances } = useAppPreferences();
  const shouldMask = !readOnly && maskBalances;
  const fmt = (amount: number) => (shouldMask ? 'Rs. •••••' : formatCurrency(amount, currency));
  const fmtSigned = (amount: number, type: TransactionType) => {
    if (shouldMask) return 'Rs. •••••';
    if (type === 'transfer') return formatCurrency(amount, currency);
    return formatSignedCurrency(amount, type, currency);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [subcategoryFilter, setSubcategoryFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [sharedFilter, setSharedFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');

  useEffect(() => {
    if (!initialCategoryFilter) return;
    setSearchQuery('');
    setCategoryFilter(initialCategoryFilter.category || 'all');
    setSubcategoryFilter('all');
    if (initialCategoryFilter.type) {
      setTypeFilter(initialCategoryFilter.type);
    }
  }, [initialCategoryFilter?.nonce, initialCategoryFilter]);

  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) set.add(e.category);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [entries]);

  const uniqueSubcategories = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) continue;
      const sub = (e.subcategory || '').trim();
      if (sub) set.add(sub);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [entries, categoryFilter]);

  const uniqueMethods = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      const pm = e.paymentMethod.trim();
      if (pm && !map.has(pm.toLowerCase())) map.set(pm.toLowerCase(), pm);
      const dest = (e.transferToAccount || '').trim();
      if (dest && !map.has(dest.toLowerCase())) map.set(dest.toLowerCase(), dest);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [entries]);

  // Assign deterministic fallback TX-001 codes chronologically
  const entriesWithCode = useMemo(() => {
    const asc = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const codeMap = new Map<string, string>();
    asc.forEach((e, idx) => {
      codeMap.set(e.id, e.txCode && e.txCode.trim() ? e.txCode.trim() : `TX-${String(idx + 1).padStart(3, '0')}`);
    });
    return entries.map((e) => ({
      ...e,
      resolvedTxCode: codeMap.get(e.id) || 'TX-001',
    }));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = entriesWithCode.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (subcategoryFilter !== 'all' && (entry.subcategory || '').trim() !== subcategoryFilter)
        return false;
      if (methodFilter !== 'all') {
        const targetMethodKey = methodFilter.trim().toLowerCase();
        const fromKey = entry.paymentMethod.trim().toLowerCase();
        const toKey = (entry.transferToAccount || '').trim().toLowerCase();
        if (fromKey !== targetMethodKey && toKey !== targetMethodKey) {
          return false;
        }
      }
      const isShared = entry.includeInShare !== false;
      if (sharedFilter === 'yes' && !isShared) return false;
      if (sharedFilter === 'no' && isShared) return false;
      if (q) {
        const haystack =
          `${entry.resolvedTxCode} ${entry.category} ${entry.subcategory || ''} ${entry.paymentMethod} ${entry.transferToAccount || ''} ${entry.description}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'date_asc') {
        return a.date.localeCompare(b.date) || a.resolvedTxCode.localeCompare(b.resolvedTxCode);
      }
      if (sortBy === 'amount_desc') {
        return b.amount - a.amount || b.date.localeCompare(a.date);
      }
      if (sortBy === 'amount_asc') {
        return a.amount - b.amount || b.date.localeCompare(a.date);
      }
      return b.date.localeCompare(a.date) || b.resolvedTxCode.localeCompare(a.resolvedTxCode);
    });
  }, [
    entriesWithCode,
    searchQuery,
    typeFilter,
    categoryFilter,
    subcategoryFilter,
    methodFilter,
    sharedFilter,
    sortBy,
  ]);

  const filteredTotals = useMemo(() => {
    const income = filteredEntries
      .filter((e) => e.type === 'income' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    const expense = filteredEntries
      .filter((e) => e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    return { income, expense, net: income - expense };
  }, [filteredEntries]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    subcategoryFilter !== 'all' ||
    methodFilter !== 'all' ||
    sharedFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setSubcategoryFilter('all');
    setMethodFilter('all');
    setSharedFilter('all');
  };

  return (
    <section
      aria-label="Transactions"
      className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden min-w-0"
    >
      {/* Header & Quick Export */}
      <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Transactions</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Showing {filteredEntries.length} of {entries.length}{' '}
            {entries.length === 1 ? 'entry' : 'entries'} · Net{' '}
            {shouldMask
              ? 'Rs. •••••'
              : `${filteredTotals.net < 0 ? '-' : '+'}${formatCurrency(Math.abs(filteredTotals.net), currency)}`}
          </p>
        </div>

        {onExportExcel && entries.length > 0 && (
          <button
            type="button"
            onClick={onExportExcel}
            className="min-h-[40px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Export Excel (.xlsx)</span>
          </button>
        )}
      </div>

      {/* Filter Controls */}
      <div className="px-4 sm:px-6 py-3.5 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Tx ID, notes, category, subcategory, or account..."
              aria-label="Search transactions"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
            />
          </div>

          <div
            role="group"
            aria-label="Filter by transaction type"
            className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 shrink-0"
          >
            {(['all', 'income', 'expense', 'transfer'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all whitespace-nowrap cursor-pointer ${
                  typeFilter === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Category, Subcategory, Method & Shared Filters */}
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSubcategoryFilter('all');
            }}
            className="w-full sm:w-auto min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">All Categories</option>
            {uniqueCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {uniqueSubcategories.length > 0 && (
            <select
              aria-label="Filter by subcategory"
              value={subcategoryFilter}
              onChange={(e) => setSubcategoryFilter(e.target.value)}
              className="w-full sm:w-auto min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">All Subcategories</option>
              {uniqueSubcategories.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filter by payment method"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="w-full sm:w-auto min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">All Accounts / Methods</option>
            {uniqueMethods.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {!readOnly && (
            <select
              aria-label="Filter by shared visibility"
              value={sharedFilter}
              onChange={(e) => setSharedFilter(e.target.value as 'all' | 'yes' | 'no')}
              className="w-full sm:w-auto min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">Shared: All</option>
              <option value="yes">Shared: Yes</option>
              <option value="no">Shared: No</option>
            </select>
          )}

          <select
            aria-label="Sort transactions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="w-full sm:w-auto min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
          >
            <option value="date_desc">Sort: Newest Date</option>
            <option value="date_asc">Sort: Oldest Date</option>
            <option value="amount_desc">Sort: Highest Amount</option>
            <option value="amount_asc">Sort: Lowest Amount</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[38px] flex items-center justify-center sm:justify-start gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredEntries.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <CreditCard className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {entries.length === 0 ? 'No entries for this month' : 'No matching transactions'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto leading-relaxed">
            {entries.length === 0
              ? readOnly
                ? 'There are no recorded income or expense transactions in this month.'
                : 'Tap the + button to log an income, expense, or transfer transaction.'
              : 'Try adjusting your search keywords or clearing active filters.'}
          </p>
          {entries.length === 0 && !readOnly && onAddFirst && (
            <button
              type="button"
              onClick={onAddFirst}
              className="mt-4 min-h-[42px] inline-flex items-center justify-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
            >
              Add First Entry
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Workbook Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">Tx ID</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Subcategory</th>
                  <th className="py-3 px-3">Description / Notes</th>
                  <th className="py-3 px-3">Account / Method</th>
                  <th className="py-3 px-3">Shared?</th>
                  <th className="py-3 px-4 text-right">Amount (PKR)</th>
                  {!readOnly && <th className="py-3 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredEntries.map((entry) => {
                  const isIncome = entry.type === 'income';
                  const isTransfer = entry.type === 'transfer';
                  const isShared = entry.includeInShare !== false;
                  const isRecurring = Boolean(entry.recurringRuleId || entry.id.startsWith('rec_'));
                  const isFuture = entry.date > getTodayISO();
                  const attachment =
                    entry.attachmentId && attachments[entry.attachmentId]
                      ? attachments[entry.attachmentId]
                      : null;

                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{entry.resolvedTxCode}</span>
                          {isRecurring && (
                            <span title="Auto-populated recurring entry" className="text-teal-700 dark:text-teal-400">
                              <Repeat className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {attachment && onPreviewAttachment && (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewAttachment(attachment, `${entry.resolvedTxCode} · ${entry.category}`)
                              }
                              title="View receipt photo"
                              aria-label={`View receipt for ${entry.resolvedTxCode}`}
                              className="p-1 rounded text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 cursor-pointer"
                            >
                              <FileImage className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                        <span>{entry.date}</span>
                        {isFuture && (
                          <span className="block text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                            Scheduled
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold ${
                            isTransfer
                              ? 'px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/80 text-sky-700 dark:text-sky-300'
                              : isIncome
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {isTransfer ? (
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          ) : isIncome ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                          <span>{isTransfer ? 'Transfer' : isIncome ? 'Income' : 'Expense'}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {isTransfer ? 'Transfer' : entry.category}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {isTransfer
                          ? (entry.subcategory || '').trim() ||
                            `${entry.paymentMethod} → ${entry.transferToAccount || '—'}`
                          : (entry.subcategory || '').trim() || '—'}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 max-w-[240px] truncate">
                        {isTransfer
                          ? (entry.description || '').trim() ||
                            `Transferred from ${entry.paymentMethod} to ${entry.transferToAccount || 'Account'}`
                          : entry.description || '—'}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {isTransfer ? (
                          <span className="inline-flex items-center gap-1.5">
                            <AccountBrandLogo accountName={entry.paymentMethod} size={20} />
                            <span>{entry.paymentMethod}</span>
                            <span className="text-slate-400" aria-hidden="true">
                              →
                            </span>
                            {entry.transferToAccount && (
                              <AccountBrandLogo accountName={entry.transferToAccount} size={20} />
                            )}
                            <span>{entry.transferToAccount || '—'}</span>
                          </span>
                        ) : isNonAccountPaymentMethod(entry.paymentMethod) ? (
                          <span
                            title="Paid directly — does not affect Cash or Bank balances"
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                          >
                            {entry.paymentMethod}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <AccountBrandLogo accountName={entry.paymentMethod} size={20} />
                            <span>{entry.paymentMethod}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            isShared
                              ? 'text-teal-700 dark:text-teal-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {isShared ? 'Yes' : 'No'}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          isTransfer
                            ? 'text-slate-700 dark:text-slate-200'
                            : isIncome
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {fmtSigned(entry.amount, entry.type)}
                      </td>
                      {!readOnly && (
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            {onDuplicate && (
                              <button
                                type="button"
                                onClick={() => onDuplicate(entry)}
                                title={`Duplicate ${entry.resolvedTxCode}`}
                                aria-label={`Duplicate ${entry.resolvedTxCode}`}
                                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                            )}
                            {onEdit && (
                              <button
                                type="button"
                                onClick={() => onEdit(entry)}
                                title={`Edit ${entry.resolvedTxCode}`}
                                aria-label={`Edit ${entry.resolvedTxCode}`}
                                className="p-2 rounded-lg text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            {onDelete && (
                              <button
                                type="button"
                                onClick={() => onDelete(entry)}
                                title={`Delete ${entry.resolvedTxCode}`}
                                aria-label={`Delete ${entry.resolvedTxCode}`}
                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 dark:bg-slate-950/70 border-t-2 border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  <td colSpan={8} className="py-3 px-4 text-right">
                    Income: {fmt(filteredTotals.income)} · Expense: {fmt(filteredTotals.expense)} · Net
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums ${
                      filteredTotals.net >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {shouldMask
                      ? 'Rs. •••••'
                      : `${filteredTotals.net < 0 ? '-' : '+'}${formatCurrency(Math.abs(filteredTotals.net), currency)}`}
                  </td>
                  {!readOnly && <td />}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {filteredEntries.map((entry) => {
              const isIncome = entry.type === 'income';
              const isTransfer = entry.type === 'transfer';
              const sub = (entry.subcategory || '').trim();
              const catLabel = sub ? `${entry.category} · ${sub}` : entry.category;
              const isShared = entry.includeInShare !== false;
              const isRecurring = Boolean(entry.recurringRuleId || entry.id.startsWith('rec_'));
              const isFuture = entry.date > getTodayISO();
              const attachment =
                entry.attachmentId && attachments[entry.attachmentId]
                  ? attachments[entry.attachmentId]
                  : null;
              const displayTitle = isTransfer
                ? (entry.description || '').trim() ||
                  `Transferred from ${entry.paymentMethod} to ${entry.transferToAccount || 'Account'}`
                : entry.description || catLabel;

              return (
                <div key={entry.id} className="p-4 space-y-2 min-w-0">
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                          {entry.resolvedTxCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateHeading(entry.date)}</span>
                        {isRecurring && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 font-semibold">
                              <Repeat className="w-3 h-3" />
                              <span>{isFuture ? 'Scheduled' : 'Recurring'}</span>
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className={isShared ? 'text-teal-700 dark:text-teal-400' : 'text-slate-400'}>
                          {isShared ? 'Shared' : 'Private'}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                        {displayTitle}
                      </p>
                      {!isTransfer && isNonAccountPaymentMethod(entry.paymentMethod) ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          <span className="truncate">{catLabel}</span>
                          <span
                            title="Paid directly — does not affect Cash or Bank balances"
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                          >
                            {entry.paymentMethod}
                          </span>
                        </div>
                      ) : isTransfer ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5 min-w-0">
                          <span>Transfer ·</span>
                          <span className="inline-flex items-center gap-1 min-w-0">
                            <AccountBrandLogo accountName={entry.paymentMethod} size={20} />
                            <span className="truncate">{entry.paymentMethod}</span>
                          </span>
                          <span aria-hidden="true">→</span>
                          <span className="inline-flex items-center gap-1 min-w-0">
                            {entry.transferToAccount && (
                              <AccountBrandLogo accountName={entry.transferToAccount} size={20} />
                            )}
                            <span className="truncate">{entry.transferToAccount || '—'}</span>
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5 min-w-0">
                          <span className="truncate">{catLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <AccountBrandLogo accountName={entry.paymentMethod} size={20} />
                            <span className="truncate">{entry.paymentMethod}</span>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <p
                        className={`font-mono text-sm font-bold tabular-nums ${
                          isTransfer
                            ? 'text-slate-700 dark:text-slate-200'
                            : isIncome
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {fmtSigned(entry.amount, entry.type)}
                      </p>
                      {isTransfer ? (
                        <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/80 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          <ArrowLeftRight className="w-2.5 h-2.5" />
                          <span>Transfer</span>
                        </span>
                      ) : (
                        <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                          {isIncome ? 'Income' : 'Expense'}
                        </p>
                      )}
                    </div>
                  </div>

                  {(!readOnly || (attachment && onPreviewAttachment)) && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {attachment && onPreviewAttachment && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreviewAttachment(attachment, `${entry.resolvedTxCode} · ${entry.category}`)
                          }
                          className="min-h-[36px] px-3 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-xs font-semibold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileImage className="w-3.5 h-3.5" />
                          <span>Receipt</span>
                        </button>
                      )}
                      {!readOnly && onDuplicate && (
                        <button
                          type="button"
                          onClick={() => onDuplicate(entry)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Duplicate
                        </button>
                      )}
                      {!readOnly && onEdit && (
                        <button
                          type="button"
                          onClick={() => onEdit(entry)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                      {!readOnly && onDelete && (
                        <button
                          type="button"
                          onClick={() => onDelete(entry)}
                          className="min-h-[36px] px-3 rounded-lg border border-rose-200 dark:border-rose-900/70 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
};
