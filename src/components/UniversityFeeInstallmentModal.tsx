import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileImage,
  GraduationCap,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import { generateClientUUID } from '../services/offlineDb';
import {
  DIRECT_THIRD_PARTY_METHOD,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  type AttachmentRecord,
  type UniversityFeeEntry,
  type UniversityFeeInstallment,
} from '../types';
import { getTodayISO } from '../utils/formatters';
import { compressImageToJpeg, type CompressedImageResult } from '../utils/imageCompression';

interface UniversityFeeInstallmentModalProps {
  isOpen: boolean;
  parentFee: UniversityFeeEntry | null;
  editingInstallment: UniversityFeeInstallment | null;
  accountNames: string[];
  attachments: Record<string, AttachmentRecord>;
  defaultLogAsExpense?: boolean;
  onClose: () => void;
  onSave: (
    parentFee: UniversityFeeEntry,
    installment: UniversityFeeInstallment,
    newPhoto?: CompressedImageResult | null,
    removeAttachmentId?: string
  ) => Promise<void>;
  onDelete?: (parentFee: UniversityFeeEntry, installment: UniversityFeeInstallment) => Promise<void>;
}

export const UniversityFeeInstallmentModal: React.FC<UniversityFeeInstallmentModalProps> = ({
  isOpen,
  parentFee,
  editingInstallment,
  accountNames,
  attachments,
  defaultLogAsExpense = true,
  onClose,
  onSave,
  onDelete,
}) => {
  const { formatMoney } = useAppPreferences();
  const [label, setLabel] = useState('Installment 1');
  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(getTodayISO());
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
    if (editingInstallment?.paymentMethod) pushAccount(editingInstallment.paymentMethod);
    if (parentFee?.paymentMethod) pushAccount(parentFee.paymentMethod);
    if (
      editingInstallment?.paymentMethod &&
      isNonAccountPaymentMethod(editingInstallment.paymentMethod) &&
      editingInstallment.paymentMethod.trim().toLowerCase() !==
        DIRECT_THIRD_PARTY_METHOD.toLowerCase()
    ) {
      list.push(editingInstallment.paymentMethod.trim());
    }
    list.push(DIRECT_THIRD_PARTY_METHOD);
    return list;
  }, [accountNames, editingInstallment, parentFee]);

  const paidSoFar = useMemo(() => {
    if (!parentFee) return 0;
    const list = parentFee.installments || [];
    if (list.length > 0) {
      return Math.round(list.reduce((sum, i) => sum + (Number(i.amount) || 0), 0) * 100) / 100;
    }
    return Math.round((Number(parentFee.paidAmount) || 0) * 100) / 100;
  }, [parentFee]);

  const remainingBalance = useMemo(() => {
    if (!parentFee) return 0;
    return Math.max(0, Math.round((parentFee.amount - paidSoFar) * 100) / 100);
  }, [parentFee, paidSoFar]);

  useEffect(() => {
    if (!isOpen || !parentFee) {
      initializedKeyRef.current = null;
      return;
    }
    const key = editingInstallment
      ? `edit:${parentFee.id}:${editingInstallment.id}`
      : `new:${parentFee.id}:${parentFee.installments?.length || 0}`;
    if (initializedKeyRef.current === key) return;
    initializedKeyRef.current = key;

    setErrorMsg(null);
    setConfirmingDelete(false);
    setSubmitting(false);
    setPendingPhoto(null);
    setRemovedAttachmentId('');

    if (editingInstallment) {
      setLabel(editingInstallment.installmentLabel || 'Installment 1');
      setAmountStr(String(editingInstallment.amount));
      setDate(editingInstallment.date || getTodayISO());
      setPaymentMethod(editingInstallment.paymentMethod || methodOptions[0] || 'Bank Account');
      setNotes(editingInstallment.notes || '');
      setLogAsExpense(editingInstallment.logAsExpense !== false);
      setExistingAttachmentId(editingInstallment.attachmentId || '');
    } else {
      const nextNum = (parentFee.installments?.length || 0) + 1;
      setLabel(`Installment ${nextNum}`);
      setAmountStr(remainingBalance > 0 ? String(remainingBalance) : '');
      setDate(getTodayISO());
      setPaymentMethod(
        methodOptions[0] || parentFee.paymentMethod || PAYMENT_METHODS[3] || 'Bank Account'
      );
      setNotes('');
      setLogAsExpense(parentFee.logAsExpense !== false && defaultLogAsExpense);
      setExistingAttachmentId('');
    }
  }, [isOpen, parentFee, editingInstallment, methodOptions, remainingBalance, defaultLogAsExpense]);

  if (!isOpen || !parentFee) return null;

  const existingAttachment =
    existingAttachmentId && attachments[existingAttachmentId]
      ? attachments[existingAttachmentId]
      : null;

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

    const amount = Number(amountStr);
    if (!Number.isFinite(amount) || amount <= 0 || amount > VALIDATION_LIMITS.AMOUNT_MAX) {
      setErrorMsg('Please enter a valid installment amount greater than zero.');
      return;
    }

    if (!VALIDATION_LIMITS.DATE_PATTERN.test(date)) {
      setErrorMsg('Please select a valid payment date.');
      return;
    }

    const cleanLabel =
      label.trim().slice(0, VALIDATION_LIMITS.UNI_INSTALLMENT_LABEL_MAX) ||
      `Installment ${(parentFee.installments?.length || 0) + 1}`;
    const cleanMethod =
      paymentMethod.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) || 'Bank Account';
    const cleanNotes = notes.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

    setSubmitting(true);
    try {
      const nextInstallment: UniversityFeeInstallment = {
        id: editingInstallment?.id || `inst_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
        installmentLabel: cleanLabel,
        amount: Math.round(amount * 100) / 100,
        date,
        paymentMethod: cleanMethod,
        notes: cleanNotes,
        ...(existingAttachmentId ? { attachmentId: existingAttachmentId } : {}),
        ...(editingInstallment?.linkedEntryId
          ? { linkedEntryId: editingInstallment.linkedEntryId }
          : {}),
        logAsExpense,
      };
      await onSave(
        parentFee,
        nextInstallment,
        pendingPhoto,
        removedAttachmentId || undefined
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save installment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingInstallment || !onDelete) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onDelete(parentFee, editingInstallment);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete installment.');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ufee-inst-modal-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 md:p-4"
    >
      <div className="w-full md:max-w-md max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="md:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="ufee-inst-modal-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
              >
                {editingInstallment ? 'Edit Installment Payment' : 'Add Installment Payment'}
              </h2>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                {parentFee.challanCode} · {parentFee.semester} · {parentFee.feeHead}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close installment form"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400 cursor-pointer"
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

          {/* Parent Fee Context Bar */}
          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2.5 text-center">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Total Fee
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                {formatMoney(parentFee.amount)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                Paid So Far
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {formatMoney(paidSoFar)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                Remaining
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-amber-800 dark:text-amber-300">
                {formatMoney(remainingBalance)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="inst-amount"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Installment Amount (PKR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400">
                  Rs.
                </span>
                <input
                  id="inst-amount"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  step="1"
                  required
                  autoFocus
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[46px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-11 pr-3 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-950 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="inst-label"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Installment Label
              </label>
              <input
                id="inst-label"
                type="text"
                maxLength={VALIDATION_LIMITS.UNI_INSTALLMENT_LABEL_MAX}
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Installment 2"
                className="w-full min-h-[46px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="inst-method"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Wallet / Payment Method
              </label>
              <select
                id="inst-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              >
                {methodOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inst-date"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Payment Date
              </label>
              <input
                id="inst-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <p
            className={`text-[11px] leading-snug ${
              isNonAccountPaymentMethod(paymentMethod)
                ? 'font-semibold text-slate-700 dark:text-slate-200 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-2'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {isNonAccountPaymentMethod(paymentMethod)
              ? 'Paid directly — does not affect Cash or Bank balances (still updates Uni Fee paid progress).'
              : 'Need no Cash or Bank balance change? Select "Direct / Third-Party" at the bottom.'}
          </p>

          {/* Installment Receipt Photo */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileImage className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Installment Receipt Photo{' '}
                    <span className="font-normal text-slate-400">(optional)</span>
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Compressed locally &amp; saved offline with this payment
                  </p>
                </div>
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
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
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
                    alt="Installment receipt preview"
                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      Compressed Receipt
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
                  aria-label="Remove receipt photo"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="inst-notes"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Notes / Reference <span className="font-normal text-slate-400">(opt.)</span>
            </label>
            <input
              id="inst-notes"
              type="text"
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Paid via Raqami transfer ref #9201"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-2xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-900 px-3.5 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Log as Education expense in Transactions
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isNonAccountPaymentMethod(paymentMethod)
                  ? `Logs Education expense on ${date || 'payment date'} without touching Cash or Bank balances`
                  : `Deducts from ${paymentMethod || 'selected wallet'} on ${date || 'payment date'}`}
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
            {editingInstallment && onDelete && !confirmingDelete && (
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

            {editingInstallment && confirmingDelete ? (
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
                  {submitting
                    ? 'Saving...'
                    : editingInstallment
                      ? 'Update Installment'
                      : 'Save Installment'}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
