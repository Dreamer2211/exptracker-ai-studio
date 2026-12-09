import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  EyeOff,
  GraduationCap,
  Handshake,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';

interface QuickTourModalProps {
  isOpen: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

const TOUR_STEPS = [
  {
    title: 'Welcome to ExpTracker',
    description:
      'Your fast, offline-first personal ledger built for PKR wallets, university life, and seamless sync across Web and Android.',
    icon: Sparkles,
    badge: 'Offline-First',
  },
  {
    title: '3-Second Quick Log (+)',
    description:
      'Tap the floating + button anywhere to log Feeder Bus, Hiace Van, Canteen, Expenses, Income, Transfers between accounts, or snap a compressed receipt photo.',
    icon: Zap,
    badge: 'Fast Entry',
  },
  {
    title: 'University Fee & Challan Ledger',
    description:
      'Track semester tuition, lab, and hostel challans with Paid/Partial/Pending statuses, due dates, photo proofs, and optional sync to Education expenses.',
    icon: GraduationCap,
    badge: 'Uni Fee',
  },
  {
    title: 'Waqas Loan Sign & Balance',
    description:
      'Keep clear track of money Received (green ↙) vs Repaid (red ↗) with running balances and read-only capability share links.',
    icon: Handshake,
    badge: 'Waqas Loan',
  },
  {
    title: 'Privacy Masking & Biometric Lock',
    description:
      'Tap the Eye icon in the header anytime to hide rupee figures (Rs. •••••), and enable Fingerprint / Device Unlock in Settings for cold-start protection.',
    icon: EyeOff,
    badge: 'Privacy Shield',
  },
  {
    title: 'Budgets, Accounts & OTA Updates',
    description:
      'Monitor monthly budgets, live account balances, Excel .xlsx backups, and seamless background app updates right from Settings.',
    icon: BarChart3,
    badge: 'Ready to Start',
  },
];

export const QuickTourModal: React.FC<QuickTourModalProps> = ({
  isOpen,
  onComplete,
  onSkip,
}) => {
  const [stepIndex, setStepIndex] = useState(0);

  if (!isOpen) return null;

  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const Icon = step.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-tour-title"
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              {step.badge} · Step {stepIndex + 1} of {TOUR_STEPS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onSkip}
            className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Skip Tour</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 text-center space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 flex items-center justify-center mx-auto">
            <Icon className="w-8 h-8" />
          </div>
          <h2 id="quick-tour-title" className="font-display text-xl font-bold text-slate-900 dark:text-white">
            {step.title}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {step.description}
          </p>

          <div className="flex items-center justify-center gap-1.5 pt-1">
            {TOUR_STEPS.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-6 bg-teal-700 dark:bg-teal-400'
                    : 'w-1.5 bg-slate-200 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={onComplete}
              className="flex-1 min-h-[44px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Get Started</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
              className="flex-1 min-h-[44px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Next ({stepIndex + 1}/{TOUR_STEPS.length})</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
