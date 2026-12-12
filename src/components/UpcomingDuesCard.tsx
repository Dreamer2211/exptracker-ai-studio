import React from 'react';
import { BellRing, CalendarClock, CheckCircle2, X } from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import type { UpcomingDueItem } from '../services/notificationService';
import type { UniversityFeeEntry } from '../types';

interface UpcomingDuesCardProps {
  dues: UpcomingDueItem[];
  readOnly?: boolean;
  onDismiss: () => void;
  onMarkFeePaid: (fee: UniversityFeeEntry) => Promise<void>;
  onOpenUniversityFee?: () => void;
  onOpenRecurring?: () => void;
}

export const UpcomingDuesCard: React.FC<UpcomingDuesCardProps> = ({
  dues,
  readOnly = false,
  onDismiss,
  onMarkFeePaid,
  onOpenUniversityFee,
  onOpenRecurring,
}) => {
  const { formatMoney } = useAppPreferences();
  if (dues.length === 0) return null;

  return (
    <div className="rounded-3xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/75 dark:bg-amber-950/30 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Upcoming &amp; Overdue Dues ({dues.length})
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              University fees &amp; scheduled items due within the next 3 days
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss due alerts"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 space-y-2">
        {dues.slice(0, 4).map((due) => (
          <div
            key={due.id}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {due.title}
                </span>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    due.isOverdue
                      ? 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300'
                      : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {due.isOverdue
                    ? `Overdue (${due.dueDate})`
                    : due.daysUntil === 0
                      ? 'Due Today'
                      : `Due in ${due.daysUntil}d`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                <span>{due.subtitle}</span>
              </p>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                {formatMoney(due.amount)}
              </span>
              {!readOnly && due.feeEntry ? (
                <button
                  type="button"
                  onClick={() => void onMarkFeePaid(due.feeEntry!)}
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Paid</span>
                </button>
              ) : (due.source === 'universityFee' ? onOpenUniversityFee : onOpenRecurring) ? (
                <button
                  type="button"
                  onClick={due.source === 'universityFee' ? onOpenUniversityFee : onOpenRecurring}
                  className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  View
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
