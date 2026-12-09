import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Calendar,
  Flame,
  Gauge,
  PieChart,
  TrendingUp,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import type { CategoryType, LedgerEntry, MonthlyConfig } from '../types';
import {
  formatCurrency,
  formatMonthLabel,
  formatShortMonthLabel,
  getCurrentMonthKey,
  shiftMonthKey,
} from '../utils/formatters';

interface AnalyticsViewProps {
  allEntries: LedgerEntry[];
  monthEntries: LedgerEntry[];
  selectedMonth: string;
  monthlyConfig?: MonthlyConfig | null;
  currency: string;
  readOnly?: boolean;
  onSelectMonth?: (monthKey: string) => void;
  onSelectCategory?: (categoryName: string, type: CategoryType) => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  allEntries,
  monthEntries,
  selectedMonth,
  monthlyConfig = null,
  currency,
  readOnly = false,
  onSelectMonth,
  onSelectCategory,
}) => {
  const { maskBalances } = useAppPreferences();
  const shouldMask = !readOnly && maskBalances;
  const fmt = (amount: number) => (shouldMask ? 'Rs. •••••' : formatCurrency(amount, currency));

  const [focusType, setFocusType] = useState<CategoryType>('expense');

  const monthTotals = useMemo(() => {
    const income = monthEntries
      .filter((e) => e.type === 'income')
      .reduce((s, e) => s + e.amount, 0);
    const expense = monthEntries
      .filter((e) => e.type === 'expense')
      .reduce((s, e) => s + e.amount, 0);
    const savingsRate = income > 0 ? ((income - expense) / income) * 100 : null;

    const [yStr, mStr] = selectedMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const daysInMonth =
      Number.isFinite(year) && Number.isFinite(month)
        ? new Date(year, month, 0).getDate()
        : 30;
    const isCurrentMonth = selectedMonth === getCurrentMonthKey();
    const elapsedDays = isCurrentMonth ? Math.max(1, new Date().getDate()) : daysInMonth;
    const dailyAvgExpense = expense / Math.max(1, elapsedDays);

    const savedBudgets = monthlyConfig?.categoryBudgets || {};
    const totalBudget = Object.values(savedBudgets).reduce(
      (s, v) => s + (Number.isFinite(v) && v > 0 ? v : 0),
      0
    );
    const budgetUsedPct = totalBudget > 0 ? (expense / totalBudget) * 100 : null;

    return {
      income,
      expense,
      savingsRate,
      dailyAvgExpense,
      elapsedDays,
      totalBudget,
      budgetUsedPct,
    };
  }, [monthEntries, selectedMonth, monthlyConfig]);

  const categoryStats = useMemo(() => {
    const filtered = monthEntries.filter((e) => e.type === focusType);
    const total = filtered.reduce((sum, e) => sum + e.amount, 0);
    const savedBudgets = monthlyConfig?.categoryBudgets || {};
    const map = new Map<
      string,
      {
        amount: number;
        count: number;
        subMap: Map<string, { amount: number; count: number }>;
      }
    >();

    for (const e of filtered) {
      const prev = map.get(e.category) || {
        amount: 0,
        count: 0,
        subMap: new Map(),
      };
      prev.amount += e.amount;
      prev.count += 1;

      const sub = (e.subcategory || '').trim() || 'General';
      const subPrev = prev.subMap.get(sub) || { amount: 0, count: 0 };
      subPrev.amount += e.amount;
      subPrev.count += 1;
      prev.subMap.set(sub, subPrev);

      map.set(e.category, prev);
    }

    const list = Array.from(map.entries())
      .map(([category, info]) => {
        const budget = focusType === 'expense' ? savedBudgets[category] || 0 : 0;
        const budgetPct = budget > 0 ? (info.amount / budget) * 100 : null;
        return {
          category,
          amount: info.amount,
          count: info.count,
          percent: total > 0 ? (info.amount / total) * 100 : 0,
          budget,
          budgetPct,
          subcategories: Array.from(info.subMap.entries())
            .map(([name, sInfo]) => ({
              name,
              amount: sInfo.amount,
              count: sInfo.count,
              percentOfTotal: total > 0 ? (sInfo.amount / total) * 100 : 0,
              percentOfCat: info.amount > 0 ? (sInfo.amount / info.amount) * 100 : 0,
            }))
            .sort((a, b) => b.amount - a.amount),
        };
      })
      .sort((a, b) => b.amount - a.amount);

    return { total, list };
  }, [monthEntries, focusType, monthlyConfig]);

  const topExpenseCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of monthEntries) {
      if (e.type !== 'expense') continue;
      map.set(e.category, (map.get(e.category) || 0) + e.amount);
    }
    let best: { name: string; amount: number } | null = null;
    for (const [name, amount] of map.entries()) {
      if (!best || amount > best.amount) best = { name, amount };
    }
    return best;
  }, [monthEntries]);

  const flatRows = useMemo(() => {
    const rows: Array<{
      category: string;
      subcategory: string;
      count: number;
      amount: number;
      percent: number;
    }> = [];
    for (const cat of categoryStats.list) {
      for (const sub of cat.subcategories) {
        rows.push({
          category: cat.category,
          subcategory: sub.name,
          count: sub.count,
          amount: sub.amount,
          percent: sub.percentOfTotal,
        });
      }
    }
    return rows;
  }, [categoryStats.list]);

  const paymentMethodStats = useMemo(() => {
    const filtered = monthEntries.filter((e) => e.type === focusType);
    const total = filtered.reduce((sum, e) => sum + e.amount, 0);
    const map = new Map<string, number>();
    for (const e of filtered) {
      map.set(e.paymentMethod, (map.get(e.paymentMethod) || 0) + e.amount);
    }
    return Array.from(map.entries())
      .map(([method, amount]) => ({
        method,
        amount,
        percent: total > 0 ? (amount / total) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [monthEntries, focusType]);

  const sixMonthTrend = useMemo(() => {
    const months = [-5, -4, -3, -2, -1, 0].map((offset) => shiftMonthKey(selectedMonth, offset));
    const stats = months.map((m) => {
      const list = allEntries.filter((e) => e.monthKey === m);
      const income = list.filter((e) => e.type === 'income').reduce((s, e) => s + e.amount, 0);
      const expense = list.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
      return {
        monthKey: m,
        label: formatShortMonthLabel(m),
        fullLabel: formatMonthLabel(m),
        income,
        expense,
        net: income - expense,
      };
    });
    const maxVal = Math.max(1, ...stats.map((s) => Math.max(s.income, s.expense)));
    return { stats, maxVal };
  }, [allEntries, selectedMonth]);

  return (
    <div className="space-y-5 min-w-0">
      {/* KPI Insight Strip */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="truncate">Daily Avg Spend</span>
          </div>
          <p className="font-display text-lg sm:text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1 truncate">
            {fmt(Math.round(monthTotals.dailyAvgExpense))}
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums truncate">
            Over {monthTotals.elapsedDays} {monthTotals.elapsedDays === 1 ? 'day' : 'days'}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 min-w-0">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">Savings Rate</span>
          </div>
          <p
            className={`font-display text-lg sm:text-xl font-bold tabular-nums mt-1 ${
              monthTotals.savingsRate === null
                ? 'text-slate-400'
                : monthTotals.savingsRate >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {monthTotals.savingsRate === null ? '—' : `${monthTotals.savingsRate.toFixed(0)}%`}
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 truncate tabular-nums">
            {monthTotals.income > 0
              ? shouldMask
                ? 'Net Rs. •••••'
                : `Net ${monthTotals.income - monthTotals.expense < 0 ? '-' : '+'}${formatCurrency(
                    Math.abs(monthTotals.income - monthTotals.expense),
                    currency
                  )}`
              : 'No income logged'}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 min-w-0">
            <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">Top Expense</span>
          </div>
          <p className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-1 truncate">
            {topExpenseCategory ? topExpenseCategory.name : '—'}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
            {topExpenseCategory ? fmt(topExpenseCategory.amount) : 'No expenses'}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 min-w-0">
            <Gauge className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="truncate">Budget Used</span>
          </div>
          <p
            className={`font-display text-lg sm:text-xl font-bold tabular-nums mt-1 ${
              monthTotals.budgetUsedPct === null
                ? 'text-slate-400'
                : monthTotals.budgetUsedPct > 100
                  ? 'text-rose-700 dark:text-rose-400'
                  : monthTotals.budgetUsedPct >= 80
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-teal-700 dark:text-teal-400'
            }`}
          >
            {monthTotals.budgetUsedPct === null ? '—' : `${monthTotals.budgetUsedPct.toFixed(0)}%`}
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums truncate">
            {monthTotals.totalBudget > 0
              ? `of ${fmt(monthTotals.totalBudget)} budget`
              : 'Set budgets in Summary'}
          </p>
        </div>
      </div>

      {/* Category & Subcategory Breakdown */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <PieChart className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Category Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Total {focusType === 'expense' ? 'Expenses' : 'Income'}: {fmt(categoryStats.total)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setFocusType('expense')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                focusType === 'expense'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Expenses
            </button>
            <button
              type="button"
              onClick={() => setFocusType('income')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                focusType === 'income'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Income
            </button>
          </div>
        </div>

        {categoryStats.list.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
            No {focusType} entries recorded for this month.
          </p>
        ) : (
          <div className="space-y-6">
            <div className="space-y-5">
              {categoryStats.list.map((item) => {
                const barTone =
                  focusType === 'income'
                    ? 'bg-emerald-600'
                    : item.budgetPct !== null
                      ? item.budgetPct > 100
                        ? 'bg-rose-600'
                        : item.budgetPct >= 80
                          ? 'bg-amber-500'
                          : 'bg-teal-700'
                      : 'bg-teal-700';

                return (
                  <div key={item.category} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="min-w-0 flex items-center gap-2 flex-wrap">
                        {onSelectCategory ? (
                          <button
                            type="button"
                            onClick={() => onSelectCategory(item.category, focusType)}
                            className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer"
                          >
                            <span>{item.category}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                          </button>
                        ) : (
                          <span className="font-bold text-slate-900 dark:text-white">{item.category}</span>
                        )}
                        <span className="text-xs text-slate-400">
                          {item.count} {item.count === 1 ? 'entry' : 'entries'}
                        </span>
                        {item.budget > 0 && item.budgetPct !== null && (
                          <span
                            className={`text-xs font-semibold tabular-nums ${
                              item.budgetPct > 100
                                ? 'text-rose-700 dark:text-rose-400'
                                : item.budgetPct >= 80
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-teal-700 dark:text-teal-400'
                            }`}
                          >
                            · {item.budgetPct.toFixed(0)}% of {fmt(item.budget)} budget
                          </span>
                        )}
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {fmt(item.amount)}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 ml-2">
                          {item.percent.toFixed(0)}% share
                        </span>
                      </div>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barTone}`}
                        style={{ width: `${Math.max(3, item.percent)}%` }}
                      />
                    </div>

                    {item.subcategories.length > 0 && (
                      <div className="pl-4 pt-1 space-y-1.5">
                        {item.subcategories.map((sub) => (
                          <div
                            key={sub.name}
                            className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"
                          >
                            <span className="truncate">
                              {sub.name} <span className="text-slate-400">({sub.count})</span>
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-100 shrink-0">
                              {fmt(sub.amount)}{' '}
                              <span className="text-slate-400 font-normal">
                                · {sub.percentOfCat.toFixed(0)}%
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Structured Category & Subcategory Table */}
            <div className="border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3.5">Category</th>
                      <th className="py-2.5 px-3">Subcategory</th>
                      <th className="py-2.5 px-3 text-right">Count</th>
                      <th className="py-2.5 px-3 text-right">Total (PKR)</th>
                      <th className="py-2.5 px-3.5 text-right">% Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                    {flatRows.map((row) => (
                      <tr
                        key={`${row.category}-${row.subcategory}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2.5 px-3.5 font-semibold text-slate-900 dark:text-white">
                          {onSelectCategory ? (
                            <button
                              type="button"
                              onClick={() => onSelectCategory(row.category, focusType)}
                              className="hover:text-teal-700 dark:hover:text-teal-400 hover:underline cursor-pointer text-left"
                            >
                              {row.category}
                            </button>
                          ) : (
                            row.category
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {row.subcategory}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {row.count}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {fmt(row.amount)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {row.percent.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {paymentMethodStats.length > 0 && (
          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-3">
              By Payment Method
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {paymentMethodStats.map((pm) => (
                <div
                  key={pm.method}
                  className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {pm.method}{' '}
                    <span className="font-normal text-slate-400">({pm.percent.toFixed(0)}%)</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0 ml-2">
                    {fmt(pm.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 6-Month Trend */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3 className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                6-Month Cash Flow
              </h2>
              {onSelectMonth && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click any month bar to switch period
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
              Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
              Expense
            </span>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-1 sm:gap-4 items-end h-48 pt-4 min-w-0">
          {sixMonthTrend.stats.map((m) => {
            const incH = m.income > 0 ? Math.max(6, (m.income / sixMonthTrend.maxVal) * 100) : 0;
            const expH = m.expense > 0 ? Math.max(6, (m.expense / sixMonthTrend.maxVal) * 100) : 0;
            const isSelected = m.monthKey === selectedMonth;
            const labelContent = (
              <>
                <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 flex-1">
                  <div
                    title={`Income (${m.fullLabel}): ${fmt(m.income)}`}
                    className="w-2.5 sm:w-4 rounded-t-md bg-emerald-600 transition-all duration-300"
                    style={{ height: `${incH}%` }}
                  />
                  <div
                    title={`Expense (${m.fullLabel}): ${fmt(m.expense)}`}
                    className="w-2.5 sm:w-4 rounded-t-md bg-rose-500 transition-all duration-300"
                    style={{ height: `${expH}%` }}
                  />
                </div>
                <span
                  className={`text-[10px] sm:text-[11px] whitespace-nowrap ${
                    isSelected
                      ? 'font-bold text-teal-700 dark:text-teal-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.label}
                </span>
              </>
            );

            if (onSelectMonth) {
              return (
                <button
                  key={m.monthKey}
                  type="button"
                  onClick={() => onSelectMonth(m.monthKey)}
                  title={`${m.fullLabel} · Income ${fmt(m.income)} · Expense ${fmt(m.expense)}`}
                  className={`flex flex-col items-center h-full justify-end gap-2 rounded-xl px-1 py-1.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-teal-200 dark:ring-teal-800'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {labelContent}
                </button>
              );
            }

            return (
              <div
                key={m.monthKey}
                className={`flex flex-col items-center h-full justify-end gap-2 rounded-xl px-1 py-1.5 ${
                  isSelected
                    ? 'bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-teal-200 dark:ring-teal-800'
                    : ''
                }`}
              >
                {labelContent}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
