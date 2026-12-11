import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  FileSpreadsheet,
  HandCoins,
  LayoutDashboard,
  Lock,
  Moon,
  PieChart,
  Receipt,
  Sun,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import {
  computeWaqasLoanLedger,
  getSharedLedgerMeta,
  subscribeSharedEntries,
  subscribeSharedLoans,
  subscribeSharedMonthlyConfigs,
} from '../services/ledgerService';
import {
  DEFAULT_CURRENCY,
  type CategoryType,
  type LedgerEntry,
  type MonthlyConfig,
  type SharedLedgerMeta,
  type WaqasLoanEntry,
} from '../types';
import { exportMonthlyExcel } from '../utils/exportExcel';
import { getCurrentMonthKey, shiftMonthKey } from '../utils/formatters';
import { AnalyticsView } from './AnalyticsView';
import { ExpTrackerLogo } from './ExpTrackerLogo';
import { MonthlySummaryView } from './MonthlySummaryView';
import { OfflineIndicator } from './PWAInstallButton';
import { TransactionList, type TransactionFilterIntent } from './TransactionList';
import { WaqasLoanView } from './WaqasLoanView';

interface ReadOnlyShareViewProps {
  shareToken: string;
  onExitPreview?: () => void;
}

type ReadOnlyTab = 'summary' | 'transactions' | 'loan' | 'breakdown';

export const ReadOnlyShareView: React.FC<ReadOnlyShareViewProps> = ({
  shareToken,
  onExitPreview,
}) => {
  const { theme, toggleTheme } = useAppPreferences();
  const [loading, setLoading] = useState(true);
  const [revoked, setRevoked] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [meta, setMeta] = useState<SharedLedgerMeta | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loans, setLoans] = useState<WaqasLoanEntry[]>([]);
  const [monthlyConfigs, setMonthlyConfigs] = useState<Record<string, MonthlyConfig>>({});
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [activeTab, setActiveTab] = useState<ReadOnlyTab>('summary');
  const [txFilterIntent, setTxFilterIntent] = useState<TransactionFilterIntent | null>(null);

  useEffect(() => {
    let active = true;
    let unsubEntries: (() => void) | undefined;
    let unsubLoans: (() => void) | undefined;
    let unsubConfigs: (() => void) | undefined;

    async function init() {
      setLoading(true);
      setRevoked(false);
      setEntries([]);
      setLoans([]);
      setMonthlyConfigs({});
      try {
        const fetchedMeta = await getSharedLedgerMeta(shareToken);
        if (!active) return;

        if (!fetchedMeta) {
          setMeta(null);
          setRevoked(true);
          setLoading(false);
          return;
        }

        setMeta(fetchedMeta);
        if (fetchedMeta.scope === 'loan') {
          setActiveTab('loan');
        } else {
          setActiveTab('summary');
        }

        const handleRevoked = () => {
          if (!active) return;
          setRevoked(true);
          setLoading(false);
        };

        if (fetchedMeta.scope === 'transactions' || fetchedMeta.scope === 'combined') {
          unsubEntries = subscribeSharedEntries(
            shareToken,
            fetchedMeta.scope,
            (items) => {
              if (!active) return;
              setEntries(items);
              if (items.length > 0) {
                const current = getCurrentMonthKey();
                if (!items.some((e) => e.monthKey === current)) {
                  setSelectedMonth(items[0].monthKey);
                }
              }
              setLoading(false);
            },
            handleRevoked
          );

          unsubConfigs = subscribeSharedMonthlyConfigs(shareToken, fetchedMeta.scope, (cfgs) => {
            if (!active) return;
            setMonthlyConfigs(cfgs);
          });
        }

        if (fetchedMeta.scope === 'loan' || fetchedMeta.scope === 'combined') {
          unsubLoans = subscribeSharedLoans(
            shareToken,
            fetchedMeta.scope,
            (loanItems) => {
              if (!active) return;
              setLoans(loanItems);
              setLoading(false);
            },
            handleRevoked
          );
        }
      } catch {
        if (!active) return;
        setRevoked(true);
        setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
      if (unsubEntries) unsubEntries();
      if (unsubLoans) unsubLoans();
      if (unsubConfigs) unsubConfigs();
    };
  }, [shareToken]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([getCurrentMonthKey(), selectedMonth]);
    for (const e of entries) set.add(e.monthKey);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [entries, selectedMonth]);

  const monthEntries = useMemo(
    () => entries.filter((e) => e.monthKey === selectedMonth),
    [entries, selectedMonth]
  );

  const previousMonthKey = useMemo(() => shiftMonthKey(selectedMonth, -1), [selectedMonth]);
  const previousMonthConfig = monthlyConfigs[previousMonthKey] || null;
  const previousMonthClosingBalance = useMemo(() => {
    const prevEntries = entries.filter((e) => e.monthKey === previousMonthKey);
    const hasConfig = Boolean(monthlyConfigs[previousMonthKey]);
    if (!hasConfig && prevEntries.length === 0) return null;
    const prevOpening = monthlyConfigs[previousMonthKey]?.openingBalance || 0;
    const prevIncome = prevEntries
      .filter((e) => e.type === 'income' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    const prevExpense = prevEntries
      .filter((e) => e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    return prevOpening + prevIncome - prevExpense;
  }, [entries, monthlyConfigs, previousMonthKey]);

  const loanStats = useMemo(() => {
    const res = computeWaqasLoanLedger(loans);
    return {
      totalLent: res.totalLent,
      totalRepaid: res.totalRepaid,
      outstandingBalance: res.outstandingBalance,
      count: loans.length,
    };
  }, [loans]);

  const handleSelectCategoryAndOpen = (categoryName: string, type: CategoryType) => {
    setTxFilterIntent({
      category: categoryName,
      type,
      nonce: Date.now(),
    });
    setActiveTab('transactions');
  };

  const handleReturnHome = () => {
    if (onExitPreview) {
      onExitPreview();
    } else {
      window.location.href = '/';
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-11 h-11 flex items-center justify-center mx-auto">
            <ExpTrackerLogo className="w-11 h-11" />
          </div>
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Loading shared ledger...</p>
        </div>
      </div>
    );
  }

  if (revoked || !meta) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Share Link Unavailable
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
            This read-only ledger link has been disabled by the owner or is invalid.
          </p>
          <button
            type="button"
            onClick={handleReturnHome}
            className="mt-6 w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Go to ExpTracker</span>
          </button>
        </div>
      </div>
    );
  }

  const scopeLabel =
    meta.scope === 'transactions'
      ? 'Transactions Only · Read-Only'
      : meta.scope === 'loan'
        ? 'Waqas Loan Only · Read-Only'
        : 'Combined Workbook · Read-Only';

  const navTabs: Array<{
    id: ReadOnlyTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> =
    meta.scope === 'loan'
      ? [{ id: 'loan', label: 'Waqas Loan', icon: HandCoins }]
      : meta.scope === 'transactions'
        ? [
            { id: 'summary', label: 'Summary', icon: LayoutDashboard },
            { id: 'transactions', label: 'Transactions', icon: Receipt },
            { id: 'breakdown', label: 'Breakdown', icon: PieChart },
          ]
        : [
            { id: 'summary', label: 'Summary', icon: LayoutDashboard },
            { id: 'transactions', label: 'Transactions', icon: Receipt },
            { id: 'loan', label: 'Waqas Loan', icon: HandCoins },
            { id: 'breakdown', label: 'Breakdown', icon: PieChart },
          ];

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportMonthlyExcel({
        entries: meta.scope === 'loan' ? [] : entries,
        loans: meta.scope === 'transactions' ? [] : loans,
        monthlyConfig: monthlyConfigs[selectedMonth] || null,
        monthKey: selectedMonth,
        ledgerTitle: meta.ledgerTitle,
        scope: meta.scope,
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F4F7FA] dark:bg-slate-950 flex flex-col pb-20 lg:pb-10">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 w-full pt-safe-header bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="h-14 w-full max-w-6xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-teal-700 flex items-center justify-center text-white shrink-0">
              <Eye className="w-4 h-4" />
            </div>
            <h1 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              {meta.ledgerTitle}
            </h1>
          </div>

          {navTabs.length > 1 && (
            <nav
              aria-label="Shared sections"
              className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
            >
              {navTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? 'text-teal-700 dark:text-teal-400 font-bold border-b-2 border-teal-700 dark:border-teal-400'
                      : 'hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="min-h-[38px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span className="hidden sm:inline">
                {exporting ? 'Exporting...' : 'Export Excel'}
              </span>
              <span className="sm:hidden">.xlsx</span>
            </button>

            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="min-h-[38px] flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Exit Preview</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <OfflineIndicator />

      <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-5">
        <div className="rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-teal-900 dark:text-teal-200">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>
              <strong>{scopeLabel}</strong> — Edit and delete controls are disabled.
            </span>
          </div>
          <span className="font-mono font-semibold shrink-0">{DEFAULT_CURRENCY} (Rs.)</span>
        </div>

        {activeTab === 'summary' && meta.scope !== 'loan' && (
          <MonthlySummaryView
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            availableMonths={availableMonths}
            monthEntries={monthEntries}
            monthlyConfig={monthlyConfigs[selectedMonth] || null}
            previousMonthConfig={previousMonthConfig}
            previousMonthClosingBalance={previousMonthClosingBalance}
            categories={[]}
            currency={DEFAULT_CURRENCY}
            readOnly
            showLoanSummary={meta.scope === 'combined'}
            loanStats={meta.scope === 'combined' ? loanStats : undefined}
            onSelectCategory={handleSelectCategoryAndOpen}
            onOpenBreakdownTab={() => setActiveTab('breakdown')}
            onOpenLoanTab={meta.scope === 'combined' ? () => setActiveTab('loan') : undefined}
          />
        )}

        {activeTab === 'transactions' && meta.scope !== 'loan' && (
          <TransactionList
            entries={monthEntries}
            currency={DEFAULT_CURRENCY}
            readOnly
            initialCategoryFilter={txFilterIntent}
            onExportExcel={handleExport}
          />
        )}

        {activeTab === 'loan' && meta.scope !== 'transactions' && (
          <WaqasLoanView
            loans={loans}
            currency={DEFAULT_CURRENCY}
            readOnly
            onExportExcel={handleExport}
          />
        )}

        {activeTab === 'breakdown' && meta.scope !== 'loan' && (
          <AnalyticsView
            allEntries={entries}
            monthEntries={monthEntries}
            selectedMonth={selectedMonth}
            monthlyConfig={monthlyConfigs[selectedMonth] || null}
            currency={DEFAULT_CURRENCY}
            readOnly
            onSelectMonth={setSelectedMonth}
            onSelectCategory={handleSelectCategoryAndOpen}
          />
        )}
      </main>

      {/* Mobile Bottom Nav */}
      {navTabs.length > 1 && (
        <nav
          aria-label="Read-only navigation"
          style={{ gridTemplateColumns: `repeat(${navTabs.length}, minmax(0, 1fr))` }}
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[4rem] pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid items-center"
        >
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  activeTab === tab.id ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-semibold">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
};
