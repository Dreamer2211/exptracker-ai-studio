import React from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Scale } from 'lucide-react';
import { formatCurrency, formatMonthLabel, shiftMonthKey } from '../utils/formatters';

interface SummaryCardsProps {
  selectedMonth: string;
  onSelectMonth: (monthKey: string) => void;
  totalIncome: number;
  totalExpense: number;
  transactionCount: number;
  currency: string;
  availableMonths: string[];
}

export const SummaryCards: React.FC<SummaryCardsProps> = ({
  selectedMonth,
  onSelectMonth,
  totalIncome,
  totalExpense,
  transactionCount,
  currency,
  availableMonths,
}) => {
  const netBalance = totalIncome - totalExpense;
  const savingsRate =
    totalIncome > 0 ? Math.max(-100, Math.min(100, ((totalIncome - totalExpense) / totalIncome) * 100)) : 0;
  const expenseRatio =
    totalIncome > 0 ? Math.min(100, (totalExpense / totalIncome) * 100) : totalExpense > 0 ? 100 : 0;

  return (
    <section aria-label="Monthly Balance Summary" className="space-y-4">
      {/* Month Switcher Bar */}
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200/80 px-3 py-2">
        <button
          type="button"
          onClick={() => onSelectMonth(shiftMonthKey(selectedMonth, -1))}
          aria-label="Previous month"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <select
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => onSelectMonth(e.target.value)}
            className="font-display text-sm sm:text-base font-bold text-slate-900 bg-transparent border-0 focus:outline-none focus:ring-2 focus:ring-teal-600 rounded-lg px-2 py-1 cursor-pointer truncate"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => onSelectMonth(shiftMonthKey(selectedMonth, 1))}
          aria-label="Next month"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Balance Card (Play Store Budget Hero Card) */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 p-4 sm:p-6 text-white shadow-sm min-w-0 overflow-hidden">
        <div className="flex items-start justify-between gap-4 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-200/90 min-w-0">
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Net Balance · {formatMonthLabel(selectedMonth)}</span>
            </div>
            <p className="font-display text-2xl min-[380px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-2 truncate">
              {netBalance < 0 ? '-' : ''}
              {formatCurrency(Math.abs(netBalance), currency)}
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-xs text-slate-300">Entries</span>
            <p className="font-mono text-lg font-bold tabular-nums text-white">{transactionCount}</p>
          </div>
        </div>

        {/* Income vs Expense Ratio Meter */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 mb-1.5">
            <span>
              {totalIncome > 0
                ? `Spent ${expenseRatio.toFixed(0)}% of monthly income`
                : totalExpense > 0
                  ? 'No income recorded this month'
                  : 'No activity recorded this month'}
            </span>
            {totalIncome > 0 && (
              <span className="font-mono tabular-nums font-semibold text-teal-300">
                {savingsRate >= 0 ? `Saved ${savingsRate.toFixed(0)}%` : `Deficit`}
              </span>
            )}
          </div>
          <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                expenseRatio > 95 ? 'bg-rose-400' : expenseRatio > 75 ? 'bg-amber-400' : 'bg-teal-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(expenseRatio, totalExpense > 0 ? 4 : 0))}%` }}
            />
          </div>
        </div>

        {/* Income & Expense Split */}
        <div className="mt-5 grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:gap-3">
          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
              <ArrowDownLeft className="w-4 h-4 shrink-0" />
              <span>Income</span>
            </div>
            <p className="font-display text-lg sm:text-xl font-bold tabular-nums text-white mt-1 truncate">
              {formatCurrency(totalIncome, currency)}
            </p>
          </div>

          <div className="rounded-2xl bg-white/10 px-3.5 py-3 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-rose-300">
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              <span>Expense</span>
            </div>
            <p className="font-display text-lg sm:text-xl font-bold tabular-nums text-white mt-1 truncate">
              {formatCurrency(totalExpense, currency)}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
