import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BellRing,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import type { CategoryBudgetAlert } from '../services/budgetAlertService';
import { formatCurrency, formatMonthLabel } from '../utils/formatters';

interface BudgetAlertsPanelProps {
  alerts: CategoryBudgetAlert[];
  monthKey: string;
  currency: string;
  readOnly?: boolean;
  onSelectCategory?: (category: string) => void;
  onEditBudgets?: () => void;
  onDismiss?: () => void;
}

export const BudgetAlertsPanel: React.FC<BudgetAlertsPanelProps> = ({
  alerts,
  monthKey,
  currency,
  readOnly = false,
  onSelectCategory,
  onEditBudgets,
  onDismiss,
}) => {
  const { maskBalances } = useAppPreferences();
  const prefersReducedMotion = useReducedMotion();

  if (alerts.length === 0) return null;

  const shouldMask = !readOnly && maskBalances;
  const fmt = (amount: number) => (shouldMask ? 'Rs. •••••' : formatCurrency(amount, currency));

  const exceededCount = alerts.filter((a) => a.severity === 'exceeded').length;
  const warningCount = alerts.filter((a) => a.severity === 'warning').length;
  const hasExceeded = exceededCount > 0;

  return (
    <section
      aria-label="Category budget alerts"
      className={`rounded-3xl border shadow-sm overflow-hidden ${
        hasExceeded
          ? 'border-rose-200/90 dark:border-rose-900/80 bg-rose-50/45 dark:bg-rose-950/20'
          : 'border-amber-200/90 dark:border-amber-900/80 bg-amber-50/45 dark:bg-amber-950/20'
      }`}
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              hasExceeded
                ? 'bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300'
                : 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
            }`}
          >
            <BellRing className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Category Budget Alerts · {formatMonthLabel(monthKey)}
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {exceededCount > 0 && (
                <span className="font-semibold text-rose-700 dark:text-rose-400">
                  {exceededCount} reached/over 100% limit
                </span>
              )}
              {exceededCount > 0 && warningCount > 0 && <span> · </span>}
              {warningCount > 0 && (
                <span className="font-semibold text-amber-800 dark:text-amber-400">
                  {warningCount} above 80% threshold
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!readOnly && onEditBudgets && (
            <button
              type="button"
              onClick={onEditBudgets}
              className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Adjust Budgets</span>
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss budget alerts for this session"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Alert Items */}
      <div className="p-3.5 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {alerts.map((alert, idx) => {
          const isOver = alert.severity === 'exceeded';
          const barWidth = Math.min(100, Math.max(4, alert.percentUsed));
          return (
            <div
              key={alert.category}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5 min-w-0"
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isOver ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    )}
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {alert.category}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {fmt(alert.spent)} spent of {fmt(alert.budget)} limit
                  </p>
                </div>

                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 tabular-nums ${
                    isOver
                      ? 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300'
                      : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {isOver
                    ? alert.overBy > 0
                      ? `${alert.percentUsed.toFixed(0)}% · Over Budget`
                      : '100% Limit Reached'
                    : `${alert.percentUsed.toFixed(0)}% · Near 80%`}
                </span>
              </div>

              <div
                role="progressbar"
                aria-label={`${alert.category} budget alert progress`}
                aria-valuenow={Math.min(100, Math.round(alert.percentUsed))}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
              >
                <motion.div
                  initial={prefersReducedMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{
                    duration: 0.34,
                    delay: prefersReducedMotion ? 0 : idx * 0.04,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  style={{ width: `${barWidth}%`, originX: 0 }}
                  className={`h-full rounded-full ${isOver ? 'bg-rose-600' : 'bg-amber-500'}`}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    isOver
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-800 dark:text-amber-400'
                  }`}
                >
                  {alert.overBy > 0
                    ? `Over by ${fmt(alert.overBy)}`
                    : alert.remaining === 0
                      ? 'Rs. 0 remaining'
                      : `${fmt(alert.remaining)} remaining`}
                </span>

                {onSelectCategory && (
                  <button
                    type="button"
                    onClick={() => onSelectCategory(alert.category)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                  >
                    <span>Transactions</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
