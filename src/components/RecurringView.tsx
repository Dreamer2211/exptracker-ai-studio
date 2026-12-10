import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import {
  buildDeterministicRecurringEntryId,
  computeRecurringMonthlyEquivalent,
  generateOccurrenceDatesForRule,
} from '../services/ledgerService';
import type { LedgerEntry, MonthlyConfig, RecurringRule } from '../types';
import {
  formatCurrency,
  formatMonthLabel,
  formatShortMonthLabel,
  getCurrentMonthKey,
  getMonthEndISO,
  getTodayISO,
  shiftMonthKey,
} from '../utils/formatters';

interface RecurringViewProps {
  rules: RecurringRule[];
  entries: LedgerEntry[];
  monthlyConfigs: Record<string, MonthlyConfig>;
  selectedMonth: string;
  currency: string;
  readOnly?: boolean;
  onAddNew: () => void;
  onEdit: (rule: RecurringRule) => void;
  onToggleActive: (rule: RecurringRule, active: boolean) => Promise<void>;
  onDelete: (rule: RecurringRule, deleteFutureEntries: boolean) => Promise<void>;
  onSyncNow: () => Promise<number>;
  onOpenMonthSummary: (monthKey: string) => void;
  onOpenMonthTransactions: (monthKey: string) => void;
}

type RuleFilter = 'all' | 'active' | 'paused' | 'income' | 'expense';

interface ForecastMonthRow {
  monthKey: string;
  label: string;
  shortLabel: string;
  openingBalance: number;
  projectedIncome: number;
  projectedExpense: number;
  netCashFlow: number;
  projectedClosing: number;
  entryCount: number;
  unpopulatedEstimateCount: number;
}

function formatFrequencySummary(rule: RecurringRule): string {
  const interval = Math.max(1, rule.interval || 1);
  if (interval === 1) {
    if (rule.frequency === 'daily') return 'Daily';
    if (rule.frequency === 'weekly') return 'Weekly';
    return 'Monthly';
  }
  const unit =
    rule.frequency === 'daily'
      ? 'days'
      : rule.frequency === 'weekly'
        ? 'weeks'
        : 'months';
  return `Every ${interval} ${unit}`;
}

export const RecurringView: React.FC<RecurringViewProps> = ({
  rules,
  entries,
  monthlyConfigs,
  selectedMonth,
  currency,
  readOnly = false,
  onAddNew,
  onEdit,
  onToggleActive,
  onDelete,
  onSyncNow,
  onOpenMonthSummary,
  onOpenMonthTransactions,
}) => {
  const { maskBalances } = useAppPreferences();
  const displayAmount = (val: number) => (maskBalances ? 'Rs. •••••' : formatCurrency(val, currency));

  const [forecastHorizon, setForecastHorizon] = useState<3 | 6 | 12>(6);
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const todayISO = getTodayISO();
  const currentMonthKey = getCurrentMonthKey();

  const activeRules = useMemo(() => rules.filter((r) => r.active), [rules]);

  const recurringKpis = useMemo(() => {
    let monthlyIncome = 0;
    let monthlyExpense = 0;
    for (const rule of activeRules) {
      const equiv = computeRecurringMonthlyEquivalent(rule);
      if (rule.type === 'income') {
        monthlyIncome += equiv;
      } else {
        monthlyExpense += equiv;
      }
    }
    return {
      activeCount: activeRules.length,
      pausedCount: rules.length - activeRules.length,
      monthlyIncome: Math.round(monthlyIncome),
      monthlyExpense: Math.round(monthlyExpense),
      monthlyNet: Math.round(monthlyIncome - monthlyExpense),
    };
  }, [rules, activeRules]);

  // Build rolling cash-flow forecast from current month forward
  const forecastData = useMemo(() => {
    const startMonth = currentMonthKey;
    const months = Array.from({ length: forecastHorizon }, (_, idx) =>
      shiftMonthKey(startMonth, idx)
    );
    const horizonEndISO = getMonthEndISO(months[months.length - 1]);
    const existingEntryIds = new Set(entries.map((e) => e.id));

    // Also include unpopulated active recurring estimates if forecastHorizon > rule.forecastMonths
    const virtualByMonth = new Map<
      string,
      { income: number; expense: number; count: number }
    >();
    for (const rule of activeRules) {
      const skippedSet = new Set(rule.skippedDates || []);
      const dates = generateOccurrenceDatesForRule(rule, horizonEndISO, 600);
      for (const d of dates) {
        if (skippedSet.has(d)) continue;
        const detId = buildDeterministicRecurringEntryId(rule.id, d);
        if (existingEntryIds.has(detId)) continue;
        const mKey = d.slice(0, 7);
        const slot = virtualByMonth.get(mKey) || { income: 0, expense: 0, count: 0 };
        if (rule.type === 'income') slot.income += rule.amount;
        else slot.expense += rule.amount;
        slot.count += 1;
        virtualByMonth.set(mKey, slot);
      }
    }

    const rows: ForecastMonthRow[] = [];
    let rollingBalance = monthlyConfigs[startMonth]?.openingBalance || 0;

    for (let i = 0; i < months.length; i += 1) {
      const mKey = months[i];
      const savedConfig = monthlyConfigs[mKey];
      const openingBalance =
        i === 0
          ? savedConfig?.openingBalance || 0
          : savedConfig && savedConfig.openingBalance !== 0
            ? savedConfig.openingBalance
            : rollingBalance;

      const mEntries = entries.filter(
        (e) =>
          e.monthKey === mKey &&
          e.type !== 'transfer' &&
          e.category.trim().toLowerCase() !== 'transfer'
      );
      const loggedIncome = mEntries
        .filter((e) => e.type === 'income')
        .reduce((s, e) => s + e.amount, 0);
      const loggedExpense = mEntries
        .filter((e) => e.type === 'expense')
        .reduce((s, e) => s + e.amount, 0);

      const virtual = virtualByMonth.get(mKey);
      const projectedIncome = Math.round((loggedIncome + (virtual?.income || 0)) * 100) / 100;
      const projectedExpense = Math.round((loggedExpense + (virtual?.expense || 0)) * 100) / 100;
      const netCashFlow = Math.round((projectedIncome - projectedExpense) * 100) / 100;
      const projectedClosing = Math.round((openingBalance + netCashFlow) * 100) / 100;

      rollingBalance = projectedClosing;

      rows.push({
        monthKey: mKey,
        label: formatMonthLabel(mKey),
        shortLabel: formatShortMonthLabel(mKey),
        openingBalance,
        projectedIncome,
        projectedExpense,
        netCashFlow,
        projectedClosing,
        entryCount: mEntries.length,
        unpopulatedEstimateCount: virtual?.count || 0,
      });
    }

    const maxBarValue = Math.max(
      1,
      ...rows.map((r) => Math.max(r.projectedIncome, r.projectedExpense))
    );
    const totalProjectedIncome = rows.reduce((s, r) => s + r.projectedIncome, 0);
    const totalProjectedExpense = rows.reduce((s, r) => s + r.projectedExpense, 0);
    const endingProjectedBalance =
      rows.length > 0 ? rows[rows.length - 1].projectedClosing : 0;

    return {
      rows,
      maxBarValue,
      totalProjectedIncome,
      totalProjectedExpense,
      endingProjectedBalance,
    };
  }, [currentMonthKey, forecastHorizon, entries, activeRules, monthlyConfigs]);

  const nextOccurrenceByRule = useMemo(() => {
    const horizonEnd = getMonthEndISO(shiftMonthKey(currentMonthKey, 12));
    const map = new Map<string, { nextDate: string | null; generatedCount: number }>();
    for (const rule of rules) {
      const skipped = new Set(rule.skippedDates || []);
      const dates = generateOccurrenceDatesForRule(rule, horizonEnd, 450).filter(
        (d) => !skipped.has(d)
      );
      const nextDate = dates.find((d) => d >= todayISO) || null;
      const generatedCount = entries.filter(
        (e) => e.recurringRuleId === rule.id || e.id.startsWith(`rec_${rule.id}_`)
      ).length;
      map.set(rule.id, { nextDate, generatedCount });
    }
    return map;
  }, [rules, entries, currentMonthKey, todayISO]);

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rules.filter((r) => {
      if (ruleFilter === 'active' && !r.active) return false;
      if (ruleFilter === 'paused' && r.active) return false;
      if (ruleFilter === 'income' && r.type !== 'income') return false;
      if (ruleFilter === 'expense' && r.type !== 'expense') return false;
      if (q) {
        const hay = `${r.title} ${r.category} ${r.subcategory || ''} ${r.paymentMethod} ${r.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rules, ruleFilter, searchQuery]);

  const handleSyncClick = async () => {
    if (readOnly) return;
    setSyncing(true);
    setActionError(null);
    setSyncStatus(null);
    try {
      const created = await onSyncNow();
      setSyncStatus(
        created > 0
          ? `Populated ${created} upcoming ${created === 1 ? 'entry' : 'entries'} across future months.`
          : 'All upcoming recurring entries are already up to date.'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to sync recurring entries.');
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleRule = async (rule: RecurringRule) => {
    if (readOnly) return;
    setBusyRuleId(rule.id);
    setActionError(null);
    try {
      await onToggleActive(rule, !rule.active);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update schedule status.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteRule = async (rule: RecurringRule, deleteFutureEntries: boolean) => {
    if (readOnly) return;
    setBusyRuleId(rule.id);
    setActionError(null);
    try {
      await onDelete(rule, deleteFutureEntries);
      setConfirmDeleteRuleId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete recurring schedule.');
    } finally {
      setBusyRuleId(null);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Forecast Hero Card */}
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 p-4 sm:p-6 text-white shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-200/90">
              <TrendingUp className="w-4 h-4 shrink-0" />
              <span className="truncate">{forecastHorizon}-Month Projected Balance</span>
            </div>
            <p className="font-display text-2xl min-[380px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5 break-words">
              {maskBalances
                ? 'Rs. •••••'
                : `${forecastData.endingProjectedBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(forecastData.endingProjectedBalance), currency)}`}
            </p>
            <p className="text-xs text-slate-300 mt-1 tabular-nums break-words">
              By {forecastData.rows[forecastData.rows.length - 1]?.label} · Projected inflow{' '}
              {maskBalances ? 'Rs. •••••' : `+${formatCurrency(forecastData.totalProjectedIncome, currency)}`} vs outflow{' '}
              {maskBalances ? 'Rs. •••••' : `-${formatCurrency(forecastData.totalProjectedExpense, currency)}`}
            </p>
          </div>

          {!readOnly && (
            <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncing || activeRules.length === 0}
                onClick={handleSyncClick}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-teal-100 hover:bg-white/20 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Populating...' : 'Populate Future Months'}</span>
              </button>
              <button
                type="button"
                onClick={onAddNew}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Recurring</span>
              </button>
            </div>
          )}
        </div>

        {/* 4 Recurring KPI Tiles */}
        <div className="mt-5 grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <span className="text-xs font-medium text-slate-300 block truncate">Active Schedules</span>
            <p className="font-display text-lg font-bold tabular-nums text-white mt-1 truncate">
              {recurringKpis.activeCount}
              {recurringKpis.pausedCount > 0 && (
                <span className="text-xs font-normal text-slate-300 ml-1.5">
                  ({recurringKpis.pausedCount} paused)
                </span>
              )}
            </p>
          </div>

          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <div className="flex items-center gap-1 text-xs font-medium text-emerald-300 min-w-0">
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Est. Monthly Income</span>
            </div>
            <p className="font-mono text-base sm:text-lg font-bold tabular-nums text-white mt-1 truncate">
              {displayAmount(recurringKpis.monthlyIncome)}
            </p>
          </div>

          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <div className="flex items-center gap-1 text-xs font-medium text-rose-300 min-w-0">
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Est. Monthly Expense</span>
            </div>
            <p className="font-mono text-base sm:text-lg font-bold tabular-nums text-white mt-1 truncate">
              {displayAmount(recurringKpis.monthlyExpense)}
            </p>
          </div>

          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <span className="text-xs font-medium text-teal-200 block truncate">Monthly Recurring Net</span>
            <p
              className={`font-mono text-base sm:text-lg font-bold tabular-nums mt-1 truncate ${
                recurringKpis.monthlyNet >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {maskBalances
                ? 'Rs. •••••'
                : `${recurringKpis.monthlyNet < 0 ? '-' : '+'}${formatCurrency(Math.abs(recurringKpis.monthlyNet), currency)}`}
            </p>
          </div>
        </div>
      </section>

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200"
        >
          {actionError}
        </div>
      )}

      {syncStatus && (
        <div
          role="status"
          className="rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-4 py-3 text-xs font-semibold text-teal-900 dark:text-teal-200"
        >
          {syncStatus}
        </div>
      )}

      {/* Multi-Month Financial Forecast Section */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden min-w-0">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3 className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Financial Cash Flow Forecast
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Includes logged entries, auto-populated recurring items, and rolling closing balances
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Forecast horizon"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 w-full sm:w-auto"
          >
            {([3, 6, 12] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setForecastHorizon(h)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  forecastHorizon === h
                    ? 'bg-white dark:bg-slate-700 text-teal-800 dark:text-teal-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {h} Months
              </button>
            ))}
          </div>
        </div>

        {/* Visual Forecast Chart */}
        <div className="px-4 sm:px-5 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 min-w-0">
          <div className="flex items-center justify-end gap-4 text-xs font-medium text-slate-600 dark:text-slate-300 mb-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
              Projected Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
              Projected Expense
            </span>
          </div>

          <div className="overflow-x-auto pb-1">
            <div
              className="grid gap-1.5 sm:gap-3 items-end h-44 pt-2"
              style={{
                gridTemplateColumns: `repeat(${forecastData.rows.length}, minmax(0, 1fr))`,
                minWidth: forecastData.rows.length > 6 ? '540px' : undefined,
              }}
            >
              {forecastData.rows.map((row) => {
                const incH =
                  row.projectedIncome > 0
                    ? Math.max(6, (row.projectedIncome / forecastData.maxBarValue) * 100)
                    : 0;
                const expH =
                  row.projectedExpense > 0
                    ? Math.max(6, (row.projectedExpense / forecastData.maxBarValue) * 100)
                    : 0;
                const isSelected = row.monthKey === selectedMonth;
                return (
                  <button
                    key={row.monthKey}
                    type="button"
                    onClick={() => onOpenMonthSummary(row.monthKey)}
                    title={
                      maskBalances
                        ? row.label
                        : `${row.label} · Income ${formatCurrency(row.projectedIncome, currency)} · Expense ${formatCurrency(row.projectedExpense, currency)} · Closing ${formatCurrency(row.projectedClosing, currency)}`
                    }
                    className={`flex flex-col items-center h-full justify-end gap-1.5 rounded-xl px-1 py-1.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/70 dark:bg-teal-950/50 ring-1 ring-teal-200 dark:ring-teal-800'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="w-full flex items-end justify-center gap-1 flex-1">
                      <div
                        className="w-2.5 sm:w-3.5 rounded-t-md bg-emerald-600 transition-all duration-300"
                        style={{ height: `${incH}%` }}
                      />
                      <div
                        className="w-2.5 sm:w-3.5 rounded-t-md bg-rose-500 transition-all duration-300"
                        style={{ height: `${expH}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] sm:text-[11px] whitespace-nowrap ${
                        isSelected
                          ? 'font-bold text-teal-700 dark:text-teal-300'
                          : 'font-medium text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {row.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Desktop Forecast Breakdown Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 pl-5 pr-3">Month</th>
                <th className="py-3 px-3 text-right">Opening Balance</th>
                <th className="py-3 px-3 text-right">Projected Income</th>
                <th className="py-3 px-3 text-right">Projected Expense</th>
                <th className="py-3 px-3 text-right">Net Cash Flow</th>
                <th className="py-3 px-4 text-right">Projected Closing</th>
                <th className="py-3 pl-3 pr-5 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {forecastData.rows.map((row, idx) => {
                const isCurrent = idx === 0;
                return (
                  <tr
                    key={row.monthKey}
                    className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                      row.monthKey === selectedMonth ? 'bg-teal-50/35 dark:bg-teal-950/30' : ''
                    }`}
                  >
                    <td className="py-3 pl-5 pr-3">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {row.label}
                      </span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {isCurrent ? 'Current month' : 'Forecast'} · {row.entryCount}{' '}
                        {row.entryCount === 1 ? 'entry' : 'entries'}
                        {row.unpopulatedEstimateCount > 0 &&
                          ` (+${row.unpopulatedEstimateCount} projected)`}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {maskBalances
                        ? 'Rs. •••••'
                        : `${row.openingBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(row.openingBalance), currency)}`}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {maskBalances ? 'Rs. •••••' : `+${formatCurrency(row.projectedIncome, currency)}`}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400 whitespace-nowrap">
                      {maskBalances ? 'Rs. •••••' : `-${formatCurrency(row.projectedExpense, currency)}`}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        row.netCashFlow >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {maskBalances
                        ? 'Rs. •••••'
                        : `${row.netCashFlow < 0 ? '-' : '+'}${formatCurrency(Math.abs(row.netCashFlow), currency)}`}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                        row.projectedClosing >= 0 ? 'text-slate-900 dark:text-white' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {maskBalances
                        ? 'Rs. •••••'
                        : `${row.projectedClosing < 0 ? '-' : ''}${formatCurrency(Math.abs(row.projectedClosing), currency)}`}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenMonthTransactions(row.monthKey)}
                        className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        View Entries →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Forecast Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {forecastData.rows.map((row, idx) => (
            <div key={row.monthKey} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{row.label}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {idx === 0 ? 'Current month' : 'Forecast'} · {row.entryCount} logged
                    {row.unpopulatedEstimateCount > 0 && ` (+${row.unpopulatedEstimateCount} projected)`}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[11px] text-slate-400 block">Projected Closing</span>
                  <span
                    className={`font-mono text-sm font-extrabold tabular-nums ${
                      row.projectedClosing < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {maskBalances
                      ? 'Rs. •••••'
                      : `${row.projectedClosing < 0 ? '-' : ''}${formatCurrency(Math.abs(row.projectedClosing), currency)}`}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  In {maskBalances ? 'Rs. •••••' : `+${formatCurrency(row.projectedIncome, currency)}`}
                </span>
                <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                  Out {maskBalances ? 'Rs. •••••' : `-${formatCurrency(row.projectedExpense, currency)}`}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenMonthTransactions(row.monthKey)}
                  className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  View →
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recurring Rules Manager */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden min-w-0">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              Recurring Schedules
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {rules.length} {rules.length === 1 ? 'schedule' : 'schedules'} configured · Future
              months populate automatically
            </p>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={onAddNew}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Add Schedule</span>
            </button>
          )}
        </div>

        {rules.length > 0 && (
          <div className="px-4 sm:px-5 py-3 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, category, or account..."
                aria-label="Search recurring schedules"
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 w-full sm:w-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'paused', label: 'Paused' },
                  { id: 'income', label: 'Income' },
                  { id: 'expense', label: 'Expense' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRuleFilter(t.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    ruleFilter === t.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {filteredRules.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-2">
              <Repeat className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {rules.length === 0 ? 'No recurring transactions yet' : 'No matching recurring schedules'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
              {rules.length === 0
                ? 'Define daily, weekly, or monthly rules such as rent, salary, internet bills, or travel passes to automatically populate future months and forecast cash flow.'
                : 'Try adjusting your search or filter tabs.'}
            </p>
            {!readOnly && rules.length === 0 && (
              <button
                type="button"
                onClick={onAddNew}
                className="mt-3 min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Schedule</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredRules.map((rule) => {
              const isIncome = rule.type === 'income';
              const meta = nextOccurrenceByRule.get(rule.id);
              const sub = (rule.subcategory || '').trim();
              const catLabel = sub ? `${rule.category} · ${sub}` : rule.category;
              const isBusy = busyRuleId === rule.id;
              const isConfirmingDel = confirmDeleteRuleId === rule.id;

              return (
                <div
                  key={rule.id}
                  className={`p-4 sm:px-5 space-y-2.5 transition-colors ${
                    rule.active
                      ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      : 'bg-slate-50/50 dark:bg-slate-950/30 opacity-80'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                          !rule.active
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            : isIncome
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="w-5 h-5" />
                        ) : (
                          <ArrowUpRight className="w-5 h-5" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {rule.title}
                          </h3>
                          <span
                            className={`text-xs font-semibold ${
                              rule.active ? 'text-teal-700 dark:text-teal-400' : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            · {rule.active ? 'Active' : 'Paused'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                          {formatFrequencySummary(rule)} · {catLabel} · {rule.paymentMethod}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                            <span>
                              Starts {rule.startDate}
                              {rule.endDate ? ` · Ends ${rule.endDate}` : ''}
                            </span>
                          </span>
                          <span>
                            {meta?.nextDate ? `Next: ${meta.nextDate}` : 'No upcoming dates'}
                          </span>
                          <span>
                            {meta?.generatedCount || 0} logged · {rule.forecastMonths} mo horizon
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="w-full sm:w-auto flex flex-row sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-2 pt-1 sm:pt-0">
                      <p
                        className={`font-mono text-base font-bold tabular-nums whitespace-nowrap ${
                          isIncome ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {maskBalances
                          ? 'Rs. •••••'
                          : `${isIncome ? '+' : '-'}${formatCurrency(rule.amount, currency)}`}
                      </p>

                      {!readOnly &&
                        (!isConfirmingDel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleRule(rule)}
                              title={rule.active ? 'Pause schedule' : 'Resume schedule'}
                              aria-label={rule.active ? `Pause ${rule.title}` : `Resume ${rule.title}`}
                              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {rule.active ? (
                                <>
                                  <Pause className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  <span>Pause</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span>Resume</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onEdit(rule)}
                              aria-label={`Edit ${rule.title}`}
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteRuleId(rule.id)}
                              aria-label={`Delete ${rule.title}`}
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteRuleId(null)}
                              className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteRule(rule, false)}
                              className="min-h-[32px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-800 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              Rule Only
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteRule(rule, true)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-rose-600 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                            >
                              + Future Entries
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
