import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  HandCoins,
  Landmark,
  Pencil,
  Plus,
  Scale,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import { computeCategoryBudgetAlerts } from '../services/budgetAlertService';
import type {
  AccountSummary,
  CategoryType,
  LedgerEntry,
  MonthlyConfig,
  UserCategory,
} from '../types';
import { getAccountBrandTheme } from '../utils/accountBrandTheme';
import {
  FLOW_TIME_RANGE_OPTIONS,
  formatCurrency,
  formatMonthLabel,
  getCurrentMonthKey,
  isDateInFlowTimeRange,
  shiftMonthKey,
} from '../utils/formatters';
import { AccountBrandLogo } from './AccountBrandLogo';
import { BudgetAlertsPanel } from './BudgetAlertsPanel';

interface MonthlySummaryViewProps {
  selectedMonth: string;
  onSelectMonth: (monthKey: string) => void;
  availableMonths: string[];
  monthEntries: LedgerEntry[];
  monthlyConfig: MonthlyConfig | null;
  previousMonthConfig?: MonthlyConfig | null;
  previousMonthClosingBalance?: number | null;
  categories: UserCategory[];
  currency: string;
  readOnly?: boolean;
  viewerMode?: boolean;
  showLoanSummary?: boolean;
  upcomingDuesNode?: React.ReactNode;
  loanStats?: {
    totalLent: number;
    totalRepaid: number;
    outstandingBalance: number;
    count: number;
  };
  accountSummaries?: AccountSummary[];
  totalAccountsBalance?: number;
  allEntries?: LedgerEntry[];
  periodInflow?: number;
  periodOutflow?: number;
  onSelectAccount?: (accountName: string) => void;
  onSelectCategory?: (categoryName: string, type: CategoryType) => void;
  onAddEntry?: () => void;
  onOpenAccountsTab?: () => void;
  onOpenBreakdownTab?: () => void;
  onSaveMonthlyConfig?: (openingBalance: number, categoryBudgets: Record<string, number>) => Promise<void>;
  onOpenLoanTab?: () => void;
  budgetAlertsEnabled?: boolean;
}

type BudgetFilterTab = 'active' | 'budgeted' | 'over' | 'all';

interface SubcategorySpend {
  name: string;
  amount: number;
  count: number;
  pctOfCategory: number;
}

interface BudgetRowItem {
  category: string;
  budget: number;
  actual: number;
  variance: number;
  pctUsed: number;
  txCount: number;
  subcategories: SubcategorySpend[];
}

export const MonthlySummaryView: React.FC<MonthlySummaryViewProps> = ({
  selectedMonth,
  onSelectMonth,
  availableMonths,
  monthEntries,
  monthlyConfig,
  previousMonthConfig = null,
  previousMonthClosingBalance = null,
  categories,
  currency,
  readOnly = false,
  viewerMode = false,
  showLoanSummary = true,
  upcomingDuesNode,
  loanStats,
  accountSummaries,
  totalAccountsBalance,
  allEntries,
  periodInflow,
  periodOutflow,
  onSelectAccount,
  onSelectCategory,
  onAddEntry,
  onOpenAccountsTab,
  onOpenBreakdownTab,
  onSaveMonthlyConfig,
  onOpenLoanTab,
  budgetAlertsEnabled = true,
}) => {
  const { maskBalances, theme, flowTimeRange, setFlowTimeRange } = useAppPreferences();
  const isDark = theme === 'dark';
  const prefersReducedMotion = useReducedMotion();
  const shouldMask = (!readOnly || viewerMode) && maskBalances;
  const fmt = (amount: number) => (shouldMask ? 'Rs. •••••' : formatCurrency(amount, currency));

  const hasFlowHorizon =
    typeof periodInflow === 'number' || typeof periodOutflow === 'number' || Boolean(allEntries);

  const syncedFlows = useMemo(() => {
    if (typeof periodInflow === 'number' && typeof periodOutflow === 'number') {
      return { inflow: periodInflow, outflow: periodOutflow };
    }
    const source = allEntries || monthEntries;
    let inflow = 0;
    let outflow = 0;
    for (const e of source) {
      if (e.type === 'transfer' || e.category.trim().toLowerCase() === 'transfer') continue;
      if (!isDateInFlowTimeRange(e.date, flowTimeRange)) continue;
      if (e.type === 'income') inflow += e.amount;
      else if (e.type === 'expense') outflow += e.amount;
    }
    return {
      inflow: Math.round(inflow * 100) / 100,
      outflow: Math.round(outflow * 100) / 100,
    };
  }, [periodInflow, periodOutflow, allEntries, monthEntries, flowTimeRange]);

  const sortedAccountSummaries = useMemo(() => {
    if (!accountSummaries) return undefined;
    return [...accountSummaries].sort((a, b) => {
      const aCash = a.name.trim().toLowerCase() === 'cash';
      const bCash = b.name.trim().toLowerCase() === 'cash';
      if (aCash && !bCash) return -1;
      if (!aCash && bCash) return 1;
      return 0;
    });
  }, [accountSummaries]);

  const activeRangeLabel =
    FLOW_TIME_RANGE_OPTIONS.find((opt) => opt.id === flowTimeRange)?.label || 'All Time';

  const openingBalance = monthlyConfig?.openingBalance || 0;
  const savedBudgets = monthlyConfig?.categoryBudgets || {};
  const currentMonthKey = getCurrentMonthKey();

  const totalIncome = useMemo(
    () =>
      monthEntries
        .filter((e) => e.type === 'income' && e.category.trim().toLowerCase() !== 'transfer')
        .reduce((s, e) => s + e.amount, 0),
    [monthEntries]
  );
  const totalExpense = useMemo(
    () =>
      monthEntries
        .filter((e) => e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer')
        .reduce((s, e) => s + e.amount, 0),
    [monthEntries]
  );
  const netCashFlow = totalIncome - totalExpense;
  const closingBalance = openingBalance + netCashFlow;
  const savingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : null;

  // Editing Opening Balance
  const [editingOpening, setEditingOpening] = useState(false);
  const [openingDraft, setOpeningDraft] = useState(String(openingBalance));
  const [savingConfig, setSavingConfig] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // Editing Category Budgets & Interactive UI State
  const [editingBudgets, setEditingBudgets] = useState(false);
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, string>>({});
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilterTab>('active');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [hoveredMixKey, setHoveredMixKey] = useState<string | null>(null);
  const [budgetAlertsDismissed, setBudgetAlertsDismissed] = useState(false);

  useEffect(() => {
    setOpeningDraft(String(openingBalance));
  }, [openingBalance, selectedMonth]);

  useEffect(() => {
    setEditingBudgets(false);
    setExpandedCategories({});
    setBudgetAlertsDismissed(false);
  }, [selectedMonth]);

  const expenseCategories = useMemo(() => {
    const names = new Set<string>();
    for (const c of categories) {
      if (c.type === 'expense' && c.name.trim().toLowerCase() !== 'transfer') {
        names.add(c.name);
      }
    }
    for (const e of monthEntries) {
      if (e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer') {
        names.add(e.category);
      }
    }
    for (const k of Object.keys(savedBudgets)) {
      if (k.trim().toLowerCase() !== 'transfer') {
        names.add(k);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [categories, monthEntries, savedBudgets]);

  const expenseStatsByCategory = useMemo(() => {
    const map = new Map<
      string,
      { total: number; count: number; subs: Map<string, { amount: number; count: number }> }
    >();
    for (const e of monthEntries) {
      if (e.type !== 'expense' || e.category.trim().toLowerCase() === 'transfer') continue;
      const prev = map.get(e.category) || {
        total: 0,
        count: 0,
        subs: new Map(),
      };
      prev.total += e.amount;
      prev.count += 1;
      const subName = (e.subcategory || '').trim() || 'General';
      const prevSub = prev.subs.get(subName) || { amount: 0, count: 0 };
      prevSub.amount += e.amount;
      prevSub.count += 1;
      prev.subs.set(subName, prevSub);
      map.set(e.category, prev);
    }
    return map;
  }, [monthEntries]);

  const incomeCategoriesSummary = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const e of monthEntries) {
      if (e.type !== 'income' || e.category.trim().toLowerCase() === 'transfer') continue;
      const prev = map.get(e.category) || { amount: 0, count: 0 };
      prev.amount += e.amount;
      prev.count += 1;
      map.set(e.category, prev);
    }
    return Array.from(map.entries())
      .map(([category, info]) => ({
        category,
        amount: info.amount,
        count: info.count,
        percent: totalIncome > 0 ? (info.amount / totalIncome) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [monthEntries, totalIncome]);

  const budgetRows = useMemo<BudgetRowItem[]>(() => {
    return expenseCategories.map((cat) => {
      const budget = savedBudgets[cat] || 0;
      const stats = expenseStatsByCategory.get(cat);
      const actual = stats?.total || 0;
      const txCount = stats?.count || 0;
      const variance = budget - actual;
      const pctUsed = budget > 0 ? (actual / budget) * 100 : 0;

      const subcategories: SubcategorySpend[] = stats
        ? Array.from(stats.subs.entries())
            .map(([name, info]) => ({
              name,
              amount: info.amount,
              count: info.count,
              pctOfCategory: actual > 0 ? (info.amount / actual) * 100 : 0,
            }))
            .sort((a, b) => b.amount - a.amount)
        : [];

      return {
        category: cat,
        budget,
        actual,
        variance,
        pctUsed,
        txCount,
        subcategories,
      };
    });
  }, [expenseCategories, savedBudgets, expenseStatsByCategory]);

  const budgetAlerts = useMemo(
    () => computeCategoryBudgetAlerts(monthEntries, monthlyConfig, selectedMonth),
    [monthEntries, monthlyConfig, selectedMonth]
  );

  const overBudgetCount = useMemo(
    () => budgetRows.filter((r) => r.budget > 0 && r.actual >= r.budget).length,
    [budgetRows]
  );

  const budgetedCount = useMemo(
    () => budgetRows.filter((r) => r.budget > 0).length,
    [budgetRows]
  );

  const visibleBudgetRows = useMemo(() => {
    if (editingBudgets) return budgetRows;

    let filtered: BudgetRowItem[];
    if (budgetFilter === 'budgeted') {
      filtered = budgetRows.filter((r) => r.budget > 0);
    } else if (budgetFilter === 'over') {
      filtered = budgetRows.filter((r) => r.budget > 0 && r.actual >= r.budget);
    } else if (budgetFilter === 'all') {
      filtered = budgetRows;
    } else {
      const active = budgetRows.filter((r) => r.budget > 0 || r.actual > 0);
      filtered = active.length > 0 ? active : budgetRows.slice(0, 6);
    }

    return [...filtered].sort((a, b) => {
      const aHasBudget = a.budget > 0 ? 1 : 0;
      const bHasBudget = b.budget > 0 ? 1 : 0;
      if (aHasBudget !== bHasBudget) return bHasBudget - aHasBudget;
      if (aHasBudget && bHasBudget && Math.abs(b.pctUsed - a.pctUsed) > 0.01) {
        return b.pctUsed - a.pctUsed;
      }
      if (b.actual !== a.actual) return b.actual - a.actual;
      return a.category.localeCompare(b.category);
    });
  }, [budgetRows, editingBudgets, budgetFilter]);

  const totalBudget = useMemo(
    () => budgetRows.reduce((s, r) => s + r.budget, 0),
    [budgetRows]
  );
  const totalActualExpense = useMemo(
    () => budgetRows.reduce((s, r) => s + r.actual, 0),
    [budgetRows]
  );
  const totalBudgetedSpent = useMemo(
    () => budgetRows.filter((r) => r.budget > 0).reduce((s, r) => s + r.actual, 0),
    [budgetRows]
  );
  const overallPctUsed = totalBudget > 0 ? (totalActualExpense / totalBudget) * 100 : 0;

  const previousMonthHasBudgets = useMemo(
    () =>
      Boolean(
        previousMonthConfig &&
          Object.values(previousMonthConfig.categoryBudgets || {}).some((v) => v > 0)
      ),
    [previousMonthConfig]
  );

  const toggleExpandCategory = (category: string) => {
    setExpandedCategories((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  const handleSaveOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveMonthlyConfig) return;
    const parsed = Number(openingDraft);
    if (!Number.isFinite(parsed)) {
      setConfigError('Please enter a valid opening balance.');
      return;
    }
    setSavingConfig(true);
    setConfigError(null);
    try {
      await onSaveMonthlyConfig(parsed, savedBudgets);
      setEditingOpening(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to save opening balance.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApplyPreviousClosingAsOpening = async () => {
    if (!onSaveMonthlyConfig || previousMonthClosingBalance === null) return;
    setSavingConfig(true);
    setConfigError(null);
    try {
      await onSaveMonthlyConfig(previousMonthClosingBalance, savedBudgets);
      setOpeningDraft(String(previousMonthClosingBalance));
      setEditingOpening(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to update opening balance.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleStartEditBudgets = (focusCategory?: string) => {
    const next: Record<string, string> = {};
    for (const cat of expenseCategories) {
      const val = savedBudgets[cat];
      next[cat] = val && val > 0 ? String(val) : '';
    }
    if (focusCategory && !(focusCategory in next)) {
      next[focusCategory] = '';
    }
    setBudgetDrafts(next);
    setEditingBudgets(true);
    setConfigError(null);
  };

  const handleCopyPreviousBudgetsIntoDrafts = () => {
    if (!previousMonthConfig) return;
    const prevBudgets = previousMonthConfig.categoryBudgets || {};
    const next: Record<string, string> = { ...budgetDrafts };
    for (const [cat, val] of Object.entries(prevBudgets)) {
      if (val > 0) {
        next[cat] = String(val);
      }
    }
    setBudgetDrafts(next);
  };

  const handleCopyPreviousBudgetsDirect = async () => {
    if (!onSaveMonthlyConfig || !previousMonthConfig) return;
    const prevBudgets = previousMonthConfig.categoryBudgets || {};
    const cleaned: Record<string, number> = {};
    for (const [cat, val] of Object.entries(prevBudgets)) {
      if (Number.isFinite(val) && val > 0) {
        cleaned[cat] = Math.round(val * 100) / 100;
      }
    }
    if (Object.keys(cleaned).length === 0) return;
    setSavingConfig(true);
    setConfigError(null);
    try {
      await onSaveMonthlyConfig(openingBalance, cleaned);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to copy budgets.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveBudgets = async () => {
    if (!onSaveMonthlyConfig) return;
    const nextBudgets: Record<string, number> = {};
    for (const [cat, valStr] of Object.entries(budgetDrafts)) {
      const trimmed = valStr.trim();
      if (!trimmed) continue;
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        nextBudgets[cat] = Math.round(num * 100) / 100;
      }
    }
    setSavingConfig(true);
    setConfigError(null);
    try {
      await onSaveMonthlyConfig(openingBalance, nextBudgets);
      setEditingBudgets(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to save category budgets.');
    } finally {
      setSavingConfig(false);
    }
  };

  const getProgressTone = (budget: number, pctUsed: number) => {
    if (budget <= 0) {
      return {
        barClass: 'bg-slate-300 dark:bg-slate-600',
        textClass: 'text-slate-500 dark:text-slate-400',
        statusText: 'No Budget',
        level: 'none' as const,
      };
    }
    if (pctUsed >= 100) {
      return {
        barClass: 'bg-rose-600',
        textClass: 'text-rose-700 dark:text-rose-400',
        statusText: pctUsed > 100 ? `Over (${pctUsed.toFixed(0)}%)` : 'Limit (100%)',
        level: 'over' as const,
      };
    }
    if (pctUsed >= 80) {
      return {
        barClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
        statusText: `Near Limit (${pctUsed.toFixed(0)}%)`,
        level: 'warn' as const,
      };
    }
    return {
      barClass: 'bg-teal-600',
      textClass: 'text-teal-700 dark:text-teal-400',
      statusText: `On Track (${pctUsed.toFixed(0)}%)`,
      level: 'ok' as const,
    };
  };

  return (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      {/* Month Switcher */}
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2 sm:px-3 py-1.5 sm:py-2 min-w-0">
        <button
          type="button"
          onClick={() => onSelectMonth(shiftMonthKey(selectedMonth, -1))}
          aria-label="Previous month"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center justify-center gap-2 min-w-0 flex-1">
          <select
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => onSelectMonth(e.target.value)}
            className="max-w-full min-w-0 font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white bg-transparent border-0 focus:outline-none focus:ring-2 focus:ring-teal-600 rounded-lg px-2 py-1 cursor-pointer truncate"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m} className="dark:bg-slate-900 dark:text-white">
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>

          {selectedMonth !== currentMonthKey && (
            <button
              type="button"
              onClick={() => onSelectMonth(currentMonthKey)}
              className="hidden sm:inline-flex min-h-[30px] items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              This Month
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectMonth(shiftMonthKey(selectedMonth, 1))}
          aria-label="Next month"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Upcoming Dues Card */}
      {(!readOnly || viewerMode) && upcomingDuesNode}

      {/* Dedicated Category Budget Alerts (80% & 100% Limits) */}
      {(!readOnly || viewerMode) && budgetAlertsEnabled && !budgetAlertsDismissed && budgetAlerts.length > 0 && (
        <BudgetAlertsPanel
          alerts={budgetAlerts}
          monthKey={selectedMonth}
          currency={currency}
          readOnly={readOnly}
          onSelectCategory={
            onSelectCategory ? (cat) => onSelectCategory(cat, 'expense') : undefined
          }
          onEditBudgets={
            !readOnly && onSaveMonthlyConfig ? () => handleStartEditBudgets() : undefined
          }
          onDismiss={() => setBudgetAlertsDismissed(true)}
        />
      )}

      {configError && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200"
        >
          {configError}
        </div>
      )}

      {/* Hero Closing Balance & Cash Flow Card */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 p-4 sm:p-6 text-white shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3.5 sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-200/90 min-w-0">
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Closing Balance · {formatMonthLabel(selectedMonth)}</span>
            </div>
            <p className="font-display text-2xl min-[380px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5 break-words">
              {shouldMask
                ? 'Rs. •••••'
                : `${closingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(closingBalance), currency)}`}
            </p>
            <p className="text-xs text-slate-300 mt-1 tabular-nums break-words">
              Opening (
              {shouldMask
                ? 'Rs. •••••'
                : `${openingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(openingBalance), currency)}`}
              ) + Net Cash Flow (
              {shouldMask
                ? 'Rs. •••••'
                : `${netCashFlow < 0 ? '-' : '+'}${formatCurrency(Math.abs(netCashFlow), currency)}`}
              )
              {savingsRate !== null && (
                <>
                  {' '}
                  · {savingsRate >= 0 ? `Saved ${savingsRate}%` : 'Deficit'}
                </>
              )}
            </p>
          </div>

          <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-3 sm:gap-4 pt-3 sm:pt-0 border-t border-white/10 sm:border-t-0 shrink-0">
            <div className="text-left sm:text-right">
              <span className="text-xs text-slate-300">Transactions</span>
              <p className="font-mono text-lg sm:text-xl font-bold tabular-nums text-white">
                {monthEntries.length}
              </p>
            </div>
            {!readOnly && onAddEntry && (
              <button
                type="button"
                onClick={onAddEntry}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Log Entry</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 Summary Metrics Grid inside Hero */}
        <div className="mt-4 sm:mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {/* Opening Balance */}
          <div className="rounded-2xl bg-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 min-w-0">
            <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-300 min-w-0">
              <span className="truncate">Opening Balance</span>
              {!readOnly && onSaveMonthlyConfig && !editingOpening && (
                <button
                  type="button"
                  onClick={() => {
                    setOpeningDraft(String(openingBalance));
                    setEditingOpening(true);
                  }}
                  aria-label="Edit opening balance"
                  className="text-teal-300 hover:text-white p-1 rounded cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {editingOpening ? (
              <form onSubmit={handleSaveOpening} className="mt-1.5 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="1"
                    value={openingDraft}
                    onChange={(e) => setOpeningDraft(e.target.value)}
                    aria-label="Opening balance in PKR"
                    className="w-full min-w-0 min-h-[34px] rounded-lg bg-white px-2 text-xs font-mono font-bold text-slate-900 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingConfig}
                    aria-label="Save opening balance"
                    className="min-h-[34px] min-w-[34px] rounded-lg bg-teal-500 text-white flex items-center justify-center hover:bg-teal-400 cursor-pointer shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingOpening(false)}
                    aria-label="Cancel editing opening balance"
                    className="min-h-[34px] min-w-[34px] rounded-lg bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {previousMonthClosingBalance !== null && previousMonthClosingBalance !== openingBalance && (
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={handleApplyPreviousClosingAsOpening}
                    className="text-[11px] font-medium text-teal-200 hover:text-white underline cursor-pointer text-left break-words"
                  >
                    Use prev closing (
                    {shouldMask
                      ? 'Rs. •••••'
                      : `${previousMonthClosingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(previousMonthClosingBalance), currency)}`}
                    )
                  </button>
                )}
              </form>
            ) : (
              <div className="min-w-0">
                <p className="font-display text-sm sm:text-base font-bold tabular-nums text-white mt-1 whitespace-nowrap">
                  {shouldMask
                    ? 'Rs. •••••'
                    : `${openingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(openingBalance), currency)}`}
                </p>
                {!readOnly &&
                  onSaveMonthlyConfig &&
                  openingBalance === 0 &&
                  previousMonthClosingBalance !== null &&
                  previousMonthClosingBalance !== 0 && (
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={handleApplyPreviousClosingAsOpening}
                      className="mt-1 text-[11px] font-medium text-teal-200 hover:text-white underline cursor-pointer truncate max-w-full block"
                    >
                      Carry over {fmt(Math.abs(previousMonthClosingBalance))}
                    </button>
                  )}
              </div>
            )}
          </div>

          {/* Total Income */}
          <div className="rounded-2xl bg-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300 min-w-0">
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Total Income</span>
            </div>
            <p className="font-display text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
              {fmt(totalIncome)}
            </p>
          </div>

          {/* Total Expense */}
          <div className="rounded-2xl bg-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-rose-300 min-w-0">
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span>Total Expense</span>
            </div>
            <p className="font-display text-sm sm:text-base font-bold tabular-nums text-white sm:mt-1 whitespace-nowrap">
              {fmt(totalExpense)}
            </p>
          </div>

          {/* Net Cash Flow */}
          <div className="rounded-2xl bg-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3 flex items-center justify-between gap-2 sm:block min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-teal-200 min-w-0">
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span>Net Cash Flow</span>
            </div>
            <p
              className={`font-display text-sm sm:text-base font-bold tabular-nums sm:mt-1 whitespace-nowrap ${
                netCashFlow >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {shouldMask
                ? 'Rs. •••••'
                : `${netCashFlow < 0 ? '-' : '+'}${formatCurrency(Math.abs(netCashFlow), currency)}`}
            </p>
          </div>
        </div>
      </div>

      {/* Synced Cash Flow Period Strip (Shared with Accounts) */}
      {hasFlowHorizon && (
        <section
          aria-label="Inflow and outflow period overview"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3.5 min-w-0 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Inflow &amp; Outflow · {activeRangeLabel}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Synced with Accounts · Transfers between your own accounts are excluded
              </p>
            </div>
            <div
              role="group"
              aria-label="Summary inflow and outflow time range"
              className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1"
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
                        ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/60 dark:border-emerald-900/50 px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                <ArrowDownLeft className="w-4 h-4 shrink-0" />
                <span>Total Inflow</span>
              </div>
              <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-emerald-900 dark:text-emerald-200 whitespace-nowrap">
                {fmt(syncedFlows.inflow)}
              </span>
            </div>
            <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/35 border border-rose-200/60 dark:border-rose-900/50 px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-300">
                <ArrowUpRight className="w-4 h-4 shrink-0" />
                <span>Total Outflow</span>
              </div>
              <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-rose-900 dark:text-rose-200 whitespace-nowrap">
                {fmt(syncedFlows.outflow)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Category Budgets & Visual Progress Section */}
      <section
        aria-label="Category Budgets and Spending Progress"
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden min-w-0"
      >
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-slate-800 space-y-3.5 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Category Budgets · {formatMonthLabel(selectedMonth)}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums break-words">
                Set Budget: {fmt(totalBudget)} · Actual Spent: {fmt(totalActualExpense)}
                {totalBudget > 0 && (
                  <>
                    {' '}
                    ·{' '}
                    <span
                      className={
                        totalBudget - totalActualExpense < 0
                          ? 'text-rose-700 dark:text-rose-400 font-semibold'
                          : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      }
                    >
                      {totalBudget - totalActualExpense < 0
                        ? `Over by ${fmt(Math.abs(totalBudget - totalActualExpense))}`
                        : `${fmt(totalBudget - totalActualExpense)} remaining`}
                    </span>
                  </>
                )}
              </p>
            </div>

            {!readOnly && onSaveMonthlyConfig && (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                {editingBudgets ? (
                  <>
                    {previousMonthHasBudgets && (
                      <button
                        type="button"
                        disabled={savingConfig}
                        onClick={handleCopyPreviousBudgetsIntoDrafts}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>Copy Prev Month</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={() => setEditingBudgets(false)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={handleSaveBudgets}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{savingConfig ? 'Saving...' : 'Save Budgets'}</span>
                    </button>
                  </>
                ) : (
                  <>
                    {totalBudget === 0 && previousMonthHasBudgets && (
                      <button
                        type="button"
                        disabled={savingConfig}
                        onClick={handleCopyPreviousBudgetsDirect}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Prev Budgets</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStartEditBudgets()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      <span>Edit Budgets</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Overall Monthly Budget Progress Bar */}
          {!editingBudgets && totalBudget > 0 && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-200 min-w-0">
                  Overall Monthly Budget Progress
                  {totalActualExpense !== totalBudgetedSpent && (
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      {' '}
                      · {fmt(totalBudgetedSpent)} in budgeted categories
                    </span>
                  )}
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    overallPctUsed > 100
                      ? 'text-rose-700 dark:text-rose-400'
                      : overallPctUsed >= 80
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-teal-700 dark:text-teal-400'
                  }`}
                >
                  {overallPctUsed.toFixed(0)}% spent ({fmt(totalActualExpense)} / {fmt(totalBudget)})
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Overall monthly budget progress"
                aria-valuenow={Math.min(100, Math.round(overallPctUsed))}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    overallPctUsed > 100
                      ? 'bg-rose-600'
                      : overallPctUsed >= 80
                        ? 'bg-amber-500'
                        : 'bg-teal-600'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.max(totalActualExpense > 0 ? 2 : 0, overallPctUsed))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Filter Tabs */}
          {!editingBudgets && budgetRows.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div
                role="tablist"
                aria-label="Filter category budgets"
                className="w-full sm:w-auto grid grid-cols-2 min-[430px]:inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 min-w-0"
              >
                {(
                  [
                    { id: 'active', label: 'Active' },
                    { id: 'budgeted', label: `Budgeted (${budgetedCount})` },
                    { id: 'over', label: `Over (${overBudgetCount})` },
                    { id: 'all', label: `All (${budgetRows.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={budgetFilter === tab.id}
                    onClick={() => setBudgetFilter(tab.id)}
                    className={`min-h-[36px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                      budgetFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {onOpenBreakdownTab && (
                <button
                  type="button"
                  onClick={onOpenBreakdownTab}
                  className="min-h-[34px] self-start sm:self-auto inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Full Breakdown</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Editing Mode Table */}
        {editingBudgets ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {budgetRows.map((row) => (
              <div
                key={row.category}
                className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {row.category}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Spent this month: {fmt(row.actual)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <span className="font-mono text-xs font-semibold text-slate-400">Rs.</span>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={budgetDrafts[row.category] ?? ''}
                    onChange={(e) =>
                      setBudgetDrafts((prev) => ({
                        ...prev,
                        [row.category]: e.target.value,
                      }))
                    }
                    placeholder="0"
                    aria-label={`Monthly budget for ${row.category}`}
                    className="w-28 sm:w-32 min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 sm:px-3 text-right text-sm font-mono font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        ) : visibleBudgetRows.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-2">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {budgetFilter === 'over'
                ? 'No categories are over budget'
                : budgetFilter === 'budgeted'
                  ? 'No category budgets set for this month'
                  : 'No expense budgets or actuals recorded yet'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {budgetFilter === 'over'
                ? 'All budgeted categories are currently within their monthly limits.'
                : 'Set monthly category limits to track spending progress with visual bars.'}
            </p>
            {!readOnly && onSaveMonthlyConfig && budgetFilter !== 'over' && (
              <button
                type="button"
                onClick={() => handleStartEditBudgets()}
                className="mt-2 min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Set Category Budgets</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Budget Progress Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-3 pl-5 pr-3">Category</th>
                    <th className="py-3 px-3 text-right">Budget</th>
                    <th className="py-3 px-3 text-right">Spent</th>
                    <th className="py-3 px-3 text-right">Remaining / Over</th>
                    <th className="py-3 px-4 min-w-[230px]">Budget Progress</th>
                    <th className="py-3 pl-3 pr-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {visibleBudgetRows.map((row) => {
                    const tone = getProgressTone(row.budget, row.pctUsed);
                    const hasSubs = row.subcategories.length > 0;
                    const isExpanded = Boolean(expandedCategories[row.category]);
                    const barWidth =
                      row.budget > 0
                        ? Math.min(100, Math.max(row.actual > 0 ? 3 : 0, row.pctUsed))
                        : row.actual > 0
                          ? 100
                          : 0;

                    return (
                      <React.Fragment key={row.category}>
                        <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="flex items-center gap-2">
                              {hasSubs ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandCategory(row.category)}
                                  aria-expanded={isExpanded}
                                  aria-label={`Toggle ${row.category} subcategories`}
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                                >
                                  <ChevronDown
                                    className={`w-4 h-4 transition-transform ${
                                      isExpanded ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>
                              ) : (
                                <span className="w-7 shrink-0" aria-hidden="true" />
                              )}
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-900 dark:text-white block truncate">
                                  {row.category}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {row.txCount} {row.txCount === 1 ? 'entry' : 'entries'}
                                  {hasSubs && ` · ${row.subcategories.length} sub`}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {row.budget > 0 ? (
                              fmt(row.budget)
                            ) : !readOnly && onSaveMonthlyConfig ? (
                              <button
                                type="button"
                                onClick={() => handleStartEditBudgets(row.category)}
                                className="text-xs font-sans font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                              >
                                Set budget
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                            {fmt(row.actual)}
                          </td>

                          <td
                            className={`py-3.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              row.budget === 0
                                ? 'text-slate-400 dark:text-slate-500'
                                : row.variance < 0
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {row.budget === 0
                              ? '—'
                              : shouldMask
                                ? 'Rs. •••••'
                                : `${row.variance < 0 ? '-' : '+'}${formatCurrency(Math.abs(row.variance), currency)}`}
                          </td>

                          {/* Visual Progress Bar Cell */}
                          <td className="py-3.5 px-4">
                            {row.budget > 0 ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className={`font-mono font-bold tabular-nums ${tone.textClass}`}>
                                    {row.pctUsed.toFixed(0)}% spent
                                  </span>
                                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                    {fmt(row.actual)} / {fmt(row.budget)}
                                  </span>
                                </div>
                                <div
                                  role="progressbar"
                                  aria-label={`${row.category} budget spent percentage`}
                                  aria-valuenow={Math.min(100, Math.round(row.pctUsed))}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                                >
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${tone.barClass}`}
                                    style={{ width: `${barWidth}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-500">
                                  <span>No limit set</span>
                                  {row.actual > 0 && (
                                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                      {fmt(row.actual)} spent
                                    </span>
                                  )}
                                </div>
                                <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-slate-300 dark:bg-slate-600 transition-all duration-300"
                                    style={{ width: `${row.actual > 0 ? 18 : 0}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 pl-3 pr-5 text-right text-xs font-semibold whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 ${tone.textClass}`}>
                              {tone.level === 'over' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                              {tone.level === 'warn' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                              {tone.level === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                              <span>{tone.statusText}</span>
                            </span>
                          </td>
                        </tr>

                        {isExpanded && hasSubs && (
                          <tr className="bg-slate-50/70 dark:bg-slate-950/40">
                            <td colSpan={6} className="py-3 pl-14 pr-5">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                    Subcategories in {row.category}
                                  </span>
                                  {onSelectCategory && (
                                    <button
                                      type="button"
                                      onClick={() => onSelectCategory(row.category, 'expense')}
                                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                    >
                                      <span>View {row.txCount} transactions</span>
                                      <ArrowRight className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                  {row.subcategories.map((sub) => (
                                    <div
                                      key={sub.name}
                                      className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs"
                                    >
                                      <span className="text-slate-700 dark:text-slate-200 font-medium truncate">
                                        {sub.name}{' '}
                                        <span className="text-slate-400">({sub.count})</span>
                                      </span>
                                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                                        {fmt(sub.amount)}{' '}
                                        <span className="text-slate-400 font-normal">
                                          · {sub.pctOfCategory.toFixed(0)}%
                                        </span>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-950/70 border-t-2 border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    <td className="py-3 pl-5 pr-3">Total</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {fmt(totalBudget)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {fmt(totalActualExpense)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                        totalBudget - totalActualExpense < 0
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {totalBudget > 0
                        ? shouldMask
                          ? 'Rs. •••••'
                          : `${totalBudget - totalActualExpense < 0 ? '-' : '+'}${formatCurrency(
                              Math.abs(totalBudget - totalActualExpense),
                              currency
                            )}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                      {totalBudget > 0 ? `${overallPctUsed.toFixed(0)}% of total budget spent` : '—'}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {totalBudget > 0 ? `${overallPctUsed.toFixed(0)}%` : '—'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile Stacked Category Budget Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {visibleBudgetRows.map((row) => {
                const tone = getProgressTone(row.budget, row.pctUsed);
                const hasSubs = row.subcategories.length > 0;
                const isExpanded = Boolean(expandedCategories[row.category]);
                const barWidth =
                  row.budget > 0
                    ? Math.min(100, Math.max(row.actual > 0 ? 3 : 0, row.pctUsed))
                    : row.actual > 0
                      ? 18
                      : 0;

                return (
                  <div key={row.category} className="p-4 space-y-2.5 min-w-0">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {row.category}
                          </span>
                          {hasSubs && (
                            <button
                              type="button"
                              onClick={() => toggleExpandCategory(row.category)}
                              aria-expanded={isExpanded}
                              aria-label={`Toggle ${row.category} subcategories`}
                              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                            >
                              <ChevronDown
                                className={`w-4 h-4 transition-transform ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums break-words">
                          {row.txCount} {row.txCount === 1 ? 'entry' : 'entries'}
                          {row.budget > 0 && (
                            <>
                              {' '}
                              ·{' '}
                              <span
                                className={
                                  row.variance < 0
                                    ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                    : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                }
                              >
                                {row.variance < 0
                                  ? `Over by ${fmt(Math.abs(row.variance))}`
                                  : `${fmt(row.variance)} left`}
                              </span>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <span className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap ${tone.textClass}`}>
                          {tone.level === 'over' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                          {tone.level === 'warn' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                          {tone.level === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                          <span>{tone.statusText}</span>
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                        <span className={`font-mono font-bold tabular-nums ${tone.textClass}`}>
                          {row.budget > 0 ? `${row.pctUsed.toFixed(0)}% spent` : 'No budget set'}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {fmt(row.actual)}
                          {row.budget > 0 && (
                            <span className="text-slate-400 font-normal"> / {fmt(row.budget)}</span>
                          )}
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${row.category} budget spent percentage`}
                        aria-valuenow={row.budget > 0 ? Math.min(100, Math.round(row.pctUsed)) : 0}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${tone.barClass}`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>

                    {isExpanded && hasSubs && (
                      <div className="pt-1.5 space-y-1.5">
                        {row.subcategories.map((sub) => (
                          <div
                            key={sub.name}
                            className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-xs min-w-0"
                          >
                            <span className="text-slate-700 dark:text-slate-200 truncate min-w-0 flex-1">
                              {sub.name} ({sub.count})
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white shrink-0">
                              {fmt(sub.amount)} · {sub.pctOfCategory.toFixed(0)}%
                            </span>
                          </div>
                        ))}
                        {onSelectCategory && (
                          <button
                            type="button"
                            onClick={() => onSelectCategory(row.category, 'expense')}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 pt-1 cursor-pointer"
                          >
                            <span>View entries in Transactions</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="p-4 bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <span>Total ({totalBudget > 0 ? `${overallPctUsed.toFixed(0)}% spent` : 'No budgets'})</span>
                <span className="font-mono tabular-nums">
                  {fmt(totalActualExpense)} / {fmt(totalBudget)}
                </span>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Categorized Income & Top Expense Snapshot */}
      {monthEntries.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          {/* Income by Category */}
          <section
            aria-label="Categorized Income"
            className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4 min-w-0 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <ArrowDownLeft className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                    Income by Category
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    Total: {fmt(totalIncome)}
                  </p>
                </div>
              </div>
            </div>

            {incomeCategoriesSummary.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                No income entries recorded for {formatMonthLabel(selectedMonth)}.
              </p>
            ) : (
              <div className="space-y-3">
                {incomeCategoriesSummary.map((item, idx) => {
                  const mixKey = `inc-${item.category}`;
                  const isHovered = hoveredMixKey === mixKey;
                  return (
                    <div
                      key={item.category}
                      onMouseEnter={() => setHoveredMixKey(mixKey)}
                      onMouseLeave={() =>
                        setHoveredMixKey((prev) => (prev === mixKey ? null : prev))
                      }
                      className="relative space-y-1.5 min-w-0 rounded-xl -mx-1.5 px-1.5 py-1 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <AnimatePresence>
                        {isHovered && (
                          <motion.div
                            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.14 }}
                            role="tooltip"
                            className="pointer-events-none hidden sm:flex items-center gap-2 absolute right-2 -top-7 z-30 rounded-lg bg-slate-900 dark:bg-slate-800 text-white border border-slate-700/80 px-2.5 py-1 text-[11px] shadow-lg whitespace-nowrap font-mono tabular-nums"
                          >
                            <span className="font-sans font-semibold text-slate-200">{item.category}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-emerald-300 font-bold">{fmt(item.amount)}</span>
                            <span className="text-slate-400">({item.percent.toFixed(1)}%)</span>
                          </motion.div>
                        )}
                      </AnimatePresence>
                      <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                        <button
                          type="button"
                          disabled={!onSelectCategory}
                          onFocus={() => setHoveredMixKey(mixKey)}
                          onBlur={() =>
                            setHoveredMixKey((prev) => (prev === mixKey ? null : prev))
                          }
                          onClick={() => onSelectCategory?.(item.category, 'income')}
                          className={`min-w-0 flex-1 font-semibold text-slate-900 dark:text-white truncate text-left ${
                            onSelectCategory ? 'hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer' : ''
                          }`}
                        >
                          {item.category}{' '}
                          <span className="text-slate-400 font-normal">({item.count})</span>
                        </button>
                        <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                          {fmt(item.amount)}{' '}
                          <span className="text-slate-400 font-normal">
                            · {item.percent.toFixed(0)}%
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <motion.div
                          key={`${selectedMonth}-incbar-${item.category}`}
                          initial={prefersReducedMotion ? false : { scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{
                            duration: 0.34,
                            delay: prefersReducedMotion ? 0 : Math.min(idx * 0.035, 0.2),
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="h-full rounded-full bg-emerald-600"
                          style={{ width: `${Math.max(3, item.percent)}%`, originX: 0 }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Top Expense Categories Share */}
          <section
            aria-label="Categorized Expenses Share"
            className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4 min-w-0 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <Tag className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                    Spending Mix by Category
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    Total: {fmt(totalExpense)}
                  </p>
                </div>
              </div>
              {onOpenBreakdownTab && (
                <button
                  type="button"
                  onClick={onOpenBreakdownTab}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Analytics →
                </button>
              )}
            </div>

            {totalExpense === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                No expenses recorded for {formatMonthLabel(selectedMonth)}.
              </p>
            ) : (
              <div className="space-y-3">
                {budgetRows
                  .filter((r) => r.actual > 0)
                  .sort((a, b) => b.actual - a.actual)
                  .slice(0, 6)
                  .map((item, idx) => {
                    const share = totalExpense > 0 ? (item.actual / totalExpense) * 100 : 0;
                    const mixKey = `exp-${item.category}`;
                    const isHovered = hoveredMixKey === mixKey;
                    return (
                      <div
                        key={item.category}
                        onMouseEnter={() => setHoveredMixKey(mixKey)}
                        onMouseLeave={() =>
                          setHoveredMixKey((prev) => (prev === mixKey ? null : prev))
                        }
                        className="relative space-y-1.5 min-w-0 rounded-xl -mx-1.5 px-1.5 py-1 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <AnimatePresence>
                          {isHovered && (
                            <motion.div
                              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.14 }}
                              role="tooltip"
                              className="pointer-events-none hidden sm:flex items-center gap-2 absolute right-2 -top-7 z-30 rounded-lg bg-slate-900 dark:bg-slate-800 text-white border border-slate-700/80 px-2.5 py-1 text-[11px] shadow-lg whitespace-nowrap font-mono tabular-nums"
                            >
                              <span className="font-sans font-semibold text-slate-200">{item.category}</span>
                              <span className="text-slate-400">·</span>
                              <span className="text-teal-300 font-bold">{fmt(item.actual)}</span>
                              <span className="text-slate-400">({share.toFixed(1)}%)</span>
                              {item.budget > 0 && (
                                <>
                                  <span className="text-slate-400">·</span>
                                  <span className={item.actual > item.budget ? 'text-rose-300' : 'text-emerald-300'}>
                                    {item.pctUsed.toFixed(0)}% of budget
                                  </span>
                                </>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                        <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                          <button
                            type="button"
                            disabled={!onSelectCategory}
                            onFocus={() => setHoveredMixKey(mixKey)}
                            onBlur={() =>
                              setHoveredMixKey((prev) => (prev === mixKey ? null : prev))
                            }
                            onClick={() => onSelectCategory?.(item.category, 'expense')}
                            className={`min-w-0 flex-1 font-semibold text-slate-900 dark:text-white truncate text-left ${
                              onSelectCategory ? 'hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer' : ''
                            }`}
                          >
                            {item.category}{' '}
                            <span className="text-slate-400 font-normal">({item.txCount})</span>
                          </button>
                          <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                            {fmt(item.actual)}{' '}
                            <span className="text-slate-400 font-normal">· {share.toFixed(0)}%</span>
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <motion.div
                            key={`${selectedMonth}-expbar-${item.category}`}
                            initial={prefersReducedMotion ? false : { scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{
                              duration: 0.34,
                              delay: prefersReducedMotion ? 0 : Math.min(idx * 0.035, 0.2),
                              ease: [0.16, 1, 0.3, 1],
                            }}
                            className="h-full rounded-full bg-teal-700"
                            style={{ width: `${Math.max(3, share)}%`, originX: 0 }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Accounts Overview Strip */}
      {(!readOnly || viewerMode) && sortedAccountSummaries && sortedAccountSummaries.length > 0 && (
        <section
          aria-label="Accounts and Live PKR Balances"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm min-w-0 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                <Landmark className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Accounts &amp; Balances (PKR)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums break-words">
                  Total across {sortedAccountSummaries.length} accounts:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white whitespace-nowrap">
                    {shouldMask
                      ? 'Rs. •••••'
                      : `${(totalAccountsBalance ?? 0) < 0 ? '-' : ''}${formatCurrency(Math.abs(totalAccountsBalance ?? 0), currency)}`}
                  </strong>
                </p>
              </div>
            </div>

            {onOpenAccountsTab && (
              <button
                type="button"
                onClick={onOpenAccountsTab}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{readOnly ? 'View Accounts' : 'Manage Accounts'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {sortedAccountSummaries.slice(0, 8).map((acc) => {
              const totalCount = acc.transactionCount + acc.loanCount;
              const brand = getAccountBrandTheme(acc.name, acc.accountType);
              return (
                <button
                  key={acc.id || acc.name}
                  type="button"
                  onClick={() => onSelectAccount?.(acc.name)}
                  style={{ borderColor: isDark ? brand.borderDark : brand.borderLight }}
                  className="w-full min-w-0 text-left rounded-2xl border bg-white dark:bg-slate-900 hover:shadow-sm transition-all cursor-pointer group overflow-hidden flex flex-col"
                >
                  <div
                    className="h-[3px] w-full shrink-0"
                    style={{ background: brand.topBarBackground }}
                    aria-hidden="true"
                  />
                  <div
                    className="px-3.5 py-2.5 border-b border-slate-100/80 dark:border-slate-800/80 flex items-center justify-between gap-2 min-w-0"
                    style={{ backgroundColor: isDark ? brand.headerTintDark : brand.headerTintLight }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AccountBrandLogo
                        accountName={acc.name}
                        accountType={acc.accountType}
                        size={20}
                      />
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {acc.name}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {totalCount}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex-1">
                    <p
                      className={`font-mono text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                        acc.currentBalance < 0
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {shouldMask
                        ? 'Rs. •••••'
                        : `${acc.currentBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(acc.currentBalance), currency)}`}
                    </p>
                    <div className={`mt-1.5 flex items-center gap-1 text-[11px] font-semibold ${brand.accentTextClass}`}>
                      <span>View transactions</span>
                      <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5 shrink-0" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Waqas Loan Summary Strip */}
      {showLoanSummary && loanStats && (
        <section
          aria-label="Waqas Loan Summary"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm min-w-0 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                <HandCoins className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Waqas Loan Summary
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {loanStats.count} {loanStats.count === 1 ? 'entry' : 'entries'} tracked
                </p>
              </div>
            </div>

            {onOpenLoanTab && (
              <button
                type="button"
                onClick={onOpenLoanTab}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Open Loan Ledger</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 px-4 py-3 min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                Received (Income)
              </p>
              <p className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1 truncate">
                {fmt(loanStats.totalRepaid)}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 px-4 py-3 min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                Repaid (Outflow)
              </p>
              <p className="font-mono text-base font-bold tabular-nums text-rose-700 dark:text-rose-400 mt-1 truncate">
                {fmt(loanStats.totalLent)}
              </p>
            </div>
            <div className="rounded-2xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200/70 dark:border-teal-800 px-4 py-3 min-w-0">
              <p className="text-xs font-medium text-teal-800 dark:text-teal-300 truncate">
                Outstanding Balance
              </p>
              <p
                className={`font-mono text-base font-bold tabular-nums mt-1 truncate ${
                  loanStats.outstandingBalance > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : loanStats.outstandingBalance < 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                }`}
              >
                {shouldMask
                  ? 'Rs. •••••'
                  : `${loanStats.outstandingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(loanStats.outstandingBalance), currency)}`}
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
