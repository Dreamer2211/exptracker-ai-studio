import {
  generateOccurrenceDatesForRule,
  normalizeUniversityFeeRecord,
} from '../services/ledgerService';
import type { LedgerEntry, RecurringRule, UniversityFeeEntry } from '../types';
import {
  formatMonthLabel,
  formatShortMonthLabel,
  getCurrentMonthKey,
  getMonthEndISO,
  getTodayISO,
  shiftMonthKey,
} from './formatters';

export interface HistoricalCashflowMonth {
  monthKey: string;
  label: string;
  fullLabel: string;
  income: number;
  expense: number;
  net: number;
}

export interface HistoricalCashflowResult {
  stats: HistoricalCashflowMonth[];
  maxVal: number;
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
  avgIncome: number;
  avgExpense: number;
}

export interface ForecastMonthPoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  isCurrentMonth: boolean;
  /** Expected income in this month (logged/remaining + unlogged recurring income) */
  projectedIncome: number;
  /** Recurring bills active in this month (both pre-synced and unlogged) */
  recurringBills: number;
  /** Other future-scheduled non-recurring expenses logged in this month */
  scheduledExpenses: number;
  /** Remaining unpaid University Fee challans due in this month (overdue bucketed in current month) */
  unpaidUniFees: number;
  /** Number of unpaid challans due in this month */
  unpaidFeeCount: number;
  /** Human-readable titles of unpaid challans due in this month */
  unpaidFeeLabels: string[];
  /** Total monthly outflow shown in the chart (recurringBills + scheduledExpenses + unpaidUniFees) */
  totalOutflow: number;
  /** Projected wallet balance at the end of this month */
  projectedWalletBalance: number;
}

export interface SemesterForecastResult {
  horizonMonths: 6 | 12;
  startingWalletBalance: number;
  points: ForecastMonthPoint[];
  totalProjectedIncome: number;
  totalRecurringBills: number;
  totalUnpaidUniFees: number;
  /** Unpaid uni fees whose due dates fall beyond the selected 6M/12M window */
  beyondHorizonUniFees: number;
  endingWalletBalance: number;
  lowestBalance: number;
  lowestBalanceMonth: string | null;
  firstShortfallMonth: string | null;
  shortfallAmount: number;
  maxBarVal: number;
}

export function buildHistoricalCashflow(
  allEntries: LedgerEntry[],
  anchorMonthKey: string,
  windowMonths: 6 | 12
): HistoricalCashflowResult {
  const stats: HistoricalCashflowMonth[] = [];
  for (let i = -(windowMonths - 1); i <= 0; i += 1) {
    const monthKey = shiftMonthKey(anchorMonthKey, i);
    const list = allEntries.filter(
      (e) =>
        e.monthKey === monthKey &&
        e.type !== 'transfer' &&
        e.category.trim().toLowerCase() !== 'transfer'
    );
    const income = list
      .filter((e) => e.type === 'income')
      .reduce((s, e) => s + e.amount, 0);
    const expense = list
      .filter((e) => e.type === 'expense')
      .reduce((s, e) => s + e.amount, 0);
    stats.push({
      monthKey,
      label: formatShortMonthLabel(monthKey),
      fullLabel: formatMonthLabel(monthKey),
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      net: Math.round((income - expense) * 100) / 100,
    });
  }

  const totalIncome = stats.reduce((s, m) => s + m.income, 0);
  const totalExpense = stats.reduce((s, m) => s + m.expense, 0);
  const totalNet = totalIncome - totalExpense;
  const maxVal = Math.max(1, ...stats.map((s) => Math.max(s.income, s.expense)));

  return {
    stats,
    maxVal,
    totalIncome,
    totalExpense,
    totalNet,
    avgIncome: totalIncome / windowMonths,
    avgExpense: totalExpense / windowMonths,
  };
}

export function buildSemesterForecast(params: {
  allEntries: LedgerEntry[];
  recurringRules: RecurringRule[];
  universityFees: UniversityFeeEntry[];
  currentWalletBalance: number;
  horizonMonths: 6 | 12;
}): SemesterForecastResult {
  const { allEntries, recurringRules, universityFees, currentWalletBalance, horizonMonths } =
    params;

  const today = getTodayISO();
  const currentMonthKey = getCurrentMonthKey();
  const months = Array.from({ length: horizonMonths }, (_, idx) =>
    shiftMonthKey(currentMonthKey, idx)
  );
  const horizonEndMonth = months[months.length - 1];
  const horizonEndDate = getMonthEndISO(horizonEndMonth);

  // Track recurring occurrences already materialized as ledger entries to prevent double-counting
  const existingRecurringKeys = new Set<string>();
  const existingEntryIds = new Set<string>();
  const loggedIncomeByMonth = new Map<string, number>();
  const loggedRecurringBillsByMonth = new Map<string, number>();
  const loggedOtherExpenseByMonth = new Map<string, number>();

  for (const e of allEntries) {
    existingEntryIds.add(e.id);
    if (e.recurringRuleId && e.date) {
      existingRecurringKeys.add(`${e.recurringRuleId}__${e.date}`);
    }
    if (e.monthKey < currentMonthKey || e.monthKey > horizonEndMonth) continue;

    if (e.type === 'transfer' || e.category.trim().toLowerCase() === 'transfer') continue;

    // For current month, only upcoming dated items or active recurring items affect upcoming chart expectations
    const isUpcomingInCurrentMonth = e.monthKey === currentMonthKey && e.date > today;
    const isFutureMonth = e.monthKey > currentMonthKey;

    if (e.type === 'income' && (isFutureMonth || isUpcomingInCurrentMonth)) {
      loggedIncomeByMonth.set(
        e.monthKey,
        (loggedIncomeByMonth.get(e.monthKey) || 0) + e.amount
      );
    } else if (e.type === 'expense') {
      if (e.recurringRuleId && (isFutureMonth || isUpcomingInCurrentMonth)) {
        loggedRecurringBillsByMonth.set(
          e.monthKey,
          (loggedRecurringBillsByMonth.get(e.monthKey) || 0) + e.amount
        );
      } else if (!e.recurringRuleId && (isFutureMonth || isUpcomingInCurrentMonth)) {
        loggedOtherExpenseByMonth.set(
          e.monthKey,
          (loggedOtherExpenseByMonth.get(e.monthKey) || 0) + e.amount
        );
      }
    }
  }

  // Project active recurring rules (skipping dates already skipped or already materialized)
  const unloggedRecIncomeByMonth = new Map<string, number>();
  const unloggedRecExpenseByMonth = new Map<string, number>();

  for (const rule of recurringRules) {
    if (!rule.active) continue;
    const skipped = new Set(rule.skippedDates || []);
    const occDates = generateOccurrenceDatesForRule(rule, horizonEndDate, 500);
    for (const occDate of occDates) {
      if (occDate <= today) continue;
      if (skipped.has(occDate)) continue;
      const monthKey = occDate.slice(0, 7);
      if (monthKey < currentMonthKey || monthKey > horizonEndMonth) continue;

      const key = `${rule.id}__${occDate}`;
      if (existingRecurringKeys.has(key) || existingEntryIds.has(`rec_${rule.id}_${occDate}`)) {
        // Already counted in account balance and loggedRecurringBillsByMonth / loggedIncomeByMonth
        continue;
      }

      if (rule.type === 'income') {
        unloggedRecIncomeByMonth.set(
          monthKey,
          (unloggedRecIncomeByMonth.get(monthKey) || 0) + rule.amount
        );
      } else {
        unloggedRecExpenseByMonth.set(
          monthKey,
          (unloggedRecExpenseByMonth.get(monthKey) || 0) + rule.amount
        );
      }
    }
  }

  // Bucket unpaid University Fee challans by due date month (overdue/past-due unpaid goes into current month)
  const unpaidFeesByMonth = new Map<
    string,
    { amount: number; count: number; labels: string[] }
  >();
  let beyondHorizonUniFees = 0;

  for (const rawFee of universityFees) {
    const fee = normalizeUniversityFeeRecord(rawFee);
    const remaining = Math.max(0, Math.round((fee.amount - fee.paidAmount) * 100) / 100);
    if (remaining <= 0 || fee.status === 'paid') continue;

    const rawDue = (fee.dueDate || fee.date || today).trim();
    const rawMonth = rawDue.slice(0, 7);
    const targetMonth = rawMonth < currentMonthKey ? currentMonthKey : rawMonth;

    if (targetMonth > horizonEndMonth) {
      beyondHorizonUniFees += remaining;
      continue;
    }

    const slot = unpaidFeesByMonth.get(targetMonth) || {
      amount: 0,
      count: 0,
      labels: [],
    };
    slot.amount += remaining;
    slot.count += 1;
    slot.labels.push(`${fee.semester} · ${fee.feeHead}`);
    unpaidFeesByMonth.set(targetMonth, slot);
  }

  let runningBalance = Math.round(currentWalletBalance * 100) / 100;
  let totalProjectedIncome = 0;
  let totalRecurringBills = 0;
  let totalUnpaidUniFees = 0;
  let lowestBalance = runningBalance;
  let lowestBalanceMonth: string | null = null;
  let firstShortfallMonth: string | null = null;
  let shortfallAmount = 0;

  const points: ForecastMonthPoint[] = months.map((monthKey) => {
    const loggedInc = loggedIncomeByMonth.get(monthKey) || 0;
    const unloggedInc = unloggedRecIncomeByMonth.get(monthKey) || 0;
    const projectedIncome = Math.round((loggedInc + unloggedInc) * 100) / 100;

    const loggedRecBills = loggedRecurringBillsByMonth.get(monthKey) || 0;
    const unloggedRecBills = unloggedRecExpenseByMonth.get(monthKey) || 0;
    const recurringBills = Math.round((loggedRecBills + unloggedRecBills) * 100) / 100;

    const scheduledExpenses = Math.round((loggedOtherExpenseByMonth.get(monthKey) || 0) * 100) / 100;
    const feeBucket = unpaidFeesByMonth.get(monthKey);
    const unpaidUniFees = Math.round((feeBucket?.amount || 0) * 100) / 100;

    // Only unlogged recurring changes + unpaid uni fees change wallet balance further,
    // since logged future entries are already factored into `currentWalletBalance`.
    runningBalance =
      Math.round((runningBalance + unloggedInc - unloggedRecBills - unpaidUniFees) * 100) / 100;

    totalProjectedIncome += projectedIncome;
    totalRecurringBills += recurringBills;
    totalUnpaidUniFees += unpaidUniFees;

    if (lowestBalanceMonth === null || runningBalance < lowestBalance) {
      lowestBalance = runningBalance;
      lowestBalanceMonth = monthKey;
    }
    if (firstShortfallMonth === null && runningBalance < 0) {
      firstShortfallMonth = monthKey;
      shortfallAmount = Math.abs(runningBalance);
    }

    const totalOutflow = Math.round((recurringBills + scheduledExpenses + unpaidUniFees) * 100) / 100;

    return {
      monthKey,
      label: formatShortMonthLabel(monthKey),
      fullLabel: formatMonthLabel(monthKey),
      isCurrentMonth: monthKey === currentMonthKey,
      projectedIncome,
      recurringBills,
      scheduledExpenses,
      unpaidUniFees,
      unpaidFeeCount: feeBucket?.count || 0,
      unpaidFeeLabels: feeBucket?.labels || [],
      totalOutflow,
      projectedWalletBalance: runningBalance,
    };
  });

  const maxBarVal = Math.max(
    1,
    ...points.map((p) => Math.max(p.projectedIncome, p.totalOutflow))
  );

  return {
    horizonMonths,
    startingWalletBalance: Math.round(currentWalletBalance * 100) / 100,
    points,
    totalProjectedIncome: Math.round(totalProjectedIncome * 100) / 100,
    totalRecurringBills: Math.round(totalRecurringBills * 100) / 100,
    totalUnpaidUniFees: Math.round(totalUnpaidUniFees * 100) / 100,
    beyondHorizonUniFees: Math.round(beyondHorizonUniFees * 100) / 100,
    endingWalletBalance: points[points.length - 1]?.projectedWalletBalance ?? currentWalletBalance,
    lowestBalance,
    lowestBalanceMonth,
    firstShortfallMonth,
    shortfallAmount,
    maxBarVal,
  };
}

export interface CombinedTimelinePoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  phase: 'past' | 'current' | 'future';
  income: number;
  actualExpense: number;
  recurringBills: number;
  unpaidUniFees: number;
  unpaidFeeCount: number;
  unpaidFeeLabels: string[];
  totalOutflow: number;
  net: number;
  /** Defined on current & future months to plot the wallet balance runway from today onward */
  projectedWalletBalance: number | null;
}

export interface CombinedTimelineResult {
  horizonMonths: 6 | 12;
  startingWalletBalance: number;
  points: CombinedTimelinePoint[];
  totalIncome: number;
  totalActualSpending: number;
  totalRecurringBills: number;
  totalUnpaidUniFees: number;
  beyondHorizonUniFees: number;
  endingWalletBalance: number;
  lowestBalance: number;
  lowestBalanceMonth: string | null;
  firstShortfallMonth: string | null;
  shortfallAmount: number;
  maxBarVal: number;
}

export function buildCombinedCashflowTimeline(params: {
  allEntries: LedgerEntry[];
  recurringRules: RecurringRule[];
  universityFees: UniversityFeeEntry[];
  currentWalletBalance: number;
  horizonMonths: 6 | 12;
}): CombinedTimelineResult {
  const { allEntries, recurringRules, universityFees, currentWalletBalance, horizonMonths } =
    params;

  const currentMonthKey = getCurrentMonthKey();
  // 6M: 2 past + current + 3 future = 6; 12M: 5 past + current + 6 future = 12
  const pastCount = horizonMonths === 12 ? 5 : 2;
  const futureCount = horizonMonths === 12 ? 7 : 4; // includes current month

  const pastMonths = Array.from({ length: pastCount }, (_, idx) =>
    shiftMonthKey(currentMonthKey, -(pastCount - idx))
  );
  const forwardForecast = buildSemesterForecast({
    allEntries,
    recurringRules,
    universityFees,
    currentWalletBalance,
    horizonMonths: futureCount === 7 ? 12 : 6,
  });
  const forwardSlice = forwardForecast.points.slice(0, futureCount);

  const pastPoints: CombinedTimelinePoint[] = pastMonths.map((monthKey) => {
    const list = allEntries.filter(
      (e) =>
        e.monthKey === monthKey &&
        e.type !== 'transfer' &&
        e.category.trim().toLowerCase() !== 'transfer'
    );
    const income = Math.round(
      list.filter((e) => e.type === 'income').reduce((s, e) => s + e.amount, 0) * 100
    ) / 100;
    const actualExpense = Math.round(
      list.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0) * 100
    ) / 100;
    return {
      monthKey,
      label: formatShortMonthLabel(monthKey),
      fullLabel: formatMonthLabel(monthKey),
      phase: 'past',
      income,
      actualExpense,
      recurringBills: 0,
      unpaidUniFees: 0,
      unpaidFeeCount: 0,
      unpaidFeeLabels: [],
      totalOutflow: actualExpense,
      net: Math.round((income - actualExpense) * 100) / 100,
      projectedWalletBalance: null,
    };
  });

  // For the current month, blend already-logged actuals this month with upcoming recurring + due unpaid Uni Fees
  const forwardPoints: CombinedTimelinePoint[] = forwardSlice.map((fp) => {
    const monthLogged = allEntries.filter(
      (e) =>
        e.monthKey === fp.monthKey &&
        e.type !== 'transfer' &&
        e.category.trim().toLowerCase() !== 'transfer'
    );
    const today = getTodayISO();
    const actualToDateIncome = fp.isCurrentMonth
      ? monthLogged
          .filter((e) => e.type === 'income' && e.date <= today)
          .reduce((s, e) => s + e.amount, 0)
      : 0;
    const actualToDateExpense = fp.isCurrentMonth
      ? monthLogged
          .filter((e) => e.type === 'expense' && e.date <= today)
          .reduce((s, e) => s + e.amount, 0)
      : 0;

    const income = Math.round((actualToDateIncome + fp.projectedIncome) * 100) / 100;
    const actualExpense = Math.round((actualToDateExpense + fp.scheduledExpenses) * 100) / 100;
    const totalOutflow =
      Math.round((actualExpense + fp.recurringBills + fp.unpaidUniFees) * 100) / 100;

    return {
      monthKey: fp.monthKey,
      label: fp.label,
      fullLabel: fp.fullLabel,
      phase: fp.isCurrentMonth ? 'current' : 'future',
      income,
      actualExpense,
      recurringBills: fp.recurringBills,
      unpaidUniFees: fp.unpaidUniFees,
      unpaidFeeCount: fp.unpaidFeeCount,
      unpaidFeeLabels: fp.unpaidFeeLabels,
      totalOutflow,
      net: Math.round((income - totalOutflow) * 100) / 100,
      projectedWalletBalance: fp.projectedWalletBalance,
    };
  });

  const points = [...pastPoints, ...forwardPoints];
  const lastForwardEndMonth = forwardSlice[forwardSlice.length - 1]?.monthKey || currentMonthKey;

  // Compute remaining unpaid uni fees beyond this slice's end
  let beyondHorizonUniFees = 0;
  for (const rawFee of universityFees) {
    const fee = normalizeUniversityFeeRecord(rawFee);
    const remaining = Math.max(0, Math.round((fee.amount - fee.paidAmount) * 100) / 100);
    if (remaining <= 0 || fee.status === 'paid') continue;
    const rawMonth = (fee.dueDate || fee.date || getTodayISO()).trim().slice(0, 7);
    if (rawMonth > lastForwardEndMonth) {
      beyondHorizonUniFees += remaining;
    }
  }

  let lowestBalance = Math.round(currentWalletBalance * 100) / 100;
  let lowestBalanceMonth: string | null = null;
  let firstShortfallMonth: string | null = null;
  let shortfallAmount = 0;
  for (const pt of forwardPoints) {
    if (pt.projectedWalletBalance === null) continue;
    if (lowestBalanceMonth === null || pt.projectedWalletBalance < lowestBalance) {
      lowestBalance = pt.projectedWalletBalance;
      lowestBalanceMonth = pt.monthKey;
    }
    if (firstShortfallMonth === null && pt.projectedWalletBalance < 0) {
      firstShortfallMonth = pt.monthKey;
      shortfallAmount = Math.abs(pt.projectedWalletBalance);
    }
  }

  const maxBarVal = Math.max(1, ...points.map((p) => Math.max(p.income, p.totalOutflow)));

  return {
    horizonMonths,
    startingWalletBalance: Math.round(currentWalletBalance * 100) / 100,
    points,
    totalIncome: Math.round(points.reduce((s, p) => s + p.income, 0) * 100) / 100,
    totalActualSpending: Math.round(points.reduce((s, p) => s + p.actualExpense, 0) * 100) / 100,
    totalRecurringBills: Math.round(points.reduce((s, p) => s + p.recurringBills, 0) * 100) / 100,
    totalUnpaidUniFees: Math.round(points.reduce((s, p) => s + p.unpaidUniFees, 0) * 100) / 100,
    beyondHorizonUniFees: Math.round(beyondHorizonUniFees * 100) / 100,
    endingWalletBalance:
      forwardPoints[forwardPoints.length - 1]?.projectedWalletBalance ?? currentWalletBalance,
    lowestBalance,
    lowestBalanceMonth,
    firstShortfallMonth,
    shortfallAmount,
    maxBarVal,
  };
}

