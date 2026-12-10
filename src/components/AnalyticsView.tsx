import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Flame,
  Gauge,
  GraduationCap,
  PieChart,
  Repeat,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import { computeCategoryBudgetAlerts } from '../services/budgetAlertService';
import type {
  CategoryType,
  LedgerEntry,
  MonthlyConfig,
  RecurringRule,
  UniversityFeeEntry,
} from '../types';
import {
  buildCombinedCashflowTimeline,
  buildHistoricalCashflow,
  buildSemesterForecast,
} from '../utils/cashflowForecast';
import { formatCurrency } from '../utils/formatters';
import { BudgetAlertsPanel } from './BudgetAlertsPanel';

interface AnalyticsViewProps {
  allEntries: LedgerEntry[];
  monthEntries: LedgerEntry[];
  selectedMonth: string;
  monthlyConfig?: MonthlyConfig | null;
  currency: string;
  readOnly?: boolean;
  viewerMode?: boolean;
  recurringRules?: RecurringRule[];
  universityFees?: UniversityFeeEntry[];
  totalWalletBalance?: number | null;
  onSelectMonth?: (monthKey: string) => void;
  onSelectCategory?: (categoryName: string, type: CategoryType) => void;
  onOpenUniversityFee?: () => void;
  onOpenRecurring?: () => void;
  budgetAlertsEnabled?: boolean;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  allEntries,
  monthEntries,
  selectedMonth,
  monthlyConfig = null,
  currency,
  readOnly = false,
  viewerMode = false,
  recurringRules = [],
  universityFees = [],
  totalWalletBalance = null,
  onSelectMonth,
  onSelectCategory,
  onOpenUniversityFee,
  onOpenRecurring,
  budgetAlertsEnabled = true,
}) => {
  const { maskBalances } = useAppPreferences();
  const prefersReducedMotion = useReducedMotion();
  const shouldMask = (!readOnly || viewerMode) && maskBalances;
  const fmt = (amount: number) => (shouldMask ? 'Rs. •••••' : formatCurrency(amount, currency));

  const [focusType, setFocusType] = useState<CategoryType>('expense');
  const [horizonMonths, setHorizonMonths] = useState<6 | 12>(6);
  const canShowForecast = (!readOnly || viewerMode) && totalWalletBalance !== null;
  const [cashflowMode, setCashflowMode] = useState<'combined' | 'forecast' | 'trend'>('combined');
  const [activeForecastMonth, setActiveForecastMonth] = useState<string | null>(null);

  // Interactive tooltip states
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [hoveredCombinedIndex, setHoveredCombinedIndex] = useState<number | null>(null);
  const [hoveredTrendIndex, setHoveredTrendIndex] = useState<number | null>(null);
  const [hoveredForecastIndex, setHoveredForecastIndex] = useState<number | null>(null);

  const monthTotals = useMemo(() => {
    const income = monthEntries
      .filter((e) => e.type === 'income' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    const expense = monthEntries
      .filter((e) => e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    const savingsRate = income > 0 ? ((income - expense) / income) * 100 : null;

    const [yStr, mStr] = selectedMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const daysInMonth =
      Number.isFinite(year) && Number.isFinite(month)
        ? new Date(year, month, 0).getDate()
        : 30;
    const now = new Date();
    const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const elapsedDays = selectedMonth === currentKey ? Math.max(1, now.getDate()) : daysInMonth;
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
    const filtered = monthEntries.filter(
      (e) => e.type === focusType && e.category.trim().toLowerCase() !== 'transfer'
    );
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
      if (e.type !== 'expense' || e.category.trim().toLowerCase() === 'transfer') continue;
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
    const filtered = monthEntries.filter(
      (e) => e.type === focusType && e.category.trim().toLowerCase() !== 'transfer'
    );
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

  const budgetAlerts = useMemo(
    () => computeCategoryBudgetAlerts(monthEntries, monthlyConfig, selectedMonth),
    [monthEntries, monthlyConfig, selectedMonth]
  );

  const historicalTrend = useMemo(
    () => buildHistoricalCashflow(allEntries, selectedMonth, horizonMonths),
    [allEntries, selectedMonth, horizonMonths]
  );

  const semesterForecast = useMemo(
    () =>
      buildSemesterForecast({
        allEntries,
        recurringRules,
        universityFees,
        currentWalletBalance: totalWalletBalance ?? 0,
        horizonMonths,
      }),
    [allEntries, recurringRules, universityFees, totalWalletBalance, horizonMonths]
  );

  const combinedTimeline = useMemo(
    () =>
      buildCombinedCashflowTimeline({
        allEntries,
        recurringRules,
        universityFees,
        currentWalletBalance: totalWalletBalance ?? 0,
        horizonMonths,
      }),
    [allEntries, recurringRules, universityFees, totalWalletBalance, horizonMonths]
  );

  const selectedCombinedPoint = useMemo(() => {
    if (combinedTimeline.points.length === 0) return null;
    const found = activeForecastMonth
      ? combinedTimeline.points.find((p) => p.monthKey === activeForecastMonth)
      : null;
    return (
      found ||
      combinedTimeline.points.find((p) => p.monthKey === combinedTimeline.firstShortfallMonth) ||
      combinedTimeline.points.find((p) => p.unpaidUniFees > 0) ||
      combinedTimeline.points.find((p) => p.phase === 'current') ||
      combinedTimeline.points[0]
    );
  }, [combinedTimeline, activeForecastMonth]);

  const selectedForecastPoint = useMemo(() => {
    if (semesterForecast.points.length === 0) return null;
    const found = activeForecastMonth
      ? semesterForecast.points.find((p) => p.monthKey === activeForecastMonth)
      : null;
    return (
      found ||
      semesterForecast.points.find((p) => p.monthKey === semesterForecast.firstShortfallMonth) ||
      semesterForecast.points.find((p) => p.unpaidUniFees > 0) ||
      semesterForecast.points[0]
    );
  }, [semesterForecast, activeForecastMonth]);

  // SVG coordinates for Combined Timeline Wallet Balance path (current + future months)
  const combinedLineGeometry = useMemo(() => {
    const pts = combinedTimeline.points;
    const balVals = pts
      .map((p) => p.projectedWalletBalance)
      .filter((v): v is number => v !== null);
    if (pts.length === 0 || balVals.length === 0) return null;
    const values = [combinedTimeline.startingWalletBalance, ...balVals];
    const rawMin = Math.min(0, ...values);
    const rawMax = Math.max(1, ...values);
    const span = Math.max(1, rawMax - rawMin);
    const pad = span * 0.14;
    const minVal = rawMin - pad;
    const maxVal = rawMax + pad;
    const fullSpan = Math.max(1, maxVal - minVal);
    const toY = (val: number) => 92 - ((val - minVal) / fullSpan) * 78;
    const count = pts.length;
    const coords = pts
      .map((p, idx) =>
        p.projectedWalletBalance === null
          ? null
          : {
              x: ((idx + 0.5) / count) * 100,
              y: toY(p.projectedWalletBalance),
              val: p.projectedWalletBalance,
              monthKey: p.monthKey,
              idx,
              negative: p.projectedWalletBalance < 0,
            }
      )
      .filter((c): c is NonNullable<typeof c> => c !== null);
    const pathD = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
      .join(' ');
    const currentIdx = pts.findIndex((p) => p.phase === 'current');
    const dividerX = currentIdx >= 0 ? (currentIdx / count) * 100 : null;
    const zeroY = toY(0);
    const showZeroLine = minVal < 0 && maxVal > 0;
    return { coords, pathD, dividerX, zeroY, showZeroLine };
  }, [combinedTimeline]);

  // SVG coordinates for Forecast Wallet Balance path & nodes
  const balanceLineGeometry = useMemo(() => {
    const pts = semesterForecast.points;
    if (pts.length === 0) return null;
    const values = [semesterForecast.startingWalletBalance, ...pts.map((p) => p.projectedWalletBalance)];
    const rawMin = Math.min(0, ...values);
    const rawMax = Math.max(1, ...values);
    const span = Math.max(1, rawMax - rawMin);
    const pad = span * 0.14;
    const minVal = rawMin - pad;
    const maxVal = rawMax + pad;
    const fullSpan = Math.max(1, maxVal - minVal);
    const toY = (val: number) => 92 - ((val - minVal) / fullSpan) * 78;
    const count = pts.length;
    const coords = pts.map((p, idx) => ({
      x: ((idx + 0.5) / count) * 100,
      y: toY(p.projectedWalletBalance),
      val: p.projectedWalletBalance,
      monthKey: p.monthKey,
      negative: p.projectedWalletBalance < 0,
    }));
    const pathD = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
      .join(' ');
    const zeroY = toY(0);
    const showZeroLine = minVal < 0 && maxVal > 0;
    return { coords, pathD, zeroY, showZeroLine };
  }, [semesterForecast]);

  const effectiveMode = canShowForecast ? cashflowMode : 'trend';
  const hoveredCombinedPoint =
    hoveredCombinedIndex !== null ? combinedTimeline.points[hoveredCombinedIndex] || null : null;
  const hoveredTrendPoint =
    hoveredTrendIndex !== null ? historicalTrend.stats[hoveredTrendIndex] || null : null;
  const hoveredForecastPoint =
    hoveredForecastIndex !== null ? semesterForecast.points[hoveredForecastIndex] || null : null;

  const getTooltipPositionStyle = (index: number, count: number): React.CSSProperties => {
    const pct = ((index + 0.5) / Math.max(1, count)) * 100;
    if (index === 0) {
      return { left: '0%', transform: 'translateX(0%)' };
    }
    if (index === count - 1) {
      return { right: '0%', transform: 'translateX(0%)' };
    }
    if (pct < 18) {
      return { left: `${pct}%`, transform: 'translateX(-20%)' };
    }
    if (pct > 82) {
      return { left: `${pct}%`, transform: 'translateX(-80%)' };
    }
    return { left: `${pct}%`, transform: 'translateX(-50%)' };
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* KPI Insight Strip */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {[
          {
            key: 'daily-avg',
            icon: <Calendar className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />,
            label: 'Daily Avg Spend',
            value: fmt(Math.round(monthTotals.dailyAvgExpense)),
            valueClass: 'font-display text-lg sm:text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1 truncate',
            sub: `Over ${monthTotals.elapsedDays} ${monthTotals.elapsedDays === 1 ? 'day' : 'days'}`,
            subClass: 'text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums truncate',
          },
          {
            key: 'savings-rate',
            icon: <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />,
            label: 'Savings Rate',
            value: monthTotals.savingsRate === null ? '—' : `${monthTotals.savingsRate.toFixed(0)}%`,
            valueClass: `font-display text-lg sm:text-xl font-bold tabular-nums mt-1 ${
              monthTotals.savingsRate === null
                ? 'text-slate-400'
                : monthTotals.savingsRate >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
            }`,
            sub:
              monthTotals.income > 0
                ? shouldMask
                  ? 'Net Rs. •••••'
                  : `Net ${monthTotals.income - monthTotals.expense < 0 ? '-' : '+'}${formatCurrency(
                      Math.abs(monthTotals.income - monthTotals.expense),
                      currency
                    )}`
                : 'No income logged',
            subClass: 'text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 truncate tabular-nums',
          },
          {
            key: 'top-expense',
            icon: <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />,
            label: 'Top Expense',
            value: topExpenseCategory ? topExpenseCategory.name : '—',
            valueClass: 'font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-1 truncate',
            sub: topExpenseCategory ? fmt(topExpenseCategory.amount) : 'No expenses',
            subClass: 'text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums truncate',
          },
          {
            key: 'budget-used',
            icon: <Gauge className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />,
            label: 'Budget Used',
            value: monthTotals.budgetUsedPct === null ? '—' : `${monthTotals.budgetUsedPct.toFixed(0)}%`,
            valueClass: `font-display text-lg sm:text-xl font-bold tabular-nums mt-1 ${
              monthTotals.budgetUsedPct === null
                ? 'text-slate-400'
                : monthTotals.budgetUsedPct > 100
                  ? 'text-rose-700 dark:text-rose-400'
                  : monthTotals.budgetUsedPct >= 80
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-teal-700 dark:text-teal-400'
            }`,
            sub:
              monthTotals.totalBudget > 0
                ? `of ${fmt(monthTotals.totalBudget)} budget`
                : 'Set budgets in Summary',
            subClass: 'text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums truncate',
          },
        ].map((kpi, idx) => (
          <motion.div
            key={`${selectedMonth}-${kpi.key}`}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.22,
              delay: prefersReducedMotion ? 0 : idx * 0.04,
              ease: EASE_OUT_EXPO,
            }}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm min-w-0"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 min-w-0">
              {kpi.icon}
              <span className="truncate">{kpi.label}</span>
            </div>
            <p className={kpi.valueClass}>{kpi.value}</p>
            <p className={kpi.subClass}>{kpi.sub}</p>
          </motion.div>
        ))}
      </div>

      {/* Active Category Budget Alerts (80% & 100%) */}
      {(!readOnly || viewerMode) && budgetAlertsEnabled && budgetAlerts.length > 0 && (
        <BudgetAlertsPanel
          alerts={budgetAlerts}
          monthKey={selectedMonth}
          currency={currency}
          readOnly={readOnly}
          onSelectCategory={
            onSelectCategory ? (cat) => onSelectCategory(cat, 'expense') : undefined
          }
        />
      )}

      {/* Category & Subcategory Breakdown */}
      <motion.section
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: prefersReducedMotion ? 0 : 0.06, ease: EASE_OUT_EXPO }}
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm min-w-0 overflow-hidden"
      >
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
              onClick={() => {
                setHoveredCategory(null);
                setFocusType('expense');
              }}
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
              onClick={() => {
                setHoveredCategory(null);
                setFocusType('income');
              }}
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
              {categoryStats.list.map((item, idx) => {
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
                const isHovered = hoveredCategory === item.category;

                return (
                  <div
                    key={`${selectedMonth}-${focusType}-${item.category}`}
                    onMouseEnter={() => setHoveredCategory(item.category)}
                    onMouseLeave={() =>
                      setHoveredCategory((prev) => (prev === item.category ? null : prev))
                    }
                    className="relative space-y-2 rounded-xl -mx-2 px-2 py-1 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35"
                  >
                    <AnimatePresence>
                      {isHovered && (
                        <motion.div
                          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                          transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
                          role="tooltip"
                          className="pointer-events-none hidden sm:flex items-center gap-3 absolute right-2 -top-8 z-30 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700/80 px-3 py-1.5 text-[11px] shadow-lg whitespace-nowrap"
                        >
                          <span className="font-semibold text-slate-200">{item.category}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono font-bold tabular-nums">{fmt(item.amount)}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono tabular-nums text-teal-300">
                            {item.percent.toFixed(1)}% share
                          </span>
                          {item.budget > 0 && item.budgetPct !== null && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  item.budgetPct > 100 ? 'text-rose-300' : 'text-emerald-300'
                                }`}
                              >
                                {item.budgetPct.toFixed(0)}% of budget
                              </span>
                            </>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="min-w-0 flex items-center gap-2 flex-wrap">
                        {onSelectCategory ? (
                          <button
                            type="button"
                            onFocus={() => setHoveredCategory(item.category)}
                            onBlur={() =>
                              setHoveredCategory((prev) => (prev === item.category ? null : prev))
                            }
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

                    <div
                      tabIndex={0}
                      onFocus={() => setHoveredCategory(item.category)}
                      onBlur={() =>
                        setHoveredCategory((prev) => (prev === item.category ? null : prev))
                      }
                      onClick={() =>
                        setHoveredCategory((prev) =>
                          prev === item.category ? null : item.category
                        )
                      }
                      aria-label={`${item.category}: ${fmt(item.amount)}, ${item.percent.toFixed(1)}% share`}
                      className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                    >
                      <motion.div
                        initial={prefersReducedMotion ? false : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.36,
                          delay: prefersReducedMotion ? 0 : Math.min(idx * 0.04, 0.24),
                          ease: EASE_OUT_EXPO,
                        }}
                        style={{ width: `${Math.max(3, item.percent)}%`, originX: 0 }}
                        className={`h-full rounded-full ${barTone}`}
                      />
                    </div>

                    {/* Mobile / Keyboard Compact Tooltip Detail */}
                    <AnimatePresence>
                      {isHovered && (
                        <motion.div
                          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -2 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="sm:hidden flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums pt-0.5"
                        >
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {item.percent.toFixed(1)}% of {focusType}
                          </span>
                          {item.subcategories.length > 0 && (
                            <span className="text-slate-400 font-sans">
                              · Top: {item.subcategories[0].name} ({fmt(item.subcategories[0].amount)})
                            </span>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>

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
      </motion.section>

      {/* Multi-Month Cashflow & Semester Forecast */}
      <motion.section
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: prefersReducedMotion ? 0 : 0.1, ease: EASE_OUT_EXPO }}
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm min-w-0 overflow-hidden space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3 className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {effectiveMode === 'combined'
                  ? `${horizonMonths}-Month Cashflow & Semester Forecast`
                  : effectiveMode === 'forecast'
                    ? `${horizonMonths}-Month Forward Wallet Runway`
                    : `${horizonMonths}-Month Income vs. Spending`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {effectiveMode === 'combined'
                  ? 'Income vs. spending alongside projected recurring bills and unpaid Uni Fee challans against your total wallet balance'
                  : effectiveMode === 'forecast'
                    ? 'Full forward projection of recurring bills and upcoming Uni Fee challans against your current wallets'
                    : onSelectMonth
                      ? 'Hover or tap any month column to inspect and switch periods'
                      : 'Hover or tap any month column to inspect income and spending'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canShowForecast && (
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setHoveredTrendIndex(null);
                    setHoveredForecastIndex(null);
                    setCashflowMode('combined');
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    effectiveMode === 'combined'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Cashflow + Forecast
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHoveredCombinedIndex(null);
                    setHoveredTrendIndex(null);
                    setCashflowMode('forecast');
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    effectiveMode === 'forecast'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Forward Runway
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHoveredCombinedIndex(null);
                    setHoveredForecastIndex(null);
                    setCashflowMode('trend');
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    effectiveMode === 'trend'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Past Trend
                </button>
              </div>
            )}

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setHoveredCombinedIndex(null);
                  setHoveredTrendIndex(null);
                  setHoveredForecastIndex(null);
                  setHorizonMonths(6);
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  horizonMonths === 6
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                6M
              </button>
              <button
                type="button"
                onClick={() => {
                  setHoveredCombinedIndex(null);
                  setHoveredTrendIndex(null);
                  setHoveredForecastIndex(null);
                  setHorizonMonths(12);
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  horizonMonths === 12
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                12M
              </button>
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {effectiveMode === 'combined' ? (
            <motion.div
              key={`combined-view-${horizonMonths}`}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
              className="space-y-5"
            >
              {/* Runway Status Banner */}
              {combinedTimeline.firstShortfallMonth ? (
                <div
                  role="status"
                  className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900 dark:text-rose-200"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Projected cash shortfall starting{' '}
                        {
                          combinedTimeline.points.find(
                            (p) => p.monthKey === combinedTimeline.firstShortfallMonth
                          )?.fullLabel
                        }
                      </p>
                      <p className="text-rose-700 dark:text-rose-300 mt-0.5">
                        Wallet balance drops to{' '}
                        <span className="font-mono font-bold tabular-nums">
                          -{fmt(combinedTimeline.shortfallAmount)}
                        </span>{' '}
                        after projected recurring bills and unpaid Uni Fee challans.
                      </p>
                    </div>
                  </div>
                  {onOpenUniversityFee && combinedTimeline.totalUnpaidUniFees > 0 && (
                    <button
                      type="button"
                      onClick={onOpenUniversityFee}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Review Uni Fees
                    </button>
                  )}
                </div>
              ) : (
                <div
                  role="status"
                  className="rounded-2xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Current wallet balance covers upcoming recurring bills and unpaid Uni Fee challans in this window
                      </p>
                      <p className="text-emerald-700 dark:text-emerald-300 mt-0.5">
                        Lowest projected balance:{' '}
                        <span className="font-mono font-bold tabular-nums">
                          {fmt(combinedTimeline.lowestBalance)}
                        </span>
                        {combinedTimeline.beyondHorizonUniFees > 0 && (
                          <>
                            {' '}
                            · Plus{' '}
                            <span className="font-mono font-semibold tabular-nums">
                              {fmt(combinedTimeline.beyondHorizonUniFees)}
                            </span>{' '}
                            in Uni Fees due beyond this window
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Combined KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-2xl">
                <div className="p-3.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Wallet className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="truncate">Current Wallet Balance</span>
                  </div>
                  <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white mt-1 truncate">
                    {fmt(combinedTimeline.startingWalletBalance)}
                  </p>
                </div>
                <div className="p-3.5 min-w-0 border-l border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Repeat className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="truncate">Projected Recurring Bills</span>
                  </div>
                  <p className="font-mono text-base font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1 truncate">
                    {fmt(combinedTimeline.totalRecurringBills)}
                  </p>
                </div>
                <div className="p-3.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <GraduationCap className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="truncate">Upcoming Unpaid Uni Fees</span>
                  </div>
                  <p className="font-mono text-base font-bold tabular-nums text-indigo-700 dark:text-indigo-400 mt-1 truncate">
                    {fmt(combinedTimeline.totalUnpaidUniFees)}
                  </p>
                </div>
                <div className="p-3.5 min-w-0 border-l border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <TrendingUp className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="truncate">Projected End Balance</span>
                  </div>
                  <p
                    className={`font-mono text-base font-bold tabular-nums mt-1 truncate ${
                      combinedTimeline.endingWalletBalance >= 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {combinedTimeline.endingWalletBalance < 0 && !shouldMask ? '-' : ''}
                    {fmt(Math.abs(combinedTimeline.endingWalletBalance))}
                  </p>
                </div>
              </div>

              {/* Combined Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                    Income
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                    Spending
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                    Recurring Bills
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600" />
                    Unpaid Uni Fees
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-0.5 bg-teal-600 dark:bg-teal-400 rounded-full" />
                    Wallet Balance Line
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">Hover or tap any month</span>
              </div>

              {/* Unified 6M/12M Income vs Spending + Forecast Chart */}
              <div className="overflow-x-auto pb-1">
                <div
                  className={`relative h-68 pt-14 sm:pt-12 ${
                    horizonMonths === 12 ? 'min-w-[580px] sm:min-w-0' : ''
                  }`}
                >
                  {/* Floating Tooltip */}
                  <AnimatePresence>
                    {hoveredCombinedPoint && hoveredCombinedIndex !== null && (
                      <motion.div
                        key={`comb-tip-${hoveredCombinedPoint.monthKey}`}
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
                        role="tooltip"
                        style={getTooltipPositionStyle(
                          hoveredCombinedIndex,
                          combinedTimeline.points.length
                        )}
                        className="pointer-events-none absolute top-0 z-30 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700/80 px-3 py-2 text-[11px] shadow-xl whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-3 mb-0.5">
                          <span className="font-display font-bold text-xs text-white">
                            {hoveredCombinedPoint.fullLabel}
                          </span>
                          {hoveredCombinedPoint.projectedWalletBalance !== null ? (
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                hoveredCombinedPoint.projectedWalletBalance < 0
                                  ? 'text-rose-300'
                                  : 'text-teal-300'
                              }`}
                            >
                              Bal{' '}
                              {hoveredCombinedPoint.projectedWalletBalance < 0 && !shouldMask
                                ? '-'
                                : ''}
                              {fmt(Math.abs(hoveredCombinedPoint.projectedWalletBalance))}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400">Actual</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 font-mono tabular-nums text-[10px]">
                          <span className="text-emerald-300">
                            In {fmt(hoveredCombinedPoint.income)}
                          </span>
                          {hoveredCombinedPoint.actualExpense > 0 && (
                            <span className="text-rose-300">
                              Spend {fmt(hoveredCombinedPoint.actualExpense)}
                            </span>
                          )}
                          {hoveredCombinedPoint.recurringBills > 0 && (
                            <span className="text-amber-300">
                              Rec {fmt(hoveredCombinedPoint.recurringBills)}
                            </span>
                          )}
                          {hoveredCombinedPoint.unpaidUniFees > 0 && (
                            <span className="text-indigo-300">
                              Fees {fmt(hoveredCombinedPoint.unpaidUniFees)}
                            </span>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* SVG Wallet Balance Polyline Overlay */}
                  {combinedLineGeometry && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-14 sm:top-12 bottom-7 w-full h-[calc(100%-5.25rem)] sm:h-[calc(100%-4.75rem)] z-10 overflow-visible"
                    >
                      {combinedLineGeometry.dividerX !== null && (
                        <line
                          x1={combinedLineGeometry.dividerX}
                          x2={combinedLineGeometry.dividerX}
                          y1="2"
                          y2="98"
                          stroke="currentColor"
                          strokeDasharray="2 2"
                          className="text-slate-300 dark:text-slate-700"
                          strokeWidth="0.6"
                        />
                      )}
                      {combinedLineGeometry.showZeroLine && (
                        <line
                          x1="0"
                          x2="100"
                          y1={combinedLineGeometry.zeroY}
                          y2={combinedLineGeometry.zeroY}
                          stroke="currentColor"
                          strokeDasharray="2 2"
                          className="text-rose-400/70"
                          strokeWidth="0.6"
                        />
                      )}
                      <motion.path
                        key={`comb-bal-line-${horizonMonths}`}
                        d={combinedLineGeometry.pathD}
                        fill="none"
                        stroke="#0D9488"
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0.4 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
                      />
                      {combinedLineGeometry.coords.map((pt, idx) => {
                        const activeNode =
                          hoveredCombinedIndex === pt.idx ||
                          selectedCombinedPoint?.monthKey === pt.monthKey;
                        return (
                          <motion.circle
                            key={pt.monthKey}
                            cx={pt.x}
                            cy={pt.y}
                            r={activeNode ? '2.1' : '1.3'}
                            vectorEffect="non-scaling-stroke"
                            fill={pt.negative ? '#E11D48' : '#0D9488'}
                            stroke="#FFFFFF"
                            strokeWidth="0.6"
                            initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{
                              duration: 0.22,
                              delay: prefersReducedMotion ? 0 : 0.14 + idx * 0.03,
                              ease: EASE_OUT_EXPO,
                            }}
                          />
                        );
                      })}
                    </svg>
                  )}

                  <div
                    className={`relative z-20 grid h-full items-end ${
                      horizonMonths === 12
                        ? 'grid-cols-12 gap-1 sm:gap-2'
                        : 'grid-cols-6 gap-1.5 sm:gap-4'
                    }`}
                  >
                    {combinedTimeline.points.map((pt, idx) => {
                      const incH =
                        pt.income > 0
                          ? Math.max(5, (pt.income / combinedTimeline.maxBarVal) * 100)
                          : 0;
                      const actExpH =
                        pt.actualExpense > 0
                          ? Math.max(4, (pt.actualExpense / combinedTimeline.maxBarVal) * 100)
                          : 0;
                      const recH =
                        pt.recurringBills > 0
                          ? Math.max(4, (pt.recurringBills / combinedTimeline.maxBarVal) * 100)
                          : 0;
                      const feeH =
                        pt.unpaidUniFees > 0
                          ? Math.max(5, (pt.unpaidUniFees / combinedTimeline.maxBarVal) * 100)
                          : 0;
                      const isFocused = selectedCombinedPoint?.monthKey === pt.monthKey;
                      const isHovered = hoveredCombinedIndex === idx;
                      const barW = horizonMonths === 12 ? 'w-2 sm:w-2.5' : 'w-2.5 sm:w-3.5';

                      return (
                        <button
                          key={pt.monthKey}
                          type="button"
                          onMouseEnter={() => setHoveredCombinedIndex(idx)}
                          onMouseLeave={() =>
                            setHoveredCombinedIndex((prev) => (prev === idx ? null : prev))
                          }
                          onFocus={() => setHoveredCombinedIndex(idx)}
                          onBlur={() =>
                            setHoveredCombinedIndex((prev) => (prev === idx ? null : prev))
                          }
                          onClick={() => {
                            setHoveredCombinedIndex(idx);
                            setActiveForecastMonth(pt.monthKey);
                            if (pt.phase !== 'future' && onSelectMonth) {
                              onSelectMonth(pt.monthKey);
                            }
                          }}
                          aria-label={`${pt.fullLabel}: Income ${fmt(pt.income)}, Outflow ${fmt(pt.totalOutflow)}`}
                          className={`flex flex-col items-center h-full justify-end gap-2 rounded-xl px-1 py-1.5 transition-colors cursor-pointer ${
                            isFocused
                              ? 'bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-teal-200 dark:ring-teal-800'
                              : isHovered
                                ? 'bg-slate-50/80 dark:bg-slate-800/70'
                                : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 flex-1">
                            <motion.div
                              key={`cinc-${horizonMonths}-${pt.monthKey}`}
                              initial={prefersReducedMotion ? false : { scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{
                                duration: 0.34,
                                delay: prefersReducedMotion ? 0 : idx * 0.025,
                                ease: EASE_OUT_EXPO,
                              }}
                              className={`${barW} rounded-t-md ${
                                pt.phase === 'future' ? 'bg-emerald-600/70' : 'bg-emerald-600'
                              }`}
                              style={{ height: `${incH}%`, originY: 1 }}
                            />
                            <motion.div
                              key={`cout-${horizonMonths}-${pt.monthKey}`}
                              initial={prefersReducedMotion ? false : { scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{
                                duration: 0.34,
                                delay: prefersReducedMotion ? 0 : idx * 0.025 + 0.03,
                                ease: EASE_OUT_EXPO,
                              }}
                              style={{ originY: 1 }}
                              className={`${barW} flex flex-col justify-end h-full overflow-hidden rounded-t-md`}
                            >
                              {feeH > 0 && (
                                <div className="w-full bg-indigo-600" style={{ height: `${feeH}%` }} />
                              )}
                              {recH > 0 && (
                                <div className="w-full bg-amber-500" style={{ height: `${recH}%` }} />
                              )}
                              {actExpH > 0 && (
                                <div className="w-full bg-rose-500" style={{ height: `${actExpH}%` }} />
                              )}
                            </motion.div>
                          </div>
                          <span
                            className={`text-[10px] sm:text-[11px] font-mono tabular-nums whitespace-nowrap ${
                              pt.projectedWalletBalance !== null && pt.projectedWalletBalance < 0
                                ? 'font-bold text-rose-600 dark:text-rose-400'
                                : pt.phase === 'current' || isFocused || isHovered
                                  ? 'font-bold text-teal-700 dark:text-teal-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {pt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Selected Month Detail Strip */}
              <AnimatePresence mode="wait">
                {selectedCombinedPoint && (
                  <motion.div
                    key={selectedCombinedPoint.monthKey}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 sm:p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-display font-bold text-sm text-slate-900 dark:text-white">
                          {selectedCombinedPoint.fullLabel}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {selectedCombinedPoint.phase === 'past'
                            ? 'Recorded Actuals'
                            : selectedCombinedPoint.phase === 'current'
                              ? 'Current Month (Actual + Remaining)'
                              : 'Projected Forecast'}
                        </span>
                      </div>
                      <div className="text-xs font-mono font-bold tabular-nums">
                        {selectedCombinedPoint.projectedWalletBalance !== null ? (
                          <>
                            <span className="text-slate-500 dark:text-slate-400 font-sans font-medium mr-1.5">
                              Projected Wallet Balance:
                            </span>
                            <span
                              className={
                                selectedCombinedPoint.projectedWalletBalance >= 0
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }
                            >
                              {selectedCombinedPoint.projectedWalletBalance < 0 && !shouldMask ? '-' : ''}
                              {fmt(Math.abs(selectedCombinedPoint.projectedWalletBalance))}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-slate-500 dark:text-slate-400 font-sans font-medium mr-1.5">
                              Month Net:
                            </span>
                            <span
                              className={
                                selectedCombinedPoint.net >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }
                            >
                              {selectedCombinedPoint.net < 0 && !shouldMask ? '-' : '+'}
                              {fmt(Math.abs(selectedCombinedPoint.net))}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">Income</span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {fmt(selectedCombinedPoint.income)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">Spending</span>
                        <span className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                          {fmt(selectedCombinedPoint.actualExpense)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">Recurring</span>
                        <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                          {fmt(selectedCombinedPoint.recurringBills)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Uni Fees
                          {selectedCombinedPoint.unpaidFeeCount > 0
                            ? ` (${selectedCombinedPoint.unpaidFeeCount})`
                            : ''}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-400">
                          {fmt(selectedCombinedPoint.unpaidUniFees)}
                        </span>
                      </div>
                    </div>

                    {selectedCombinedPoint.unpaidFeeLabels.length > 0 && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Due challans: {selectedCombinedPoint.unpaidFeeLabels.join(' · ')}
                      </p>
                    )}

                    {(onOpenUniversityFee || onOpenRecurring) && (
                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
                        {onOpenUniversityFee && (
                          <button
                            type="button"
                            onClick={onOpenUniversityFee}
                            className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            <span>Open Uni Fee Ledger</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onOpenRecurring && (
                          <button
                            type="button"
                            onClick={onOpenRecurring}
                            className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            <span>Manage Recurring Schedules</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ) : effectiveMode === 'trend' ? (
            <motion.div
              key={`trend-view-${horizonMonths}`}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
              className="space-y-4"
            >
              {/* Period Totals Strip */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-3 divide-y min-[420px]:divide-y-0 min-[420px]:divide-x divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-2xl">
                <div className="p-3.5 min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {horizonMonths}M Income
                  </p>
                  <p className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                    {fmt(historicalTrend.totalIncome)}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5 truncate">
                    Avg {fmt(Math.round(historicalTrend.avgIncome))}/mo
                  </p>
                </div>
                <div className="p-3.5 min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {horizonMonths}M Spending
                  </p>
                  <p className="font-mono text-base font-bold tabular-nums text-rose-700 dark:text-rose-400 mt-0.5 truncate">
                    {fmt(historicalTrend.totalExpense)}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5 truncate">
                    Avg {fmt(Math.round(historicalTrend.avgExpense))}/mo
                  </p>
                </div>
                <div className="p-3.5 min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {horizonMonths}M Net Cashflow
                  </p>
                  <p
                    className={`font-mono text-base font-bold tabular-nums mt-0.5 truncate ${
                      historicalTrend.totalNet >= 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {shouldMask
                      ? 'Rs. •••••'
                      : `${historicalTrend.totalNet < 0 ? '-' : '+'}${formatCurrency(
                          Math.abs(historicalTrend.totalNet),
                          currency
                        )}`}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5 truncate">
                    Across {horizonMonths} months
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                    Income
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                    Spending
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">
                  Selected month highlighted in teal
                </span>
              </div>

              <div className="relative overflow-x-auto pb-1">
                <div
                  className={`relative pt-14 sm:pt-12 ${
                    horizonMonths === 12 ? 'min-w-[560px] sm:min-w-0' : ''
                  }`}
                >
                  {/* Floating Interactive Trend Tooltip */}
                  <AnimatePresence>
                    {hoveredTrendPoint && hoveredTrendIndex !== null && (
                      <motion.div
                        key={`trend-tip-${hoveredTrendPoint.monthKey}`}
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
                        role="tooltip"
                        style={getTooltipPositionStyle(hoveredTrendIndex, historicalTrend.stats.length)}
                        className="pointer-events-none absolute top-0 z-30 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700/80 px-3 py-2 text-[11px] shadow-xl whitespace-nowrap"
                      >
                        <p className="font-display font-bold text-xs text-white mb-0.5">
                          {hoveredTrendPoint.fullLabel}
                        </p>
                        <div className="flex items-center gap-3 font-mono tabular-nums">
                          <span className="text-emerald-300">
                            In {fmt(hoveredTrendPoint.income)}
                          </span>
                          <span className="text-rose-300">
                            Out {fmt(hoveredTrendPoint.expense)}
                          </span>
                          <span
                            className={
                              hoveredTrendPoint.net >= 0 ? 'text-teal-300 font-semibold' : 'text-rose-300 font-semibold'
                            }
                          >
                            Net {hoveredTrendPoint.net < 0 && !shouldMask ? '-' : '+'}
                            {fmt(Math.abs(hoveredTrendPoint.net))}
                          </span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div
                    className={`grid items-end h-52 ${
                      horizonMonths === 12
                        ? 'grid-cols-12 gap-1 sm:gap-2'
                        : 'grid-cols-6 gap-1.5 sm:gap-4'
                    }`}
                  >
                    {historicalTrend.stats.map((m, idx) => {
                      const incH =
                        m.income > 0 ? Math.max(6, (m.income / historicalTrend.maxVal) * 100) : 0;
                      const expH =
                        m.expense > 0 ? Math.max(6, (m.expense / historicalTrend.maxVal) * 100) : 0;
                      const isSelected = m.monthKey === selectedMonth;
                      const isHovered = hoveredTrendIndex === idx;
                      const barWidth = horizonMonths === 12 ? 'w-2 sm:w-3' : 'w-3 sm:w-4';
                      const content = (
                        <>
                          <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 flex-1">
                            <motion.div
                              key={`inc-${selectedMonth}-${horizonMonths}-${m.monthKey}`}
                              initial={prefersReducedMotion ? false : { scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{
                                duration: 0.34,
                                delay: prefersReducedMotion ? 0 : idx * 0.028,
                                ease: EASE_OUT_EXPO,
                              }}
                              className={`${barWidth} rounded-t-md transition-opacity ${
                                hoveredTrendIndex !== null && !isHovered
                                  ? 'bg-emerald-600/50'
                                  : 'bg-emerald-600'
                              }`}
                              style={{ height: `${incH}%`, originY: 1 }}
                            />
                            <motion.div
                              key={`exp-${selectedMonth}-${horizonMonths}-${m.monthKey}`}
                              initial={prefersReducedMotion ? false : { scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{
                                duration: 0.34,
                                delay: prefersReducedMotion ? 0 : idx * 0.028 + 0.03,
                                ease: EASE_OUT_EXPO,
                              }}
                              className={`${barWidth} rounded-t-md transition-opacity ${
                                hoveredTrendIndex !== null && !isHovered
                                  ? 'bg-rose-500/50'
                                  : 'bg-rose-500'
                              }`}
                              style={{ height: `${expH}%`, originY: 1 }}
                            />
                          </div>
                          <span
                            className={`text-[10px] sm:text-[11px] font-mono tabular-nums whitespace-nowrap ${
                              isSelected || isHovered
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
                            onMouseEnter={() => setHoveredTrendIndex(idx)}
                            onMouseLeave={() =>
                              setHoveredTrendIndex((prev) => (prev === idx ? null : prev))
                            }
                            onFocus={() => setHoveredTrendIndex(idx)}
                            onBlur={() =>
                              setHoveredTrendIndex((prev) => (prev === idx ? null : prev))
                            }
                            onClick={() => {
                              setHoveredTrendIndex(idx);
                              onSelectMonth(m.monthKey);
                            }}
                            aria-label={`${m.fullLabel}: Income ${fmt(m.income)}, Spending ${fmt(m.expense)}`}
                            className={`flex flex-col items-center h-full justify-end gap-2 rounded-xl px-1 py-1.5 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-teal-200 dark:ring-teal-800'
                                : isHovered
                                  ? 'bg-slate-50 dark:bg-slate-800/70'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {content}
                          </button>
                        );
                      }

                      return (
                        <div
                          key={m.monthKey}
                          tabIndex={0}
                          onMouseEnter={() => setHoveredTrendIndex(idx)}
                          onMouseLeave={() =>
                            setHoveredTrendIndex((prev) => (prev === idx ? null : prev))
                          }
                          onFocus={() => setHoveredTrendIndex(idx)}
                          onBlur={() =>
                            setHoveredTrendIndex((prev) => (prev === idx ? null : prev))
                          }
                          onClick={() =>
                            setHoveredTrendIndex((prev) => (prev === idx ? null : idx))
                          }
                          className={`flex flex-col items-center h-full justify-end gap-2 rounded-xl px-1 py-1.5 cursor-pointer ${
                            isSelected
                              ? 'bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-teal-200 dark:ring-teal-800'
                              : ''
                          }`}
                        >
                          {content}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={`forecast-view-${horizonMonths}`}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
              className="space-y-5"
            >
              {/* Runway Status Callout */}
              {semesterForecast.firstShortfallMonth ? (
                <div
                  role="status"
                  className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900 dark:text-rose-200"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Projected cash shortfall starting{' '}
                        {
                          semesterForecast.points.find(
                            (p) => p.monthKey === semesterForecast.firstShortfallMonth
                          )?.fullLabel
                        }
                      </p>
                      <p className="text-rose-700 dark:text-rose-300 mt-0.5">
                        Balance drops to{' '}
                        <span className="font-mono font-bold tabular-nums">
                          -{fmt(semesterForecast.shortfallAmount)}
                        </span>{' '}
                        after scheduled recurring bills and unpaid Uni Fee challans.
                      </p>
                    </div>
                  </div>
                  {onOpenUniversityFee && semesterForecast.totalUnpaidUniFees > 0 && (
                    <button
                      type="button"
                      onClick={onOpenUniversityFee}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Review Uni Fees
                    </button>
                  )}
                </div>
              ) : (
                <div
                  role="status"
                  className="rounded-2xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Wallet runway covers all {horizonMonths}-month recurring bills and unpaid Uni Fee challans
                      </p>
                      <p className="text-emerald-700 dark:text-emerald-300 mt-0.5">
                        Lowest projected balance:{' '}
                        <span className="font-mono font-bold tabular-nums">
                          {fmt(semesterForecast.lowestBalance)}
                        </span>
                        {semesterForecast.beyondHorizonUniFees > 0 && (
                          <>
                            {' '}
                            · Plus{' '}
                            <span className="font-mono font-semibold tabular-nums">
                              {fmt(semesterForecast.beyondHorizonUniFees)}
                            </span>{' '}
                            in Uni Fees due after {horizonMonths} months
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Forecast Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-2xl">
                <div className="p-3.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Wallet className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="truncate">Current Wallets</span>
                  </div>
                  <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white mt-1 truncate">
                    {fmt(semesterForecast.startingWalletBalance)}
                  </p>
                </div>
                <div className="p-3.5 min-w-0 border-l border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Repeat className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="truncate">Recurring Bills ({horizonMonths}M)</span>
                  </div>
                  <p className="font-mono text-base font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1 truncate">
                    {fmt(semesterForecast.totalRecurringBills)}
                  </p>
                </div>
                <div className="p-3.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <GraduationCap className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="truncate">Unpaid Uni Fees</span>
                  </div>
                  <p className="font-mono text-base font-bold tabular-nums text-indigo-700 dark:text-indigo-400 mt-1 truncate">
                    {fmt(semesterForecast.totalUnpaidUniFees)}
                  </p>
                </div>
                <div className="p-3.5 min-w-0 border-l border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <TrendingUp className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="truncate">Projected End ({horizonMonths}M)</span>
                  </div>
                  <p
                    className={`font-mono text-base font-bold tabular-nums mt-1 truncate ${
                      semesterForecast.endingWalletBalance >= 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {semesterForecast.endingWalletBalance < 0 && !shouldMask ? '-' : ''}
                    {fmt(Math.abs(semesterForecast.endingWalletBalance))}
                  </p>
                </div>
              </div>

              {/* Chart Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                    Expected Income
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                    Recurring Bills
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600" />
                    Unpaid Uni Fees
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-0.5 bg-teal-600 dark:bg-teal-400 rounded-full" />
                    Wallet Balance Line
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">Hover or tap any month</span>
              </div>

              {/* Combined Outflow/Income Bars + Wallet Balance Line Chart */}
              <div className="overflow-x-auto pb-1">
                <div
                  className={`relative h-68 pt-14 sm:pt-12 ${
                    horizonMonths === 12 ? 'min-w-[580px] sm:min-w-0' : ''
                  }`}
                >
                  {/* Floating Interactive Forecast Tooltip */}
                  <AnimatePresence>
                    {hoveredForecastPoint && hoveredForecastIndex !== null && (
                      <motion.div
                        key={`forecast-tip-${hoveredForecastPoint.monthKey}`}
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
                        role="tooltip"
                        style={getTooltipPositionStyle(
                          hoveredForecastIndex,
                          semesterForecast.points.length
                        )}
                        className="pointer-events-none absolute top-0 z-30 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700/80 px-3 py-2 text-[11px] shadow-xl whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-3 mb-0.5">
                          <span className="font-display font-bold text-xs text-white">
                            {hoveredForecastPoint.fullLabel}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              hoveredForecastPoint.projectedWalletBalance < 0
                                ? 'text-rose-300'
                                : 'text-teal-300'
                            }`}
                          >
                            Bal {hoveredForecastPoint.projectedWalletBalance < 0 && !shouldMask ? '-' : ''}
                            {fmt(Math.abs(hoveredForecastPoint.projectedWalletBalance))}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 font-mono tabular-nums text-[10px]">
                          <span className="text-emerald-300">
                            In {fmt(hoveredForecastPoint.projectedIncome)}
                          </span>
                          <span className="text-amber-300">
                            Rec {fmt(hoveredForecastPoint.recurringBills)}
                          </span>
                          <span className="text-indigo-300">
                            Fees {fmt(hoveredForecastPoint.unpaidUniFees)}
                          </span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* SVG Wallet Balance Line Overlay with Animated Path Draw */}
                  {balanceLineGeometry && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-14 sm:top-12 bottom-7 w-full h-[calc(100%-5.25rem)] sm:h-[calc(100%-4.75rem)] z-10 overflow-visible"
                    >
                      {balanceLineGeometry.showZeroLine && (
                        <line
                          x1="0"
                          x2="100"
                          y1={balanceLineGeometry.zeroY}
                          y2={balanceLineGeometry.zeroY}
                          stroke="currentColor"
                          strokeDasharray="2 2"
                          className="text-rose-400/70"
                          strokeWidth="0.6"
                        />
                      )}
                      <motion.path
                        key={`bal-line-${horizonMonths}`}
                        d={balanceLineGeometry.pathD}
                        fill="none"
                        stroke="#0D9488"
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0.4 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
                      />
                      {balanceLineGeometry.coords.map((pt, idx) => {
                        const activeNode =
                          hoveredForecastIndex === idx ||
                          selectedForecastPoint?.monthKey === pt.monthKey;
                        return (
                          <motion.circle
                            key={pt.monthKey}
                            cx={pt.x}
                            cy={pt.y}
                            r={activeNode ? '2.1' : '1.3'}
                            vectorEffect="non-scaling-stroke"
                            fill={pt.negative ? '#E11D48' : '#0D9488'}
                            stroke="#FFFFFF"
                            strokeWidth="0.6"
                            initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{
                              duration: 0.22,
                              delay: prefersReducedMotion ? 0 : 0.12 + idx * 0.03,
                              ease: EASE_OUT_EXPO,
                            }}
                          />
                        );
                      })}
                    </svg>
                  )}

                  <div
                    className={`relative z-20 grid h-full items-end ${
                      horizonMonths === 12
                        ? 'grid-cols-12 gap-1 sm:gap-2'
                        : 'grid-cols-6 gap-1.5 sm:gap-4'
                    }`}
                  >
                    {semesterForecast.points.map((pt, idx) => {
                      const incH =
                        pt.projectedIncome > 0
                          ? Math.max(5, (pt.projectedIncome / semesterForecast.maxBarVal) * 100)
                          : 0;
                      const recH =
                        pt.recurringBills > 0
                          ? Math.max(4, (pt.recurringBills / semesterForecast.maxBarVal) * 100)
                          : 0;
                      const feeH =
                        pt.unpaidUniFees > 0
                          ? Math.max(5, (pt.unpaidUniFees / semesterForecast.maxBarVal) * 100)
                          : 0;
                      const otherH =
                        pt.scheduledExpenses > 0
                          ? Math.max(4, (pt.scheduledExpenses / semesterForecast.maxBarVal) * 100)
                          : 0;
                      const isFocused = selectedForecastPoint?.monthKey === pt.monthKey;
                      const isHovered = hoveredForecastIndex === idx;
                      const barW = horizonMonths === 12 ? 'w-2 sm:w-2.5' : 'w-2.5 sm:w-3.5';

                      return (
                        <button
                          key={pt.monthKey}
                          type="button"
                          onMouseEnter={() => setHoveredForecastIndex(idx)}
                          onMouseLeave={() =>
                            setHoveredForecastIndex((prev) => (prev === idx ? null : prev))
                          }
                          onFocus={() => setHoveredForecastIndex(idx)}
                          onBlur={() =>
                            setHoveredForecastIndex((prev) => (prev === idx ? null : prev))
                          }
                          onClick={() => {
                            setHoveredForecastIndex(idx);
                            setActiveForecastMonth(pt.monthKey);
                          }}
                          aria-label={`${pt.fullLabel}: Balance ${fmt(pt.projectedWalletBalance)}, Recurring ${fmt(pt.recurringBills)}, Uni Fees ${fmt(pt.unpaidUniFees)}`}
                          className={`flex flex-col items-center h-full justify-end gap-2 rounded-xl px-1 py-1.5 transition-colors cursor-pointer ${
                            isFocused
                              ? 'bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-teal-200 dark:ring-teal-800'
                              : isHovered
                                ? 'bg-slate-50/80 dark:bg-slate-800/70'
                                : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 flex-1">
                            <motion.div
                              key={`finc-${horizonMonths}-${pt.monthKey}`}
                              initial={prefersReducedMotion ? false : { scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{
                                duration: 0.34,
                                delay: prefersReducedMotion ? 0 : idx * 0.028,
                                ease: EASE_OUT_EXPO,
                              }}
                              className={`${barW} rounded-t-md bg-emerald-600/85`}
                              style={{ height: `${incH}%`, originY: 1 }}
                            />
                            <motion.div
                              key={`fout-${horizonMonths}-${pt.monthKey}`}
                              initial={prefersReducedMotion ? false : { scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{
                                duration: 0.34,
                                delay: prefersReducedMotion ? 0 : idx * 0.028 + 0.03,
                                ease: EASE_OUT_EXPO,
                              }}
                              style={{ originY: 1 }}
                              className={`${barW} flex flex-col justify-end h-full overflow-hidden rounded-t-md`}
                            >
                              {feeH > 0 && (
                                <div
                                  className="w-full bg-indigo-600"
                                  style={{ height: `${feeH}%` }}
                                />
                              )}
                              {recH > 0 && (
                                <div
                                  className="w-full bg-amber-500"
                                  style={{ height: `${recH}%` }}
                                />
                              )}
                              {otherH > 0 && (
                                <div
                                  className="w-full bg-rose-500"
                                  style={{ height: `${otherH}%` }}
                                />
                              )}
                            </motion.div>
                          </div>
                          <span
                            className={`text-[10px] sm:text-[11px] font-mono tabular-nums whitespace-nowrap ${
                              pt.projectedWalletBalance < 0
                                ? 'font-bold text-rose-600 dark:text-rose-400'
                                : isFocused || isHovered
                                  ? 'font-bold text-teal-700 dark:text-teal-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {pt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Selected Forecast Month Detail Strip */}
              <AnimatePresence mode="wait">
                {selectedForecastPoint && (
                  <motion.div
                    key={selectedForecastPoint.monthKey}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 sm:p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-display font-bold text-sm text-slate-900 dark:text-white">
                          {selectedForecastPoint.fullLabel}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {selectedForecastPoint.isCurrentMonth ? 'Current Month' : 'Projected'}
                        </span>
                      </div>
                      <div className="text-xs font-mono font-bold tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400 font-sans font-medium mr-1.5">
                          Projected Balance:
                        </span>
                        <span
                          className={
                            selectedForecastPoint.projectedWalletBalance >= 0
                              ? 'text-teal-700 dark:text-teal-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }
                        >
                          {selectedForecastPoint.projectedWalletBalance < 0 && !shouldMask ? '-' : ''}
                          {fmt(Math.abs(selectedForecastPoint.projectedWalletBalance))}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">Expected Income</span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {fmt(selectedForecastPoint.projectedIncome)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">Recurring Bills</span>
                        <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                          {fmt(selectedForecastPoint.recurringBills)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Unpaid Uni Fees
                          {selectedForecastPoint.unpaidFeeCount > 0
                            ? ` (${selectedForecastPoint.unpaidFeeCount})`
                            : ''}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-400">
                          {fmt(selectedForecastPoint.unpaidUniFees)}
                        </span>
                      </div>
                    </div>

                    {selectedForecastPoint.unpaidFeeLabels.length > 0 && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Due challans: {selectedForecastPoint.unpaidFeeLabels.join(' · ')}
                      </p>
                    )}

                    {(onOpenUniversityFee || onOpenRecurring) && (
                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
                        {onOpenUniversityFee && (
                          <button
                            type="button"
                            onClick={onOpenUniversityFee}
                            className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            <span>Open Uni Fee Ledger</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onOpenRecurring && (
                          <button
                            type="button"
                            onClick={onOpenRecurring}
                            className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            <span>{readOnly ? 'View Recurring Schedules' : 'Manage Recurring Schedules'}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>
    </div>
  );
};
