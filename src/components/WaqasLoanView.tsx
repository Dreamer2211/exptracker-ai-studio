import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import { computeWaqasLoanLedger } from '../services/ledgerService';
import {
  isNonAccountPaymentMethod,
  type LoanEntryType,
  type WaqasLoanEntry,
} from '../types';
import { formatCurrency, formatDateHeading } from '../utils/formatters';

interface WaqasLoanViewProps {
  loans: WaqasLoanEntry[];
  currency: string;
  readOnly?: boolean;
  onAddNew?: () => void;
  onEdit?: (loan: WaqasLoanEntry) => void;
  onDelete?: (loan: WaqasLoanEntry) => Promise<void>;
  onExportExcel?: () => void;
}

export const WaqasLoanView: React.FC<WaqasLoanViewProps> = ({
  loans,
  currency,
  readOnly = false,
  onAddNew,
  onEdit,
  onDelete,
  onExportExcel,
}) => {
  const { maskBalances } = useAppPreferences();
  const isMasked = !readOnly && maskBalances;
  const displayAmount = (val: number) => (isMasked ? 'Rs. •••••' : formatCurrency(val, currency));

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | LoanEntryType>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const ledger = useMemo(() => computeWaqasLoanLedger(loans), [loans]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ledger.rowsNewestFirst.filter((row) => {
      if (typeFilter !== 'all' && row.entryType !== typeFilter) return false;
      if (q) {
        const hay =
          `${row.loanCode} ${row.purpose} ${row.description} ${row.paymentMethod} ${row.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ledger.rowsNewestFirst, searchQuery, typeFilter]);

  const handleConfirmDelete = async (loan: WaqasLoanEntry) => {
    if (!onDelete) return;
    setDeletingId(loan.id);
    setDeleteError(null);
    try {
      await onDelete(loan);
      setConfirmDeleteId(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete loan entry.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Top KPI Cards */}
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 p-4 sm:p-6 text-white shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-200/90">
              <HandCoins className="w-4 h-4 shrink-0" />
              <span className="truncate">Waqas Loan · Outstanding Balance</span>
            </div>
            <p className="font-display text-2xl min-[380px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5 break-words">
              {isMasked ? 'Rs. •••••' : `${ledger.outstandingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(ledger.outstandingBalance), currency)}`}
            </p>
            <p className="text-xs text-slate-300 mt-1">
              {ledger.outstandingBalance > 0
                ? 'Balance to repay Waqas'
                : ledger.outstandingBalance < 0
                  ? 'Overpaid / Waqas owes you'
                  : 'Settled'}
            </p>
          </div>

          {!readOnly && onAddNew && (
            <button
              type="button"
              onClick={onAddNew}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Loan Entry</span>
            </button>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 min-[380px]:grid-cols-3 gap-2.5 sm:gap-3">
          {/* Left Summary Card (Green): Received (Income) */}
          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <div className="flex items-center gap-1 text-xs font-medium text-[#34D399] min-w-0">
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Received (Income)</span>
            </div>
            <p className="font-mono text-sm sm:text-lg font-bold tabular-nums text-white mt-1 truncate">
              {displayAmount(ledger.totalReceived)}
            </p>
          </div>

          {/* Middle Summary Card (Red): Repaid (Outflow) */}
          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <div className="flex items-center gap-1 text-xs font-medium text-[#F87171] min-w-0">
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Repaid (Outflow)</span>
            </div>
            <p className="font-mono text-sm sm:text-lg font-bold tabular-nums text-white mt-1 truncate">
              {displayAmount(ledger.totalOutflow)}
            </p>
          </div>

          {/* Right Summary Card: Entries */}
          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <span className="text-xs font-medium text-slate-300 block truncate">Entries</span>
            <p className="font-mono text-sm sm:text-lg font-bold tabular-nums text-white mt-1">
              {loans.length}
            </p>
          </div>
        </div>
      </section>

      {deleteError && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200"
        >
          {deleteError}
        </div>
      )}

      {/* Ledger Table & Mobile List */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Waqas Loan Ledger</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Showing {filteredRows.length} of {loans.length}{' '}
              {loans.length === 1 ? 'entry' : 'entries'} with chronological running balance
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onExportExcel && (
              <button
                type="button"
                onClick={onExportExcel}
                className="min-h-[40px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>Export Excel (.xlsx)</span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Type Filter */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Loan ID, purpose, notes, or method..."
              aria-label="Search Waqas Loan entries"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 shrink-0">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'repayment', label: 'Received' },
                { id: 'lent', label: 'Repaid' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  typeFilter === opt.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {(searchQuery || typeFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setTypeFilter('all');
              }}
              className="min-h-[40px] flex items-center justify-center gap-1 rounded-xl px-3 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <HandCoins className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {loans.length === 0 ? 'No Waqas Loan entries yet' : 'No matching loan entries'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto leading-relaxed">
              {loans.length === 0
                ? readOnly
                  ? 'No loan or repayment entries have been recorded yet.'
                  : 'Record amounts received from Waqas and repayments given back to track the live running balance.'
                : 'Try adjusting your search or filter.'}
            </p>
            {loans.length === 0 && !readOnly && onAddNew && (
              <button
                type="button"
                onClick={onAddNew}
                className="mt-4 min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Loan Entry</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">Loan ID</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Entry Type</th>
                    <th className="py-3 px-3">Category / Purpose</th>
                    <th className="py-3 px-3">Description / Notes</th>
                    <th className="py-3 px-3">Payment Method</th>
                    <th className="py-3 px-3 text-right">Amount (PKR)</th>
                    <th className="py-3 px-4 text-right">Running Balance (PKR)</th>
                    {!readOnly && <th className="py-3 px-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredRows.map((row) => {
                    const isReceived = row.entryType === 'repayment';
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {row.loanCode}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                          {row.date}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-bold ${
                              isReceived
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {isReceived ? 'Received (Income)' : 'Repaid (Outflow)'}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white">{row.purpose}</td>
                        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 max-w-[220px] truncate">
                          {row.description || '—'}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {isNonAccountPaymentMethod(row.paymentMethod) ? (
                            <span
                              title="Paid directly — does not affect Cash or Bank balances"
                              className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                            >
                              {row.paymentMethod}
                            </span>
                          ) : (
                            row.paymentMethod
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            isReceived ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {isMasked ? 'Rs. •••••' : `${isReceived ? '+' : '-'}${formatCurrency(row.amount, currency)}`}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {isMasked
                            ? 'Rs. •••••'
                            : `${row.runningBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(row.runningBalance), currency)}`}
                        </td>
                        {!readOnly && (
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            {confirmDeleteId === row.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingId === row.id}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === row.id}
                                  onClick={() => handleConfirmDelete(row)}
                                  className="px-2 py-1 rounded bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-0.5">
                                {onEdit && (
                                  <button
                                    type="button"
                                    onClick={() => onEdit(row)}
                                    aria-label={`Edit ${row.loanCode}`}
                                    className="p-2 rounded-lg text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                )}
                                {onDelete && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(row.id)}
                                    aria-label={`Delete ${row.loanCode}`}
                                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.map((row) => {
                const isReceived = row.entryType === 'repayment';
                return (
                  <div key={row.id} className="p-4 space-y-2 min-w-0">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{row.loanCode}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateHeading(row.date)}</span>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[11px] font-bold ${
                              isReceived
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {isReceived ? 'Received (Income)' : 'Repaid (Outflow)'}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 truncate">
                          {row.purpose}
                        </p>
                        {row.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
                            {row.description}
                          </p>
                        )}
                        {isNonAccountPaymentMethod(row.paymentMethod) ? (
                          <div className="mt-1">
                            <span
                              title="Paid directly — does not affect Cash or Bank balances"
                              className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                            >
                              {row.paymentMethod}
                            </span>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 mt-1 truncate">{row.paymentMethod}</p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <p
                          className={`font-mono text-sm font-bold tabular-nums ${
                            isReceived ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {isMasked ? 'Rs. •••••' : `${isReceived ? '+' : '-'}${formatCurrency(row.amount, currency)}`}
                        </p>
                        <p className="text-[11px] font-mono font-semibold tabular-nums text-teal-800 dark:text-teal-300 mt-0.5">
                          Bal:{' '}
                          {isMasked
                            ? 'Rs. •••••'
                            : `${row.runningBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(row.runningBalance), currency)}`}
                        </p>
                      </div>
                    </div>

                    {!readOnly && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        {onEdit && (
                          <button
                            type="button"
                            onClick={() => onEdit(row)}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                        {onDelete &&
                          (confirmDeleteId === row.id ? (
                            <button
                              type="button"
                              disabled={deletingId === row.id}
                              onClick={() => handleConfirmDelete(row)}
                              className="min-h-[36px] px-3 rounded-lg bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(row.id)}
                              className="min-h-[36px] px-3 rounded-lg border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              Delete
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
