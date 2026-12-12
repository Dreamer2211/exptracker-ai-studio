import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  HandCoins,
  Landmark,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import type { MergeAccountsInput } from '../services/offlineSyncService';
import {
  VALIDATION_LIMITS,
  type AccountSummary,
  type AccountType,
  type LedgerEntry,
  type UserAccount,
  type UserAccountInput,
  type WaqasLoanEntry,
} from '../types';
import { getAccountBrandTheme } from '../utils/accountBrandTheme';
import {
  FLOW_TIME_RANGE_OPTIONS,
  formatCurrency,
  formatDateHeading,
  formatMonthLabel,
  formatPKR,
} from '../utils/formatters';
import { AccountBrandLogo } from './AccountBrandLogo';

interface AccountsViewProps {
  accounts: UserAccount[];
  accountSummaries: AccountSummary[];
  totalBalance: number;
  totalOpeningBalance: number;
  totalInflow: number;
  totalOutflow: number;
  entries: LedgerEntry[];
  loans: WaqasLoanEntry[];
  selectedMonth: string;
  currency: string;
  selectedAccountName: string | null;
  readOnly?: boolean;
  onSelectAccount: (accountName: string | null) => void;
  onAddAccount: (input: UserAccountInput) => Promise<void>;
  onUpdateAccount: (accountId: string, input: UserAccountInput) => Promise<void>;
  onMergeAccount: (input: MergeAccountsInput) => Promise<void>;
  onDeleteAccount: (accountId: string) => Promise<void>;
  onAddEntryForAccount: (accountName: string) => void;
  onEditEntry: (entry: LedgerEntry) => void;
  onDeleteEntry: (entry: LedgerEntry) => void;
  onEditLoan: (loan: WaqasLoanEntry) => void;
}

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  mobile_wallet: 'Mobile Wallet',
  bank: 'Bank Account',
  card: 'Card',
  other: 'Other',
};

interface CombinedAccountRow {
  kind: 'transaction' | 'loan';
  id: string;
  code: string;
  date: string;
  monthKey: string;
  direction: 'inflow' | 'outflow';
  isTransfer?: boolean;
  title: string;
  subtitle: string;
  amount: number;
  rawEntry?: LedgerEntry;
  rawLoan?: WaqasLoanEntry;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  accounts,
  accountSummaries,
  totalBalance,
  totalOpeningBalance,
  totalInflow,
  totalOutflow,
  entries,
  loans,
  selectedMonth,
  currency,
  selectedAccountName,
  readOnly = false,
  onSelectAccount,
  onAddAccount,
  onUpdateAccount,
  onMergeAccount,
  onDeleteAccount,
  onAddEntryForAccount,
  onEditEntry,
  onDeleteEntry,
  onEditLoan,
}) => {
  const { maskBalances, theme, flowTimeRange, setFlowTimeRange } = useAppPreferences();
  const isDark = theme === 'dark';
  const fmt = (amount: number) => (maskBalances ? 'Rs. •••••' : formatCurrency(amount, currency));

  const sortedAccounts = useMemo(() => {
    return [...accountSummaries].sort((a, b) => {
      const aCash = a.name.trim().toLowerCase() === 'cash';
      const bCash = b.name.trim().toLowerCase() === 'cash';
      if (aCash && !bCash) return -1;
      if (!aCash && bCash) return 1;
      return 0;
    });
  }, [accountSummaries]);

  const heroTotalBalance = useMemo(() => {
    if (sortedAccounts.length === 0) return totalBalance;
    return Math.round(sortedAccounts.reduce((sum, acc) => sum + acc.currentBalance, 0) * 100) / 100;
  }, [sortedAccounts, totalBalance]);

  const heroOpeningBalance = useMemo(() => {
    if (sortedAccounts.length === 0) return totalOpeningBalance;
    return Math.round(sortedAccounts.reduce((sum, acc) => sum + acc.openingBalance, 0) * 100) / 100;
  }, [sortedAccounts, totalOpeningBalance]);

  const activeRangeLabel =
    FLOW_TIME_RANGE_OPTIONS.find((opt) => opt.id === flowTimeRange)?.label || 'All Time';

  // Add / Edit Account Form State
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountSummary | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('cash');
  const [accOpening, setAccOpening] = useState('0');
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Account Ledger Filter State
  const [ledgerScope, setLedgerScope] = useState<'all_time' | 'month'>('all_time');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'inflow' | 'outflow'>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const activeAccount = useMemo(() => {
    if (!selectedAccountName) return null;
    const key = selectedAccountName.trim().toLowerCase();
    return accountSummaries.find((a) => a.name.trim().toLowerCase() === key) || null;
  }, [accountSummaries, selectedAccountName]);

  const activeLedgerRows = useMemo<CombinedAccountRow[]>(() => {
    if (!activeAccount) return [];
    const targetKey = activeAccount.name.trim().toLowerCase();
    const rows: CombinedAccountRow[] = [];

    for (const e of entries) {
      if (ledgerScope === 'month' && e.monthKey !== selectedMonth) continue;

      if (e.type === 'transfer') {
        const fromMatch = e.paymentMethod.trim().toLowerCase() === targetKey;
        const toMatch = (e.transferToAccount || '').trim().toLowerCase() === targetKey;
        if (fromMatch) {
          rows.push({
            kind: 'transaction',
            id: `tx-${e.id}-out`,
            code: e.txCode || 'TX',
            date: e.date,
            monthKey: e.monthKey,
            direction: 'outflow',
            isTransfer: true,
            title: e.description || `Transfer to ${e.transferToAccount || 'Account'}`,
            subtitle: `Transfer → ${e.transferToAccount || 'Account'}`,
            amount: e.amount,
            rawEntry: e,
          });
        }
        if (toMatch) {
          rows.push({
            kind: 'transaction',
            id: `tx-${e.id}-in`,
            code: e.txCode || 'TX',
            date: e.date,
            monthKey: e.monthKey,
            direction: 'inflow',
            isTransfer: true,
            title: e.description || `Transfer from ${e.paymentMethod}`,
            subtitle: `Transfer ← ${e.paymentMethod}`,
            amount: e.amount,
            rawEntry: e,
          });
        }
        continue;
      }

      if (e.paymentMethod.trim().toLowerCase() !== targetKey) continue;
      const sub = (e.subcategory || '').trim();
      rows.push({
        kind: 'transaction',
        id: `tx-${e.id}`,
        code: e.txCode || 'TX',
        date: e.date,
        monthKey: e.monthKey,
        direction: e.type === 'income' ? 'inflow' : 'outflow',
        title: e.description || e.category,
        subtitle: sub ? `${e.category} · ${sub}` : e.category,
        amount: e.amount,
        rawEntry: e,
      });
    }

    for (const l of loans) {
      if (l.paymentMethod.trim().toLowerCase() !== targetKey) continue;
      const mKey = l.date.slice(0, 7);
      if (ledgerScope === 'month' && mKey !== selectedMonth) continue;
      const isRepayment = l.entryType === 'repayment';
      rows.push({
        kind: 'loan',
        id: `wl-${l.id}`,
        code: l.loanCode || 'WL',
        date: l.date,
        monthKey: mKey,
        direction: isRepayment ? 'inflow' : 'outflow',
        title: l.description || l.purpose,
        subtitle: `Waqas Loan · ${isRepayment ? 'Received (Income)' : 'Repaid (Outflow)'}`,
        amount: l.amount,
        rawLoan: l,
      });
    }

    const q = ledgerSearch.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (directionFilter !== 'all' && r.direction !== directionFilter) return false;
        if (q) {
          const hay = `${r.code} ${r.title} ${r.subtitle} ${r.date}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code));
  }, [activeAccount, entries, loans, ledgerScope, selectedMonth, directionFilter, ledgerSearch]);

  const openNewForm = () => {
    if (readOnly) return;
    setEditingAccount(null);
    setAccName('');
    setAccType('bank');
    setAccOpening('0');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (acc: AccountSummary) => {
    if (readOnly) return;
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.accountType);
    setAccOpening(String(acc.openingBalance));
    setFormError(null);
    setFormOpen(true);
  };

  const cleanEnteredName = accName.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);

  const mergeTarget = useMemo<AccountSummary | null>(() => {
    if (!editingAccount || !cleanEnteredName) return null;
    const enteredKey = cleanEnteredName.toLowerCase();
    const sourceKey = editingAccount.name.trim().toLowerCase();

    const fromSummaries = accountSummaries.find((a) => {
      if (editingAccount.id && a.id) {
        if (a.id === editingAccount.id) return false;
      } else if (a.name.trim().toLowerCase() === sourceKey) {
        return false;
      }
      return a.name.trim().toLowerCase() === enteredKey;
    });
    if (fromSummaries) return fromSummaries;

    const fromSavedAccounts = accounts.find(
      (a) => a.id !== editingAccount.id && a.name.trim().toLowerCase() === enteredKey
    );
    if (fromSavedAccounts) {
      return {
        id: fromSavedAccounts.id,
        name: fromSavedAccounts.name,
        accountType: fromSavedAccounts.accountType,
        openingBalance: fromSavedAccounts.openingBalance,
        currentBalance: fromSavedAccounts.openingBalance,
        totalIncome: 0,
        totalExpense: 0,
        totalTransferIn: 0,
        totalTransferOut: 0,
        totalLoanInflow: 0,
        totalLoanOutflow: 0,
        transactionCount: 0,
        loanCount: 0,
        isSaved: true,
      };
    }

    return null;
  }, [editingAccount, cleanEnteredName, accountSummaries, accounts]);

  const parsedSourceOpening = Number.isFinite(Number(accOpening))
    ? Number(accOpening)
    : editingAccount?.openingBalance || 0;
  const targetOpeningValue = mergeTarget?.openingBalance ?? 0;
  const combinedOpeningBalance =
    Math.round((targetOpeningValue + parsedSourceOpening) * 100) / 100;

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const cleanName = accName.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
    if (!cleanName) {
      setFormError('Please enter an account name.');
      return;
    }
    const parsedOpening = Number(accOpening);
    if (!Number.isFinite(parsedOpening)) {
      setFormError('Please enter a valid numeric opening balance in PKR.');
      return;
    }

    if (!editingAccount) {
      const duplicate =
        accounts.some((a) => a.name.trim().toLowerCase() === cleanName.toLowerCase()) ||
        accountSummaries.some((a) => a.name.trim().toLowerCase() === cleanName.toLowerCase());
      if (duplicate) {
        setFormError(`An account named "${cleanName}" already exists.`);
        return;
      }
    }

    setFormBusy(true);
    setFormError(null);
    try {
      const nextSort =
        accounts.reduce((max, a) => Math.max(max, a.sortOrder || 0), 0) + 1;

      if (editingAccount && mergeTarget) {
        const targetKey = mergeTarget.name.trim().toLowerCase();
        const savedTarget =
          (mergeTarget.id ? accounts.find((a) => a.id === mergeTarget.id) : undefined) ||
          accounts.find((a) => a.name.trim().toLowerCase() === targetKey);

        await onMergeAccount({
          sourceAccountId: editingAccount.id,
          sourceAccountName: editingAccount.name,
          sourceOpeningBalance: parsedOpening,
          targetAccountId: savedTarget?.id || mergeTarget.id || null,
          targetName: cleanName,
          targetAccountType: savedTarget?.accountType || mergeTarget.accountType || accType,
          targetOpeningBalance: savedTarget?.openingBalance ?? mergeTarget.openingBalance,
          targetSortOrder: savedTarget?.sortOrder ?? nextSort,
        });

        if (
          selectedAccountName &&
          selectedAccountName.trim().toLowerCase() === editingAccount.name.trim().toLowerCase()
        ) {
          onSelectAccount(cleanName);
        }
        setFormOpen(false);
        setEditingAccount(null);
        return;
      }

      if (editingAccount?.id) {
        const existingSaved = accounts.find((a) => a.id === editingAccount.id);
        await onUpdateAccount(editingAccount.id, {
          name: cleanName,
          accountType: accType,
          openingBalance: parsedOpening,
          sortOrder: existingSaved?.sortOrder ?? 0,
        });
      } else {
        await onAddAccount({
          name: cleanName,
          accountType: accType,
          openingBalance: parsedOpening,
          sortOrder: nextSort,
        });
      }
      if (selectedAccountName && editingAccount && selectedAccountName === editingAccount.name) {
        onSelectAccount(cleanName);
      }
      setFormOpen(false);
      setEditingAccount(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save account.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleDelete = async (accountId: string) => {
    if (readOnly) return;
    setFormBusy(true);
    setDeleteError(null);
    try {
      await onDeleteAccount(accountId);
      setConfirmDeleteId(null);
      if (activeAccount?.id === accountId) {
        onSelectAccount(null);
      }
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setFormBusy(false);
    }
  };

  const accountEditorModal = !readOnly && formOpen && (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-form-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-md rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden pb-safe">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 id="account-form-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {editingAccount?.id
              ? 'Edit Account & Opening Balance'
              : editingAccount
                ? `Save "${editingAccount.name}" Account`
                : 'Add Account'}
          </h3>
          <button
            type="button"
            onClick={() => setFormOpen(false)}
            aria-label="Close account modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveForm} className="p-5 space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
            >
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Account Name
            </label>
            <input
              id="acc-name"
              type="text"
              required
              maxLength={VALIDATION_LIMITS.PAYMENT_METHOD_MAX}
              value={accName}
              onChange={(e) => {
                setAccName(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="e.g., Meezan Bank, JazzCash, Cash"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
            />
          </div>

          {editingAccount && mergeTarget && (
            <div
              role="status"
              className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 space-y-2"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                  <ArrowLeftRight className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-amber-950 dark:text-amber-100 break-words">
                    Merge &ldquo;{editingAccount.name}&rdquo; into &ldquo;{cleanEnteredName}&rdquo;?
                  </p>
                  <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 tabular-nums">
                    Combined Opening Balance: {formatPKR(targetOpeningValue)} +{' '}
                    {formatPKR(parsedSourceOpening)} = {formatPKR(combinedOpeningBalance)}
                  </p>
                  <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300/95">
                    All transactions, transfers, Waqas Loan entries, University Fee entries/installments,
                    recurring rules, and quick-log presets using &ldquo;{editingAccount.name}&rdquo; will be
                    moved to &ldquo;{cleanEnteredName}&rdquo;, and &ldquo;{editingAccount.name}&rdquo; will be removed.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="acc-type" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Account Type
              </label>
              <select
                id="acc-type"
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              >
                <option value="cash">Cash</option>
                <option value="mobile_wallet">Mobile Wallet (JazzCash / EasyPaisa)</option>
                <option value="bank">Bank Account</option>
                <option value="card">Debit / Credit Card</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label htmlFor="acc-opening" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Opening Balance (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-400">
                  Rs.
                </span>
                <input
                  id="acc-opening"
                  type="number"
                  step="1"
                  required
                  value={accOpening}
                  onChange={(e) => setAccOpening(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-3 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={formBusy}
              className={`min-h-[44px] inline-flex items-center gap-1.5 px-5 rounded-xl text-sm font-bold text-white disabled:opacity-60 cursor-pointer ${
                editingAccount && mergeTarget
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              {editingAccount && mergeTarget ? (
                <>
                  <ArrowLeftRight className="w-4 h-4 shrink-0" />
                  <span>{formBusy ? 'Merging...' : `Merge into "${cleanEnteredName}"`}</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{formBusy ? 'Saving...' : 'Save Account'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  // =========================================================================
  // ACCOUNT LEDGER DRILL-DOWN VIEW
  // =========================================================================
  if (activeAccount) {
    const activeBrand = getAccountBrandTheme(activeAccount.name, activeAccount.accountType);
    const accountInflow =
      activeAccount.periodInflow ??
      activeAccount.totalIncome +
        (activeAccount.totalTransferIn || 0) +
        activeAccount.totalLoanInflow;
    const accountOutflow =
      activeAccount.periodOutflow ??
      activeAccount.totalExpense +
        (activeAccount.totalTransferOut || 0) +
        activeAccount.totalLoanOutflow;
    const totalEntriesOnAccount = activeAccount.transactionCount + activeAccount.loanCount;

    return (
      <div className="space-y-5 min-w-0">
        {accountEditorModal}

        {/* Back & Account Hero */}
        <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 text-white shadow-sm min-w-0 overflow-hidden">
          <div className="h-1 w-full" style={{ background: activeBrand.topBarBackground }} aria-hidden="true" />
          <div className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
            <button
              type="button"
              onClick={() => {
                onSelectAccount(null);
                setLedgerSearch('');
                setDirectionFilter('all');
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>All Accounts</span>
            </button>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
                <button
                  type="button"
                  onClick={() => openEditForm(activeAccount)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-teal-200 hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>Edit Opening Balance</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddEntryForAccount(activeAccount.name)}
                  className="min-h-[40px] max-w-full min-w-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">Add Entry on {activeAccount.name}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 min-w-0">
            <div className="flex items-center gap-3.5 min-w-0">
              <AccountBrandLogo
                accountName={activeAccount.name}
                accountType={activeAccount.accountType}
                size={44}
                className="ring-2 ring-white/20"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-teal-200/90">
                  {activeBrand.platformLabel && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold text-white whitespace-nowrap">
                      {activeBrand.platformLabel}
                    </span>
                  )}
                  <span className="truncate">
                    {ACCOUNT_TYPE_LABELS[activeAccount.accountType]} · {totalEntriesOnAccount}{' '}
                    {totalEntriesOnAccount === 1 ? 'record' : 'records'}
                  </span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight mt-1 break-words">
                  {activeAccount.name}
                </h2>
              </div>
            </div>

            <div className="text-left sm:text-right min-w-0">
              <span className="text-xs text-slate-300">Current Live Balance</span>
              <p className="font-display text-2xl min-[380px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-0.5 break-words">
                {maskBalances
                  ? 'Rs. •••••'
                  : `${activeAccount.currentBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(activeAccount.currentBalance), currency)}`}
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-2xl bg-white/10 px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
              <span className="text-xs font-medium text-slate-300">Opening Balance</span>
              <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
                {maskBalances
                  ? 'Rs. •••••'
                  : `${activeAccount.openingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(activeAccount.openingBalance), currency)}`}
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
              <div className="flex items-center gap-1 text-xs font-medium text-emerald-300">
                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {flowTimeRange === 'all_time' ? 'Total Inflow' : `Inflow (${activeRangeLabel})`}
                </span>
              </div>
              <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
                {fmt(accountInflow)}
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
              <div className="flex items-center gap-1 text-xs font-medium text-rose-300">
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {flowTimeRange === 'all_time' ? 'Total Outflow' : `Outflow (${activeRangeLabel})`}
                </span>
              </div>
              <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
                {fmt(accountOutflow)}
              </p>
            </div>
          </div>
          </div>
        </section>

        {/* Account Transactions List */}
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {activeAccount.name} Ledger
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Showing {activeLedgerRows.length}{' '}
                {activeLedgerRows.length === 1 ? 'entry' : 'entries'} across transactions, transfers &amp; loans
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setLedgerScope('all_time')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  ledgerScope === 'all_time'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All Time
              </button>
              <button
                type="button"
                onClick={() => setLedgerScope('month')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  ledgerScope === 'month'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {formatMonthLabel(selectedMonth)}
              </button>
            </div>
          </div>

          <div className="px-4 sm:px-6 py-3.5 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder={`Search ${activeAccount.name} entries...`}
                aria-label={`Search ${activeAccount.name} entries`}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 shrink-0">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'inflow', label: 'Inflow' },
                  { id: 'outflow', label: 'Outflow' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDirectionFilter(opt.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    directionFilter === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {activeLedgerRows.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No entries recorded on {activeAccount.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {readOnly
                  ? `No entries match the current filter on ${activeAccount.name}.`
                  : `Log an income, expense, transfer, or loan using ${activeAccount.name} to track its live balance.`}
              </p>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onAddEntryForAccount(activeAccount.name)}
                  className="mt-4 min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Entry on {activeAccount.name}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeLedgerRows.map((row) => {
                const isInflow = row.direction === 'inflow';
                return (
                  <div
                    key={row.id}
                    className="px-4 sm:px-6 py-3.5 flex items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 min-w-0"
                  >
                    <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          row.isTransfer
                            ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                            : row.kind === 'loan'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                              : isInflow
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {row.isTransfer ? (
                          <ArrowLeftRight className="w-4 h-4" />
                        ) : row.kind === 'loan' ? (
                          <HandCoins className="w-4 h-4" />
                        ) : isInflow ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                            {row.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateHeading(row.date)}</span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">
                          {row.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {row.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                      <p
                        className={`font-mono text-sm font-bold tabular-nums whitespace-nowrap ${
                          isInflow
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {maskBalances
                          ? 'Rs. •••••'
                          : `${isInflow ? '+' : '-'}${formatCurrency(row.amount, currency)}`}
                      </p>

                      {!readOnly && row.rawEntry && (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onEditEntry(row.rawEntry!)}
                            aria-label={`Edit ${row.code}`}
                            className="p-2 rounded-lg text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(row.rawEntry!)}
                            aria-label={`Delete ${row.code}`}
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {!readOnly && row.rawLoan && (
                        <button
                          type="button"
                          onClick={() => onEditLoan(row.rawLoan!)}
                          aria-label={`Edit ${row.code}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // ACCOUNTS OVERVIEW GRID
  // =========================================================================
  return (
    <div className="space-y-5 min-w-0">
      {accountEditorModal}

      {/* Total Balance Across All Accounts Hero */}
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 p-4 sm:p-6 text-white shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-200/90">
              <Landmark className="w-4 h-4 shrink-0" />
              <span className="truncate">Total Balance Across All Accounts</span>
            </div>
            <p className="font-display text-2xl min-[380px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5 break-words">
              {maskBalances
                ? 'Rs. •••••'
                : `${heroTotalBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(heroTotalBalance), currency)}`}
            </p>
            <p className="text-xs text-slate-300 mt-1">
              {readOnly
                ? 'Click any account card below to inspect its transactions and balances'
                : 'Click any account card below to view its transactions and add entries directly'}
            </p>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={openNewForm}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Account</span>
            </button>
          )}
        </div>

        {/* Time-Range Selector for Total Inflow & Total Outflow */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-200/80">
            Inflow &amp; Outflow Period
          </span>
          <div
            role="group"
            aria-label="Inflow and outflow time range"
            className="flex flex-wrap items-center gap-1 rounded-xl bg-white/10 p-1"
          >
            {FLOW_TIME_RANGE_OPTIONS.map((opt) => {
              const selected = flowTimeRange === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setFlowTimeRange(opt.id)}
                  className={`min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    selected
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-2xl bg-white/10 px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
            <span className="text-xs font-medium text-slate-300">Opening Balances</span>
            <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
              {maskBalances
                ? 'Rs. •••••'
                : `${heroOpeningBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(heroOpeningBalance), currency)}`}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
            <div className="flex items-center gap-1 text-xs font-medium text-emerald-300">
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span>
                {flowTimeRange === 'all_time' ? 'Total Inflow' : `Total Inflow · ${activeRangeLabel}`}
              </span>
            </div>
            <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
              {fmt(totalInflow)}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
            <div className="flex items-center gap-1 text-xs font-medium text-rose-300">
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span>
                {flowTimeRange === 'all_time' ? 'Total Outflow' : `Total Outflow · ${activeRangeLabel}`}
              </span>
            </div>
            <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
              {fmt(totalOutflow)}
            </p>
          </div>
        </div>
      </section>

      {deleteError && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200"
        >
          {deleteError}
        </div>
      )}

      {/* Clickable Account Cards Grid */}
      <section aria-label="Accounts list" className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
        {sortedAccounts.map((acc) => {
          const accInflow =
            acc.periodInflow ?? acc.totalIncome + (acc.totalTransferIn || 0) + acc.totalLoanInflow;
          const accOutflow =
            acc.periodOutflow ?? acc.totalExpense + (acc.totalTransferOut || 0) + acc.totalLoanOutflow;
          const totalCount = acc.transactionCount + acc.loanCount;
          const isConfirmingDel = acc.id && confirmDeleteId === acc.id;
          const brand = getAccountBrandTheme(acc.name, acc.accountType);

          return (
            <div
              key={acc.id || acc.name}
              onClick={() => onSelectAccount(acc.name)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectAccount(acc.name);
                }
              }}
              role="button"
              tabIndex={0}
              style={{ borderColor: isDark ? brand.borderDark : brand.borderLight }}
              className="group text-left rounded-3xl bg-white dark:bg-slate-900 border shadow-sm hover:shadow-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 min-w-0 overflow-hidden flex flex-col"
            >
              {/* 4px Platform Brand Accent Bar */}
              <div
                className="h-1 w-full shrink-0"
                style={{ background: brand.topBarBackground }}
                aria-hidden="true"
              />

              {/* Tinted Platform Header Wash */}
              <div
                className="px-4 sm:px-5 pt-4 pb-3.5 border-b border-slate-100/90 dark:border-slate-800/80 flex items-start justify-between gap-3"
                style={{ backgroundColor: isDark ? brand.headerTintDark : brand.headerTintLight }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AccountBrandLogo
                    accountName={acc.name}
                    accountType={acc.accountType}
                    size={44}
                  />
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white truncate transition-colors">
                      {acc.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 min-w-0">
                      {brand.platformLabel && (
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold leading-none whitespace-nowrap"
                          style={{
                            backgroundColor: isDark ? brand.pillBgDark : brand.pillBgLight,
                            color: isDark ? brand.pillTextDark : brand.pillTextLight,
                            borderColor: isDark ? brand.pillBorderDark : brand.pillBorderLight,
                          }}
                        >
                          {brand.platformLabel}
                        </span>
                      )}
                      <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums truncate">
                        {ACCOUNT_TYPE_LABELS[acc.accountType]} · {totalCount}{' '}
                        {totalCount === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>
                  </div>
                </div>

                {!readOnly && (
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => openEditForm(acc)}
                      aria-label={`Edit ${acc.name} opening balance`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-white/75 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {acc.id &&
                      (isConfirmingDel ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={formBusy}
                            onClick={() => handleDelete(acc.id!)}
                            className="px-2 py-1 rounded-lg bg-rose-600 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(acc.id!)}
                          aria-label={`Delete ${acc.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-white/75 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {/* Crisp Balance & Metrics Body */}
              <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 flex-1">
                <div className="flex flex-wrap items-end justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Current Balance
                    </span>
                    <p
                      className={`font-display text-2xl font-extrabold tracking-tight tabular-nums mt-0.5 truncate ${
                        acc.currentBalance < 0
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {maskBalances
                        ? 'Rs. •••••'
                        : `${acc.currentBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(acc.currentBalance), currency)}`}
                    </p>
                  </div>

                  <span
                    className={`text-xs font-semibold group-hover:underline whitespace-nowrap shrink-0 ${brand.accentTextClass}`}
                  >
                    View transactions →
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/40 px-3 py-2 flex items-center justify-between gap-2 sm:block min-w-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Opening</span>
                    <span className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200 sm:block sm:mt-0.5 whitespace-nowrap">
                      {fmt(acc.openingBalance)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/50 dark:border-emerald-900/40 px-3 py-2 flex items-center justify-between gap-2 sm:block min-w-0">
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {flowTimeRange === 'all_time' ? 'Inflow' : `Inflow (${FLOW_TIME_RANGE_OPTIONS.find((o) => o.id === flowTimeRange)?.shortLabel || ''})`}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-emerald-800 dark:text-emerald-300 sm:block sm:mt-0.5 whitespace-nowrap">
                      {maskBalances ? 'Rs. •••••' : `+${formatCurrency(accInflow, currency)}`}
                    </span>
                  </div>
                  <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200/50 dark:border-rose-900/40 px-3 py-2 flex items-center justify-between gap-2 sm:block min-w-0">
                    <span className="text-[11px] text-rose-700 dark:text-rose-400">
                      {flowTimeRange === 'all_time' ? 'Outflow' : `Outflow (${FLOW_TIME_RANGE_OPTIONS.find((o) => o.id === flowTimeRange)?.shortLabel || ''})`}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-rose-800 dark:text-rose-300 sm:block sm:mt-0.5 whitespace-nowrap">
                      {maskBalances ? 'Rs. •••••' : `-${formatCurrency(accOutflow, currency)}`}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
};
