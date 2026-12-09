import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Upload,
  X,
} from 'lucide-react';
import type {
  LedgerEntry,
  UserAccount,
  WaqasLoanEntry,
} from '../types';
import { formatCurrency, formatMonthLabel } from '../utils/formatters';
import {
  parseExcelWorkbook,
  remapDateToMonth,
  type ParsedExcelWorkbook,
} from '../utils/importExcel';

interface ExcelBackupImportSectionProps {
  selectedMonth: string;
  monthEntriesCount: number;
  loansCount: number;
  existingEntries: LedgerEntry[];
  existingLoans: WaqasLoanEntry[];
  existingAccounts: UserAccount[];
  currency: string;
  onExportExcel: () => Promise<void>;
  onDownloadTemplate: () => Promise<void>;
  onConfirmImport: (payload: {
    parsed: ParsedExcelWorkbook;
    skipDuplicates: boolean;
    restoreMismatchedDates: boolean;
    remapToSelectedMonth: boolean;
    applyOpeningBalance: boolean;
    applyBudgets: boolean;
  }) => Promise<{
    importedEntries: number;
    importedLoans: number;
    restoredEntryDates: number;
    restoredLoanDates: number;
    upsertedAccounts: number;
    updatedCategories: number;
  }>;
  onJumpToTransactions?: () => void;
}

export const ExcelBackupImportSection: React.FC<ExcelBackupImportSectionProps> = ({
  selectedMonth,
  monthEntriesCount,
  loansCount,
  existingEntries,
  existingLoans,
  existingAccounts,
  currency,
  onExportExcel,
  onDownloadTemplate,
  onConfirmImport,
  onJumpToTransactions,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [parsed, setParsed] = useState<ParsedExcelWorkbook | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [restoreMismatchedDates, setRestoreMismatchedDates] = useState(true);
  const [remapToSelectedMonth, setRemapToSelectedMonth] = useState(false);
  const [applyOpeningBalance, setApplyOpeningBalance] = useState(true);
  const [applyBudgets, setApplyBudgets] = useState(true);

  const handleExport = async () => {
    setErrorMsg(null);
    setExporting(true);
    try {
      await onExportExcel();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to export Excel workbook.');
    } finally {
      setExporting(false);
    }
  };

  const handleTemplate = async () => {
    setErrorMsg(null);
    setDownloadingTpl(true);
    try {
      await onDownloadTemplate();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to download import template.');
    } finally {
      setDownloadingTpl(false);
    }
  };

  const processFile = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setErrorMsg('Please select a valid Excel file (.xlsx or .xls).');
      return;
    }
    setParsing(true);
    try {
      const result = await parseExcelWorkbook(
        file,
        existingEntries,
        existingLoans,
        existingAccounts,
        selectedMonth
      );
      setParsed(result);
      // Always preserve the workbook's exact original YYYY-MM-DD dates by default.
      setRemapToSelectedMonth(false);
      setRestoreMismatchedDates(true);
      setApplyOpeningBalance(result.detectedOpeningBalance !== null || result.accounts.length > 0);
      setApplyBudgets(Object.keys(result.detectedBudgets).length > 0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not parse the selected Excel file.');
      setParsed(null);
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const effectiveBudgetMonthKey = useMemo(() => {
    if (!parsed) return selectedMonth;
    if (remapToSelectedMonth) return selectedMonth;
    if (parsed.dashboardMonthKey) return parsed.dashboardMonthKey;
    if (parsed.detectedMonthKeys.includes(selectedMonth)) return selectedMonth;
    return parsed.detectedMonthKeys[parsed.detectedMonthKeys.length - 1] || selectedMonth;
  }, [parsed, remapToSelectedMonth, selectedMonth]);

  const stats = useMemo(() => {
    if (!parsed) return null;
    const totalTx = parsed.entries.length;
    const newTx = parsed.entries.filter((e) => e.matchStatus === 'new').length;
    const exactDupTx = parsed.entries.filter((e) => e.matchStatus === 'exact_duplicate').length;
    const dateMismatchTx = parsed.entries.filter((e) => e.matchStatus === 'date_mismatch').length;
    const dupTx = exactDupTx + dateMismatchTx;

    const totalLoan = parsed.loans.length;
    const newLoan = parsed.loans.filter((l) => l.matchStatus === 'new').length;
    const exactDupLoan = parsed.loans.filter((l) => l.matchStatus === 'exact_duplicate').length;
    const dateMismatchLoan = parsed.loans.filter((l) => l.matchStatus === 'date_mismatch').length;
    const dupLoan = exactDupLoan + dateMismatchLoan;

    const restoringActive = restoreMismatchedDates && !remapToSelectedMonth;
    const txToRestore = restoringActive ? dateMismatchTx : 0;
    const loanToRestore = restoringActive ? dateMismatchLoan : 0;

    const newAccounts = parsed.accounts.filter((a) => !a.isExisting).length;
    const existingAccs = parsed.accounts.length - newAccounts;
    const budgetEntries = Object.entries(parsed.detectedBudgets);
    const totalBudgetSum = budgetEntries.reduce((s, [, v]) => s + v, 0);

    return {
      totalTx,
      dupTx,
      exactDupTx,
      dateMismatchTx,
      newTx,
      totalLoan,
      dupLoan,
      exactDupLoan,
      dateMismatchLoan,
      newLoan,
      txToRestore,
      loanToRestore,
      totalToRestore: txToRestore + loanToRestore,
      totalMismatches: dateMismatchTx + dateMismatchLoan,
      newAccounts,
      existingAccs,
      budgetCount: budgetEntries.length,
      totalBudgetSum,
      txToSave: skipDuplicates ? newTx : totalTx - txToRestore,
      loanToSave: skipDuplicates ? newLoan : totalLoan - loanToRestore,
    };
  }, [parsed, skipDuplicates, restoreMismatchedDates, remapToSelectedMonth]);

  const handleConfirm = async () => {
    if (!parsed) return;
    setErrorMsg(null);
    setImporting(true);
    try {
      const targetMonths = remapToSelectedMonth
        ? [selectedMonth]
        : parsed.detectedMonthKeys;
      const res = await onConfirmImport({
        parsed,
        skipDuplicates,
        restoreMismatchedDates: restoreMismatchedDates && !remapToSelectedMonth,
        remapToSelectedMonth,
        applyOpeningBalance,
        applyBudgets,
      });
      setParsed(null);

      const parts: string[] = [];
      if (res.importedEntries > 0) parts.push(`${res.importedEntries} new transactions`);
      if (res.importedLoans > 0) parts.push(`${res.importedLoans} new Waqas Loan entries`);
      if (res.restoredEntryDates > 0) {
        parts.push(`restored original dates on ${res.restoredEntryDates} transactions`);
      }
      if (res.restoredLoanDates > 0) {
        parts.push(`restored original dates on ${res.restoredLoanDates} Waqas Loan entries`);
      }
      if (res.upsertedAccounts > 0) parts.push(`${res.upsertedAccounts} account updates`);
      if (res.updatedCategories > 0) parts.push(`${res.updatedCategories} categories synced`);

      const summaryText =
        parts.length > 0 ? parts.join(', ') : 'Workbook processed with no pending changes';
      const monthDesc = targetMonths.map(formatMonthLabel).join(', ');
      setSuccessMsg(`${summaryText} (${monthDesc}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import Excel data to Firestore.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm space-y-5 min-w-0 overflow-hidden">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <FileSpreadsheet className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Excel Backup &amp; Import
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed break-words">
            Export <strong className="text-slate-900 dark:text-white">{formatMonthLabel(selectedMonth)}</strong> (
            <span className="font-mono tabular-nums">{monthEntriesCount}</span> transactions &amp;{' '}
            <span className="font-mono tabular-nums">{loansCount}</span> loan entries), download the
            formatted <code className="font-mono">excel_import_format.xlsx</code> template, or
            import an <code className="font-mono">.xlsx</code> workbook preserving exact dates.
          </p>
        </div>
      </div>

      {/* Primary Action Buttons Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          disabled={exporting}
          onClick={handleExport}
          className="min-h-[46px] w-full min-w-0 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer text-center leading-snug"
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span className="break-words">
            {exporting
              ? 'Generating Workbook...'
              : `Export ${formatMonthLabel(selectedMonth)} (.xlsx)`}
          </span>
        </button>

        <button
          type="button"
          disabled={downloadingTpl}
          onClick={handleTemplate}
          className="min-h-[46px] w-full min-w-0 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer text-center leading-snug"
        >
          <Download className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <span className="break-words">
            {downloadingTpl
              ? 'Preparing Template...'
              : 'Download Import Template (excel_import_format.xlsx)'}
          </span>
        </button>
      </div>

      {/* Import Dropzone */}
      <div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          aria-label="Import Excel workbook file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) processFile(f);
          }}
          className="hidden"
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) processFile(f);
          }}
          className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
            dragOver
              ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/30'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-600'
          }`}
        >
          <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400 flex items-center justify-center mx-auto mb-2.5">
            <FileUp className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            {parsing ? 'Reading workbook...' : 'Import Excel (.xlsx) Workbook'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
            Supports <code className="font-mono">ExpTracker_Import_Ready.xlsx</code>,{' '}
            <code className="font-mono">Student Expense &amp; Loan Tracker</code>, and{' '}
            <code className="font-mono">excel_import_format.xlsx</code>. Keeps exact{' '}
            <code className="font-mono">YYYY-MM-DD</code> dates and supports duplicate-free date
            restoration.
          </p>
          <button
            type="button"
            disabled={parsing || importing}
            onClick={() => fileInputRef.current?.click()}
            className="mt-3.5 min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Choose .xlsx File or Drop Here</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
          {onJumpToTransactions && (
            <button
              type="button"
              onClick={onJumpToTransactions}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
            >
              View Transactions →
            </button>
          )}
        </div>
      )}

      {/* Preview & Confirm Step */}
      {parsed && stats && (
        <div className="rounded-2xl border border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/20 p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white break-words">
                Preview &amp; Confirm Import: {parsed.fileName}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Original workbook months:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {parsed.detectedMonthKeys.map(formatMonthLabel).join(', ')}
                </strong>
                . Review parsed dates &amp; reconciliation before saving.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setParsed(null)}
              aria-label="Cancel Excel import preview"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {parsed.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              {parsed.warnings.slice(0, 5).map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          )}

          {stats.totalMismatches > 0 && !remapToSelectedMonth && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 text-xs text-amber-950 dark:text-amber-100 space-y-2">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div className="space-y-1 min-w-0">
                  <span className="font-bold text-amber-950 dark:text-amber-100 block">
                    Restore exact Excel dates on {stats.totalMismatches} existing record
                    {stats.totalMismatches === 1 ? '' : 's'} (no duplicates)
                  </span>
                  <span className="text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed block">
                    Matched{' '}
                    <strong className="font-mono">{stats.dateMismatchTx}</strong> transaction
                    {stats.dateMismatchTx === 1 ? '' : 's'} and{' '}
                    <strong className="font-mono">{stats.dateMismatchLoan}</strong> Waqas Loan
                    {stats.dateMismatchLoan === 1 ? ' entry' : ' entries'} already in your ledger
                    whose stored dates differ from this file. Updating them in-place restores
                    their true dates and recalculates Waqas Loan Running Balance chronologically.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={restoreMismatchedDates}
                  onChange={(e) => setRestoreMismatchedDates(e.target.checked)}
                  className="w-4 h-4 accent-teal-700 rounded cursor-pointer shrink-0 mt-0.5"
                />
              </label>
            </div>
          )}

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Transactions</p>
              <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                {stats.totalTx} found
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {stats.newTx} new
                {stats.dateMismatchTx > 0 ? ` · ${stats.dateMismatchTx} date fix` : ''}
                {stats.exactDupTx > 0 ? ` · ${stats.exactDupTx} exact match` : ''}
              </p>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Waqas Loan</p>
              <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                {stats.totalLoan} found
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {stats.newLoan} new
                {stats.dateMismatchLoan > 0 ? ` · ${stats.dateMismatchLoan} date fix` : ''}
                {stats.exactDupLoan > 0 ? ` · ${stats.exactDupLoan} exact match` : ''}
              </p>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Accounts</p>
              <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                {parsed.accounts.length} detected
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {stats.newAccounts} new · {stats.existingAccs} existing
              </p>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Categories &amp; Budgets</p>
              <p className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                {parsed.discoveredCategories.length} cats · {stats.budgetCount} budgets
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {stats.budgetCount > 0
                  ? `Total budget: ${formatCurrency(stats.totalBudgetSum, currency)}`
                  : 'Auto-merged if new'}
              </p>
            </div>
          </div>

          {/* Import Options */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">Duplicate Handling:</span>
              <div className="w-full sm:w-auto grid grid-cols-1 min-[360px]:grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setSkipDuplicates(true)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    skipDuplicates ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Skip Exact Matches ({stats.exactDupTx + stats.exactDupLoan})
                </button>
                <button
                  type="button"
                  onClick={() => setSkipDuplicates(false)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    !skipDuplicates ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Import All (Merge)
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
              <div className="min-w-0">
                <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                  Override original dates &amp; remap into {formatMonthLabel(selectedMonth)}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Leave unchecked to preserve exact workbook dates (
                  {parsed.detectedMonthKeys.map(formatMonthLabel).join(', ')}). Only check if you
                  want all entries moved into {selectedMonth}.
                </span>
              </div>
              <input
                type="checkbox"
                checked={remapToSelectedMonth}
                onChange={(e) => setRemapToSelectedMonth(e.target.checked)}
                className="w-4 h-4 accent-teal-700 rounded cursor-pointer shrink-0"
              />
            </label>

            {(parsed.detectedOpeningBalance !== null || parsed.accounts.length > 0) && (
              <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                    Apply Account &amp; Monthly Opening Balances
                    {parsed.detectedOpeningBalance !== null
                      ? ` (${formatCurrency(parsed.detectedOpeningBalance, currency)})`
                      : ''}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Sets {formatMonthLabel(effectiveBudgetMonthKey)} opening balance &amp; updates
                    account opening balances
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={applyOpeningBalance}
                  onChange={(e) => setApplyOpeningBalance(e.target.checked)}
                  className="w-4 h-4 accent-teal-700 rounded cursor-pointer shrink-0"
                />
              </label>
            )}

            {stats.budgetCount > 0 && (
              <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                    Apply Category Monthly Budgets ({stats.budgetCount} categories ·{' '}
                    {formatCurrency(stats.totalBudgetSum, currency)})
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Imports monthly budget limits from Budget sheet into{' '}
                    {formatMonthLabel(effectiveBudgetMonthKey)}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={applyBudgets}
                  onChange={(e) => setApplyBudgets(e.target.checked)}
                  className="w-4 h-4 accent-teal-700 rounded cursor-pointer shrink-0"
                />
              </label>
            )}
          </div>

          {/* Scrollable Preview List */}
          {parsed.entries.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200">
                Transactions Preview (showing up to 25 of {parsed.entries.length})
              </div>
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {parsed.entries.slice(0, 25).map((item) => {
                  const previewDate = remapToSelectedMonth
                    ? remapDateToMonth(item.input.date, selectedMonth)
                    : item.input.date;
                  const isRestoringThisRow =
                    item.matchStatus === 'date_mismatch' &&
                    restoreMismatchedDates &&
                    !remapToSelectedMonth;
                  const isSkippedRow =
                    !isRestoringThisRow && item.isDuplicate && skipDuplicates;
                  const isTransfer = item.input.type === 'transfer';

                  return (
                    <div
                      key={`${item.rowNumber}-${item.input.date}-${item.input.amount}`}
                      className={`px-3.5 py-2 flex items-center justify-between gap-3 ${
                        isRestoringThisRow
                          ? 'bg-amber-50/70 dark:bg-amber-950/30'
                          : isSkippedRow
                            ? 'opacity-50 bg-slate-50 dark:bg-slate-800/40'
                            : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {item.input.category}
                          {item.input.subcategory ? ` · ${item.input.subcategory}` : ''} —{' '}
                          {item.input.description ||
                            (isTransfer && item.input.transferToAccount
                              ? `${item.input.paymentMethod} → ${item.input.transferToAccount}`
                              : item.input.paymentMethod)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {isRestoringThisRow ? (
                            <span className="font-semibold text-amber-800 dark:text-amber-300">
                              Restore date: {item.matchedExistingDate} → {previewDate}
                            </span>
                          ) : (
                            <>
                              {previewDate} ·{' '}
                              {isTransfer && item.input.transferToAccount
                                ? `${item.input.paymentMethod} → ${item.input.transferToAccount}`
                                : item.input.paymentMethod}{' '}
                              ·{' '}
                              {item.isDuplicate
                                ? skipDuplicates
                                  ? `Duplicate (${item.duplicateReason}) — skipped`
                                  : `Duplicate (${item.duplicateReason}) — will merge`
                                : 'New'}
                            </>
                          )}
                        </p>
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums shrink-0 ${
                          item.input.type === 'income'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isTransfer
                              ? 'text-sky-700 dark:text-sky-400'
                              : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {item.input.type === 'income' ? '+' : isTransfer ? '' : '-'}
                        {formatCurrency(item.input.amount, currency)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {parsed.loans.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200">
                Waqas Loan Preview ({parsed.loans.length})
              </div>
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {parsed.loans.slice(0, 20).map((item) => {
                  const previewDate = remapToSelectedMonth
                    ? remapDateToMonth(item.input.date, selectedMonth)
                    : item.input.date;
                  const isRestoringThisRow =
                    item.matchStatus === 'date_mismatch' &&
                    restoreMismatchedDates &&
                    !remapToSelectedMonth;
                  const isSkippedRow =
                    !isRestoringThisRow && item.isDuplicate && skipDuplicates;

                  return (
                    <div
                      key={`loan-${item.rowNumber}-${item.input.date}-${item.input.amount}`}
                      className={`px-3.5 py-2 flex items-center justify-between gap-3 ${
                        isRestoringThisRow
                          ? 'bg-amber-50/70 dark:bg-amber-950/30'
                          : isSkippedRow
                            ? 'opacity-50 bg-slate-50 dark:bg-slate-800/40'
                            : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {item.input.entryType === 'lent' ? 'Repaid (Outflow)' : 'Received (Income)'} ·{' '}
                          {item.input.purpose}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {isRestoringThisRow ? (
                            <span className="font-semibold text-amber-800 dark:text-amber-300">
                              Restore date: {item.matchedExistingDate} → {previewDate}
                            </span>
                          ) : (
                            <>
                              {previewDate} · {item.input.paymentMethod} ·{' '}
                              {item.isDuplicate
                                ? skipDuplicates
                                  ? 'Duplicate — skipped'
                                  : 'Duplicate — will merge'
                                : 'New'}
                            </>
                          )}
                        </p>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                        {formatCurrency(item.input.amount, currency)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={importing}
              onClick={() => setParsed(null)}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                importing ||
                (stats.txToSave === 0 &&
                  stats.loanToSave === 0 &&
                  stats.totalToRestore === 0 &&
                  parsed.accounts.length === 0 &&
                  stats.budgetCount === 0 &&
                  parsed.discoveredCategories.length === 0)
              }
              onClick={handleConfirm}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {importing
                  ? 'Saving to Firestore...'
                  : stats.txToSave === 0 && stats.loanToSave === 0 && stats.totalToRestore > 0
                    ? `Restore ${stats.totalToRestore} Original Date${stats.totalToRestore === 1 ? '' : 's'}`
                    : stats.totalToRestore > 0
                      ? `Confirm Import (${stats.txToSave} tx, ${stats.loanToSave} loan, ${stats.totalToRestore} date fix)`
                      : `Confirm Import (${stats.txToSave} tx, ${stats.loanToSave} loan)`}
              </span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
