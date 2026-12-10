import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Download,
  Edit3,
  FileImage,
  GraduationCap,
  Plus,
  Search,
  Settings2,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import {
  computeUniversityFeeStats,
  normalizeUniversityFeeRecord,
} from '../services/ledgerService';
import {
  DEFAULT_UNIVERSITY_FEE_HEADS,
  DEFAULT_UNIVERSITY_FEE_SETTINGS,
  isNonAccountPaymentMethod,
  type AttachmentRecord,
  type UniversityFeeEntry,
  type UniversityFeeInstallment,
  type UniversityFeeSettings,
  type UniversityFeeStatus,
} from '../types';
import { exportUniversityFeesExcel } from '../utils/exportExcel';

interface UniversityFeeViewProps {
  fees: UniversityFeeEntry[];
  settings: UniversityFeeSettings | null;
  attachments: Record<string, AttachmentRecord>;
  ledgerTitle: string;
  readOnly?: boolean;
  onAddFee: () => void;
  onEditFee: (fee: UniversityFeeEntry) => void;
  onAddInstallment: (fee: UniversityFeeEntry) => void;
  onEditInstallment: (fee: UniversityFeeEntry, installment: UniversityFeeInstallment) => void;
  onSaveSettings: (
    next: Omit<UniversityFeeSettings, 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onPreviewAttachment: (attachment: AttachmentRecord, title: string) => void;
}

export const UniversityFeeView: React.FC<UniversityFeeViewProps> = ({
  fees,
  settings,
  attachments,
  ledgerTitle,
  readOnly = false,
  onAddFee,
  onEditFee,
  onAddInstallment,
  onEditInstallment,
  onSaveSettings,
  onPreviewAttachment,
}) => {
  const { formatMoney } = useAppPreferences();
  const [filterStatus, setFilterStatus] = useState<'all' | UniversityFeeStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});

  const normalizedFees = useMemo(
    () => fees.map((f) => normalizeUniversityFeeRecord(f)),
    [fees]
  );

  const effectiveSettings = useMemo(
    () => ({
      institutionName: settings?.institutionName || DEFAULT_UNIVERSITY_FEE_SETTINGS.institutionName,
      programName: settings?.programName || DEFAULT_UNIVERSITY_FEE_SETTINGS.programName,
      totalFeeTarget: Number(settings?.totalFeeTarget) || 0,
      customFeeHeads:
        settings?.customFeeHeads && settings.customFeeHeads.length > 0
          ? settings.customFeeHeads
          : DEFAULT_UNIVERSITY_FEE_HEADS,
      defaultLogAsExpense: settings?.defaultLogAsExpense !== false,
    }),
    [settings]
  );

  const [instDraft, setInstDraft] = useState(effectiveSettings.institutionName);
  const [progDraft, setProgDraft] = useState(effectiveSettings.programName);
  const [targetDraft, setTargetDraft] = useState(String(effectiveSettings.totalFeeTarget || ''));
  const [headsDraft, setHeadsDraft] = useState(effectiveSettings.customFeeHeads.join(', '));
  const [savingSettings, setSavingSettings] = useState(false);

  const stats = useMemo(
    () => computeUniversityFeeStats(normalizedFees, settings),
    [normalizedFees, settings]
  );

  const filteredFees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedFees.filter((f) => {
      if (filterStatus !== 'all' && f.status !== filterStatus) return false;
      if (!q) return true;
      const instMatch = (f.installments || []).some(
        (inst) =>
          inst.installmentLabel.toLowerCase().includes(q) ||
          inst.paymentMethod.toLowerCase().includes(q) ||
          (inst.notes || '').toLowerCase().includes(q) ||
          inst.date.includes(q)
      );
      return (
        instMatch ||
        f.challanCode.toLowerCase().includes(q) ||
        f.semester.toLowerCase().includes(q) ||
        f.feeHead.toLowerCase().includes(q) ||
        (f.notes || '').toLowerCase().includes(q) ||
        f.date.includes(q)
      );
    });
  }, [normalizedFees, filterStatus, searchQuery]);

  const openProfileEditor = () => {
    if (readOnly) return;
    setInstDraft(effectiveSettings.institutionName);
    setProgDraft(effectiveSettings.programName);
    setTargetDraft(
      effectiveSettings.totalFeeTarget > 0 ? String(effectiveSettings.totalFeeTarget) : ''
    );
    setHeadsDraft(effectiveSettings.customFeeHeads.join(', '));
    setEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setSavingSettings(true);
    try {
      const parsedHeads = headsDraft
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
      await onSaveSettings({
        institutionName: instDraft.trim() || DEFAULT_UNIVERSITY_FEE_SETTINGS.institutionName,
        programName: progDraft.trim() || DEFAULT_UNIVERSITY_FEE_SETTINGS.programName,
        totalFeeTarget: Math.max(0, Number(targetDraft) || 0),
        customFeeHeads: parsedHeads.length > 0 ? parsedHeads : DEFAULT_UNIVERSITY_FEE_HEADS,
        defaultLogAsExpense: effectiveSettings.defaultLogAsExpense,
      });
      setEditingProfile(false);
    } finally {
      setSavingSettings(false);
    }
  };

  const progressPct =
    stats.totalFeeTarget > 0
      ? Math.min(100, Math.round((stats.totalPaid / stats.totalFeeTarget) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Editable Institution / Program Hero Banner */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                  {effectiveSettings.institutionName}
                </h2>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={openProfileEditor}
                    className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Customize</span>
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {effectiveSettings.programName} · Fee &amp; Challan Ledger
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                void exportUniversityFeesExcel({
                  fees: normalizedFees,
                  settings,
                  ledgerTitle,
                })
              }
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export .xlsx</span>
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={onAddFee}
                className="min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-xs font-bold text-white inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Fee</span>
              </button>
            )}
          </div>
        </div>

        {!readOnly && editingProfile && (
          <form
            onSubmit={handleSaveProfile}
            className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                University / Institution Name
              </label>
              <input
                type="text"
                required
                value={instDraft}
                onChange={(e) => setInstDraft(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm font-medium text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Degree / Program
              </label>
              <input
                type="text"
                required
                value={progDraft}
                onChange={(e) => setProgDraft(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm font-medium text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Total Program / Semester Fee Target (PKR)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={targetDraft}
                onChange={(e) => setTargetDraft(e.target.value)}
                placeholder="0 (uses sum of challans if 0)"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 font-mono text-sm font-bold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Custom Fee Heads (comma-separated)
              </label>
              <input
                type="text"
                value={headsDraft}
                onChange={(e) => setHeadsDraft(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-xs font-bold text-white cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save Fee Profile'}
              </button>
            </div>
          </form>
        )}

        {/* Progress Bar */}
        {stats.totalFeeTarget > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
              <span>Fee Clearance Progress</span>
              <span className="font-mono tabular-nums">{progressPct}% paid</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Fee Target</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatMoney(stats.totalFeeTarget)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {settings?.totalFeeTarget ? 'Custom target' : 'Sum of challans'}
          </p>
        </div>

        <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/70 p-4">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Total Paid</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
            {formatMoney(stats.totalPaid)}
          </p>
          <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
            {stats.paidCount} paid · {stats.partialCount} partial
          </p>
        </div>

        <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/70 p-4">
          <p className="text-xs font-semibold text-amber-800 dark:text-amber-400">Remaining Balance</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold tabular-nums text-amber-900 dark:text-amber-300">
            {formatMoney(stats.remainingBalance)}
          </p>
          <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-0.5">
            {stats.pendingCount} pending · {stats.partialCount} partial
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Challans / Payments</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.count} · {stats.installmentCount}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {stats.installmentCount} installment receipts
          </p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {(
              [
                { id: 'all', label: `All (${normalizedFees.length})` },
                { id: 'paid', label: `Paid (${stats.paidCount})` },
                { id: 'partial', label: `Partial (${stats.partialCount})` },
                { id: 'pending', label: `Pending (${stats.pendingCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  filterStatus === tab.id
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search semester, wallet, UF-001..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 text-xs font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Entries List */}
        {filteredFees.length === 0 ? (
          <div className="py-12 text-center">
            <GraduationCap className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-2.5" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {normalizedFees.length === 0 ? 'No university challans logged yet' : 'No matching challans'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Add semester tuition or challan entries, then record 1 or more installment payments inside each fee.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredFees.map((fee) => {
              const installments = fee.installments || [];
              const paid = fee.paidAmount;
              const remaining = Math.max(0, Math.round((fee.amount - paid) * 100) / 100);
              const parentAtt = fee.attachmentId ? attachments[fee.attachmentId] : undefined;
              const defaultExpanded = installments.length > 0 && (fee.status === 'partial' || installments.length >= 2);
              const isExpanded =
                expandedOverrides[fee.id] !== undefined
                  ? expandedOverrides[fee.id]
                  : defaultExpanded;
              const feePct =
                fee.amount > 0 ? Math.min(100, Math.round((paid / fee.amount) * 100)) : 0;

              return (
                <div key={fee.id} className="py-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`mt-0.5 w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          fee.status === 'paid'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                            : fee.status === 'partial'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {fee.status === 'paid' ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <Clock3 className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {fee.challanCode}
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {fee.semester} · {fee.feeHead}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                              fee.status === 'paid'
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                : fee.status === 'partial'
                                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                  : 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300'
                            }`}
                          >
                            {fee.status === 'paid'
                              ? 'Paid'
                              : fee.status === 'partial'
                                ? 'Partial'
                                : 'Pending'}
                          </span>

                          {installments.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedOverrides((prev) => ({
                                  ...prev,
                                  [fee.id]: !isExpanded,
                                }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/50 cursor-pointer"
                            >
                              <span>Installments ({installments.length})</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                          <span>{fee.date}</span>
                          {fee.dueDate && <span>· Due: {fee.dueDate}</span>}
                          <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                            · Paid: {formatMoney(paid)}
                          </span>
                          {remaining > 0 && (
                            <span className="font-mono text-amber-700 dark:text-amber-400 font-semibold">
                              · Remaining: {formatMoney(remaining)}
                            </span>
                          )}
                        </p>

                        {fee.notes && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-1">
                            {fee.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 flex-wrap">
                      <div className="text-left sm:text-right mr-1">
                        <p className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatMoney(fee.amount)}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {feePct}% paid
                        </p>
                      </div>

                      {parentAtt && installments.length === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreviewAttachment(
                              parentAtt,
                              `${fee.challanCode} · ${fee.semester} (${fee.feeHead})`
                            )
                          }
                          aria-label="View challan photo"
                          className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-teal-700 dark:text-teal-400 flex items-center justify-center hover:border-teal-600 cursor-pointer"
                        >
                          <FileImage className="w-4 h-4" />
                        </button>
                      )}

                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => onAddInstallment(fee)}
                            className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                              remaining > 0
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                                : 'border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Installment</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onEditFee(fee)}
                            aria-label={`Edit ${fee.challanCode}`}
                            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Per-Card Clearance Strip when partial or has installments */}
                  {(installments.length > 0 || fee.status === 'partial') && (
                    <div className="sm:pl-12">
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            fee.status === 'paid' ? 'bg-emerald-600' : 'bg-amber-500'
                          }`}
                          style={{ width: `${feePct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Expandable Installments Breakdown */}
                  {installments.length > 0 && isExpanded && (
                    <div className="sm:pl-12">
                      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 divide-y divide-slate-200/60 dark:divide-slate-800">
                        {installments.map((inst) => {
                          const instAttId =
                            inst.attachmentId ||
                            (installments.length === 1 ? fee.attachmentId : undefined);
                          const instAtt = instAttId ? attachments[instAttId] : undefined;

                          return (
                            <div
                              key={inst.id}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {inst.installmentLabel}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  {isNonAccountPaymentMethod(inst.paymentMethod) ? (
                                    <span
                                      title="Paid directly — does not affect Cash or Bank balances"
                                      className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                                    >
                                      {inst.paymentMethod}
                                    </span>
                                  ) : (
                                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                                      {inst.paymentMethod}
                                    </span>
                                  )}
                                  <span className="text-slate-400">·</span>
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {inst.date}
                                  </span>
                                  {inst.logAsExpense !== false && inst.linkedEntryId && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300">
                                      Education Expense
                                    </span>
                                  )}
                                </div>
                                {inst.notes && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    {inst.notes}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mr-1">
                                  {formatMoney(inst.amount)}
                                </span>

                                {instAtt && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPreviewAttachment(
                                        instAtt,
                                        `${fee.challanCode} · ${inst.installmentLabel} (${inst.paymentMethod})`
                                      )
                                    }
                                    aria-label={`Preview receipt for ${inst.installmentLabel}`}
                                    className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 flex items-center justify-center hover:border-teal-600 cursor-pointer"
                                  >
                                    <FileImage className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={() => onEditInstallment(fee, inst)}
                                    aria-label={`Edit ${inst.installmentLabel}`}
                                    className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
