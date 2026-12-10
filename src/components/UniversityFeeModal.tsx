import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileImage,
  GraduationCap,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import {
  deriveUniversityFeeStatus,
  resolveUniversityFeeInstallments,
} from '../services/ledgerService';
import {
  DEFAULT_UNIVERSITY_FEE_HEADS,
  DEFAULT_UNIVERSITY_SEMESTERS,
  DIRECT_THIRD_PARTY_METHOD,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  type AttachmentRecord,
  type UniversityFeeEntry,
  type UniversityFeeInput,
  type UniversityFeeInstallment,
  type UniversityFeeSettings,
} from '../types';
import { getTodayISO } from '../utils/formatters';
import { compressImageToJpeg, type CompressedImageResult } from '../utils/imageCompression';

interface UniversityFeeModalProps {
  isOpen: boolean;
  editingFee: UniversityFeeEntry | null;
  suggestedCode?: string;
  feeSettings: UniversityFeeSettings | null;
  accountNames: string[];
  attachments: Record<string, AttachmentRecord>;
  onClose: () => void;
  onSave: (
    input: UniversityFeeInput,
    existingId?: string,
    newPhoto?: CompressedImageResult | null,
    removeAttachmentId?: string
  ) => Promise<void>;
  onDelete?: (fee: UniversityFeeEntry) => Promise<void>;
  onOpenInstallmentModal?: (fee: UniversityFeeEntry, inst: UniversityFeeInstallment | null) => void;
}

type InitialPaymentMode = 'pending' | 'partial' | 'paid';

export const UniversityFeeModal: React.FC<UniversityFeeModalProps> = ({
  isOpen,
  editingFee,
  suggestedCode = 'UF-001',
  feeSettings,
  accountNames,
  attachments,
  onClose,
  onSave,
  onDelete,
  onOpenInstallmentModal,
}) => {
  const { formatMoney } = useAppPreferences();
  const [challanCode, setChallanCode] = useState(suggestedCode);
  const [semester, setSemester] = useState(DEFAULT_UNIVERSITY_SEMESTERS[0]);
  const [customSemester, setCustomSemester] = useState('');
  const [feeHead, setFeeHead] = useState(DEFAULT_UNIVERSITY_FEE_HEADS[0]);
  const [customFeeHead, setCustomFeeHead] = useState('');
  const [initialMode, setInitialMode] = useState<InitialPaymentMode>('pending');
  const [amountStr, setAmountStr] = useState('');
  const [initialPaidStr, setInitialPaidStr] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [dueDate, setDueDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[3] || 'Bank Account');
  const [notes, setNotes] = useState('');
  const [logAsExpense, setLogAsExpense] = useState(true);
  const [pendingPhoto, setPendingPhoto] = useState<CompressedImageResult | null>(null);
  const [existingAttachmentId, setExistingAttachmentId] = useState('');
  const [removedAttachmentId, setRemovedAttachmentId] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  const feeHeadOptions = useMemo(() => {
    const base =
      feeSettings?.customFeeHeads && feeSettings.customFeeHeads.length > 0
        ? feeSettings.customFeeHeads
        : DEFAULT_UNIVERSITY_FEE_HEADS;
    return Array.from(new Set(base));
  }, [feeSettings]);

  const methodOptions = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const pushAccount = (val?: string) => {
      const clean = (val || '').trim();
      if (!clean || isNonAccountPaymentMethod(clean)) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const a of accountNames) pushAccount(a);
    for (const m of PAYMENT_METHODS) pushAccount(m);
    if (editingFee?.paymentMethod) pushAccount(editingFee.paymentMethod);
    if (
      editingFee?.paymentMethod &&
      isNonAccountPaymentMethod(editingFee.paymentMethod) &&
      editingFee.paymentMethod.trim().toLowerCase() !== DIRECT_THIRD_PARTY_METHOD.toLowerCase()
    ) {
      list.push(editingFee.paymentMethod.trim());
    }
    list.push(DIRECT_THIRD_PARTY_METHOD);
    return list;
  }, [accountNames, editingFee]);

  const existingInstallments = useMemo(
    () => (editingFee ? resolveUniversityFeeInstallments(editingFee) : []),
    [editingFee]
  );

  const existingPaidSum = useMemo(
    () =>
      Math.round(
        existingInstallments.reduce((sum, i) => sum + (Number(i.amount) || 0), 0) * 100
      ) / 100,
    [existingInstallments]
  );

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }
    const key = editingFee ? `edit:${editingFee.id}` : `new:${suggestedCode}`;
    if (initializedKeyRef.current === key) return;
    initializedKeyRef.current = key;

    setErrorMsg(null);
    setConfirmingDelete(false);
    setSubmitting(false);
    setPendingPhoto(null);
    setRemovedAttachmentId('');

    if (editingFee) {
      setChallanCode(editingFee.challanCode || suggestedCode);
      if (DEFAULT_UNIVERSITY_SEMESTERS.includes(editingFee.semester)) {
        setSemester(editingFee.semester);
        setCustomSemester('');
      } else {
        setSemester('__custom__');
        setCustomSemester(editingFee.semester);
      }

      if (feeHeadOptions.includes(editingFee.feeHead)) {
        setFeeHead(editingFee.feeHead);
        setCustomFeeHead('');
      } else {
        setFeeHead('__custom__');
        setCustomFeeHead(editingFee.feeHead);
      }

      setAmountStr(String(editingFee.amount));
      setInitialPaidStr(String(editingFee.paidAmount || 0));
      setDate(editingFee.date || getTodayISO());
      setDueDate(editingFee.dueDate || '');
      setPaymentMethod(editingFee.paymentMethod || methodOptions[0] || 'Bank Account');
      setNotes(editingFee.notes || '');
      setLogAsExpense(editingFee.logAsExpense !== false);
      setExistingAttachmentId(editingFee.attachmentId || '');
    } else {
      setChallanCode(suggestedCode);
      setSemester(DEFAULT_UNIVERSITY_SEMESTERS[0]);
      setCustomSemester('');
      setFeeHead(feeHeadOptions[0] || 'Tuition Fee');
      setCustomFeeHead('');
      setInitialMode('pending');
      setAmountStr('');
      setInitialPaidStr('');
      setDate(getTodayISO());
      setDueDate('');
      setPaymentMethod(methodOptions[0] || 'Bank Account');
      setNotes('');
      setLogAsExpense(feeSettings?.defaultLogAsExpense !== false);
      setExistingAttachmentId('');
    }
  }, [isOpen, editingFee, suggestedCode, feeHeadOptions, feeSettings, methodOptions]);

  if (!isOpen) return null;

  const existingAttachment =
    existingAttachmentId && attachments[existingAttachmentId]
      ? attachments[existingAttachmentId]
      : null;

  const numericTotal = Math.max(0, Number(amountStr) || 0);
  const derivedEditStatus = deriveUniversityFeeStatus(numericTotal, existingPaidSum);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setCompressing(true);
    try {
      const compressed = await compressImageToJpeg(file);
      setPendingPhoto(compressed);
      if (existingAttachmentId) {
        setRemovedAttachmentId(existingAttachmentId);
        setExistingAttachmentId('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const resolvedSemester = (semester === '__custom__' ? customSemester : semester)
      .trim()
      .slice(0, VALIDATION_LIMITS.UNI_SEMESTER_MAX);
    if (!resolvedSemester) {
      setErrorMsg('Please select or enter a semester.');
      return;
    }

    const resolvedHead = (feeHead === '__custom__' ? customFeeHead : feeHead)
      .trim()
      .slice(0, VALIDATION_LIMITS.UNI_FEE_HEAD_MAX);
    if (!resolvedHead) {
      setErrorMsg('Please select or enter a fee head.');
      return;
    }

    const totalAmount = Number(amountStr);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      setErrorMsg('Please enter a valid challan amount greater than zero.');
      return;
    }

    if (!VALIDATION_LIMITS.DATE_PATTERN.test(date)) {
      setErrorMsg('Please select a valid date.');
      return;
    }

    let nextInstallments: UniversityFeeInstallment[];
    if (editingFee) {
      nextInstallments = existingInstallments;
    } else if (initialMode === 'paid') {
      nextInstallments = [
        {
          id: 'inst_1',
          installmentLabel: 'Installment 1',
          amount: Math.round(totalAmount * 100) / 100,
          date,
          paymentMethod,
          notes: notes.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          logAsExpense,
        },
      ];
    } else if (initialMode === 'partial') {
      const firstPaid = Number(initialPaidStr);
      if (!Number.isFinite(firstPaid) || firstPaid <= 0 || firstPaid > totalAmount) {
        setErrorMsg('First installment amount must be greater than 0 and up to the total fee.');
        return;
      }
      nextInstallments = [
        {
          id: 'inst_1',
          installmentLabel: 'Installment 1',
          amount: Math.round(firstPaid * 100) / 100,
          date,
          paymentMethod,
          notes: notes.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          logAsExpense,
        },
      ];
    } else {
      nextInstallments = [];
    }

    const nextPaidAmount =
      Math.round(nextInstallments.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
    const derivedStatus = deriveUniversityFeeStatus(totalAmount, nextPaidAmount);

    setSubmitting(true);
    try {
      await onSave(
        {
          challanCode: challanCode.trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || suggestedCode,
          semester: resolvedSemester,
          feeHead: resolvedHead,
          status: derivedStatus,
          amount: Math.round(totalAmount * 100) / 100,
          paidAmount: nextPaidAmount,
          date,
          dueDate: dueDate.trim(),
          paymentMethod,
          notes: notes.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
          attachmentId: existingAttachmentId || undefined,
          logAsExpense,
          linkedEntryId: editingFee?.linkedEntryId,
          installments: nextInstallments,
        },
        editingFee?.id,
        pendingPhoto,
        removedAttachmentId || undefined
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save fee entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingFee || !onDelete) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onDelete(editingFee);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete challan entry.');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="uni-fee-modal-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="md:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </div>
            <h2
              id="uni-fee-modal-title"
              className="font-display text-lg font-bold text-slate-900 dark:text-white"
            >
              {editingFee ? 'Edit Fee / Challan' : 'Add University Fee / Challan'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close fee form"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {!editingFee ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Initial Payment Option
              </p>
              <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    {
                      key: 'pending',
                      label: 'Pending (Later)',
                      activeClass:
                        'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 shadow-sm',
                    },
                    {
                      key: 'partial',
                      label: '1st Installment',
                      activeClass:
                        'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm',
                    },
                    {
                      key: 'paid',
                      label: 'Paid in Full',
                      activeClass:
                        'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setInitialMode(opt.key)}
                    className={`min-h-[42px] px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      initialMode === opt.key
                        ? opt.activeClass
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Auto-Derived Status &amp; Installments ({existingInstallments.length})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Paid {formatMoney(existingPaidSum)} of {formatMoney(numericTotal)} · Remaining{' '}
                    {formatMoney(Math.max(0, numericTotal - existingPaidSum))}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                    derivedEditStatus === 'paid'
                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                      : derivedEditStatus === 'partial'
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                        : 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  {derivedEditStatus === 'paid'
                    ? 'Paid'
                    : derivedEditStatus === 'partial'
                      ? 'Partial'
                      : 'Pending'}
                </span>
              </div>

              {onOpenInstallmentModal && (
                <div className="space-y-1.5 pt-1">
                  {existingInstallments.map((inst) => (
                    <div
                      key={inst.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {inst.installmentLabel}
                        </span>{' '}
                        <span className="text-slate-500 dark:text-slate-400">
                          · {inst.paymentMethod} · {inst.date}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(inst.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenInstallmentModal(editingFee, inst);
                          }}
                          className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenInstallmentModal(editingFee, null);
                    }}
                    className="w-full min-h-[38px] rounded-xl border border-dashed border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center gap-1.5 hover:bg-emerald-100/70 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Installment Payment</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="ufee-amount"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Total Challan Amount (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400">
                  Rs.
                </span>
                <input
                  id="ufee-amount"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  step="1"
                  required
                  autoFocus
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[48px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-11 pr-4 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-950 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="ufee-code"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Challan No.
              </label>
              <input
                id="ufee-code"
                type="text"
                maxLength={VALIDATION_LIMITS.CODE_MAX}
                value={challanCode}
                onChange={(e) => setChallanCode(e.target.value)}
                placeholder="UF-001"
                className="w-full min-h-[48px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 font-mono text-sm font-bold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {!editingFee && initialMode === 'partial' && (
            <div>
              <label
                htmlFor="ufee-paid-amount"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                First Installment Amount (PKR)
              </label>
              <input
                id="ufee-paid-amount"
                type="number"
                inputMode="decimal"
                min="1"
                step="1"
                required
                value={initialPaidStr}
                onChange={(e) => setInitialPaidStr(e.target.value)}
                placeholder="Enter first installment amount"
                className="w-full min-h-[44px] rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/30 px-3.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ufee-semester"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Semester / Term
              </label>
              <select
                id="ufee-semester"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              >
                {DEFAULT_UNIVERSITY_SEMESTERS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="__custom__">+ Custom Semester...</option>
              </select>
              {semester === '__custom__' && (
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.UNI_SEMESTER_MAX}
                  value={customSemester}
                  onChange={(e) => setCustomSemester(e.target.value)}
                  placeholder="e.g., Fall 2026"
                  className="mt-2 w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="ufee-head"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Fee Head
              </label>
              <select
                id="ufee-head"
                value={feeHead}
                onChange={(e) => setFeeHead(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              >
                {feeHeadOptions.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
                <option value="__custom__">+ Custom Fee Head...</option>
              </select>
              {feeHead === '__custom__' && (
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.UNI_FEE_HEAD_MAX}
                  value={customFeeHead}
                  onChange={(e) => setCustomFeeHead(e.target.value)}
                  placeholder="e.g., Convocation Fee"
                  className="mt-2 w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="ufee-date"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Challan Date
              </label>
              <input
                id="ufee-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="ufee-due"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Due Date <span className="font-normal text-slate-400">(opt.)</span>
              </label>
              <input
                id="ufee-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="ufee-method"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                {!editingFee && initialMode !== 'pending' ? 'Payment Wallet' : 'Default Wallet'}
              </label>
              <select
                id="ufee-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
              >
                {methodOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isNonAccountPaymentMethod(paymentMethod) && (
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-2">
              Paid directly — does not affect Cash or Bank balances
            </p>
          )}

          {/* Challan Photo Attachment */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileImage className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Challan / Fee Slip Photo
                </span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={compressing}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 flex items-center gap-1.5 cursor-pointer"
              >
                {compressing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-teal-600" />
                )}
                <span>{pendingPhoto || existingAttachment ? 'Replace Photo' : 'Attach Photo'}</span>
              </button>
            </div>

            {(pendingPhoto || existingAttachment) && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={pendingPhoto?.dataUrl || existingAttachment?.dataUrl}
                    alt="Challan preview"
                    className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      Compressed Challan Image
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      ~
                      {Math.max(
                        1,
                        Math.round(
                          (pendingPhoto?.sizeBytes || existingAttachment?.sizeBytes || 0) / 1024
                        )
                      )}{' '}
                      KB · Offline Ready
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (existingAttachmentId) {
                      setRemovedAttachmentId(existingAttachmentId);
                      setExistingAttachmentId('');
                    }
                    setPendingPhoto(null);
                  }}
                  aria-label="Remove challan photo"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="ufee-notes"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Notes / Challan Ref
            </label>
            <textarea
              id="ufee-notes"
              rows={2}
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Fall 2026 Tuition Fee challan #4481..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white resize-none focus:border-teal-600 focus:outline-none"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-2xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-900 px-3.5 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Log installment payments as Education expense
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isNonAccountPaymentMethod(paymentMethod)
                  ? 'Logs Education expense directly — does not affect Cash or Bank balances'
                  : 'Each installment creates its own wallet expense on its payment date'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={logAsExpense}
              onChange={(e) => setLogAsExpense(e.target.checked)}
              className="w-5 h-5 accent-teal-700 rounded cursor-pointer shrink-0"
            />
          </label>

          <div className="pt-2 pb-safe flex items-center gap-3">
            {editingFee && onDelete && !confirmingDelete && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmingDelete(true)}
                className="min-h-[48px] px-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold text-sm flex items-center justify-center gap-1.5 hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            )}

            {editingFee && confirmingDelete ? (
              <div className="w-full flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmingDelete(false)}
                  className="flex-1 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDelete}
                  className="flex-1 min-h-[48px] rounded-xl bg-rose-600 text-white font-semibold text-sm hover:bg-rose-700 cursor-pointer"
                >
                  {submitting ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting || compressing}
                className="flex-1 min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 px-5 py-3 text-sm font-bold text-white flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {submitting ? 'Saving...' : editingFee ? 'Update Fee Record' : 'Save Fee Record'}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
