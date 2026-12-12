import { deleteApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { assertCanWrite } from './writeGuard';
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  DEFAULT_CURRENCY,
  DEFAULT_UNIVERSITY_FEE_HEADS,
  DEFAULT_UNIVERSITY_FEE_SETTINGS,
  DEFAULT_VIEWER_PERMISSIONS,
  VALIDATION_LIMITS,
  isNonAccountPaymentMethod,
  normalizeViewerPermissions,
  type AccountSummary,
  type AccountType,
  type AttachmentParentType,
  type AttachmentRecord,
  type CategoryType,
  type EntryInput,
  type FlowTimeRange,
  type LedgerEntry,
  type LoanEntryType,
  type MonthlyConfig,
  type RecurringFrequency,
  type RecurringRule,
  type RecurringRuleInput,
  type ShareScope,
  type SharedLedgerMeta,
  type TransactionType,
  type UniversityFeeEntry,
  type UniversityFeeInput,
  type UniversityFeeInstallment,
  type UniversityFeeSettings,
  type UniversityFeeStatus,
  type UserAccount,
  type UserAccountInput,
  type UserCategory,
  type UserProfile,
  type ViewerAccessRecord,
  type ViewerPermissions,
  type WaqasLoanEntry,
  type WaqasLoanInput,
  type WaqasLoanWithBalance,
} from '../types';
import {
  addDaysISO,
  addMonthsClampedISO,
  getCurrentMonthKey,
  getMonthEndISO,
  getTodayISO,
  isDateInFlowTimeRange,
  shiftMonthKey,
} from '../utils/formatters';

function sanitizeExplicitId(explicitId?: string): string | null {
  if (!explicitId) return null;
  const trimmed = explicitId.trim();
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function isLikelyOfflineError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('connection')
  );
}

function generateSecureToken(length = 32): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

export function generateNextCode(
  prefix: 'TX' | 'WL' | 'UF',
  existingCodes: Array<string | undefined>
): string {
  let maxNum = 0;
  const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const code of existingCodes) {
    if (!code) continue;
    const match = code.trim().match(regex);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const next = maxNum + 1;
  return `${prefix}-${String(next).padStart(3, '0')}`;
}

export function computeWaqasLoanLedger(loans: WaqasLoanEntry[]): {
  rowsChronological: WaqasLoanWithBalance[];
  rowsNewestFirst: WaqasLoanWithBalance[];
  totalReceived: number;
  totalOutflow: number;
  totalLent: number;
  totalRepaid: number;
  outstandingBalance: number;
} {
  const chronological = [...loans].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const codeCmp = (a.loanCode || '').localeCompare(b.loanCode || '');
    if (codeCmp !== 0) return codeCmp;
    return a.id.localeCompare(b.id);
  });

  let runningBalance = 0;
  let totalReceived = 0;
  let totalOutflow = 0;

  const rowsChronological: WaqasLoanWithBalance[] = chronological.map((item) => {
    // Stored 'repayment' = Received (Income) from Waqas (increases balance)
    // Stored 'lent'      = Repaid (Outflow) to Waqas (decreases balance)
    if (item.entryType === 'repayment') {
      totalReceived += item.amount;
      runningBalance += item.amount;
    } else {
      totalOutflow += item.amount;
      runningBalance -= item.amount;
    }
    return {
      ...item,
      runningBalance: Math.round(runningBalance * 100) / 100,
    };
  });

  const rowsNewestFirst = [...rowsChronological].reverse();
  const roundedReceived = Math.round(totalReceived * 100) / 100;
  const roundedOutflow = Math.round(totalOutflow * 100) / 100;
  return {
    rowsChronological,
    rowsNewestFirst,
    totalReceived: roundedReceived,
    totalOutflow: roundedOutflow,
    totalLent: roundedOutflow,
    totalRepaid: roundedReceived,
    outstandingBalance: Math.round(runningBalance * 100) / 100,
  };
}

export function formatTransferRouteLabel(fromAccount: string, toAccount: string): string {
  const from = fromAccount.trim();
  const to = toAccount.trim();
  if (!from && !to) return '';
  return `${from} → ${to || 'Account'}`.slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);
}

export function extractCustomTransferNote(rawDescription: string): string {
  let note = (rawDescription || '').trim();
  if (!note) return '';
  note = note.replace(/\s*\(Transfer\s*[→←]\s*[^)]+\)$/i, '').trim();
  const transferredMatch = /^Transferred from .+? to .+?(?:\s*[·—\-:]\s*(.*))?$/i.exec(note);
  if (transferredMatch) {
    return (transferredMatch[1] || '').trim();
  }
  if (/^Transfer\s+(?:to|from)\s+.+$/i.test(note) || /^Transfer\s+(?:out|in)$/i.test(note)) {
    return '';
  }
  return note;
}

export function formatTransferDescription(
  fromAccount: string,
  toAccount: string,
  rawNote?: string
): string {
  const from = fromAccount.trim() || 'Account';
  const to = toAccount.trim() || 'Account';
  const base = `Transferred from ${from} to ${to}`;
  const custom = extractCustomTransferNote(rawNote || '');
  if (custom) {
    return `${base} · ${custom}`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  }
  return base.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
}

export interface DetectedLegacyTransferPair {
  outEntry: LedgerEntry;
  inEntry: LedgerEntry;
  mergedInput: EntryInput;
}

export function detectPairedLegacyTransfers(
  entries: LedgerEntry[]
): DetectedLegacyTransferPair[] {
  const usedIds = new Set<string>();
  const pairs: DetectedLegacyTransferPair[] = [];

  const buildPairResult = (
    outEntry: LedgerEntry,
    inEntry: LedgerEntry,
    baseTxCode: string
  ): DetectedLegacyTransferPair => {
    const fromAccount = outEntry.paymentMethod.trim();
    const toAccount = inEntry.paymentMethod.trim();
    const rawNote =
      extractCustomTransferNote(outEntry.description || '') ||
      extractCustomTransferNote(inEntry.description || '');
    return {
      outEntry,
      inEntry,
      mergedInput: {
        txCode: baseTxCode.slice(0, VALIDATION_LIMITS.CODE_MAX),
        includeInShare: false,
        type: 'transfer',
        amount: outEntry.amount,
        category: 'Transfer',
        subcategory: formatTransferRouteLabel(fromAccount, toAccount),
        date: outEntry.date,
        paymentMethod: fromAccount,
        transferToAccount: toAccount,
        ...(outEntry.attachmentId
          ? { attachmentId: outEntry.attachmentId }
          : inEntry.attachmentId
            ? { attachmentId: inEntry.attachmentId }
            : {}),
        description: formatTransferDescription(fromAccount, toAccount, rawNote),
      },
    };
  };

  // Pass 1: Explicit -OUT / -IN pairs sharing a base Tx ID (e.g. TX-060-OUT + TX-060-IN)
  for (const outEntry of entries) {
    if (usedIds.has(outEntry.id) || outEntry.type !== 'expense') continue;
    const outCodeMatch = /^(.+)-OUT$/i.exec((outEntry.txCode || '').trim());
    if (!outCodeMatch) continue;

    const baseCode = outCodeMatch[1].trim();
    const baseLower = baseCode.toLowerCase();
    const outAmt = Math.round(outEntry.amount * 100);
    const outMethodKey = outEntry.paymentMethod.trim().toLowerCase();

    const inEntry = entries.find((cand) => {
      if (usedIds.has(cand.id) || cand.id === outEntry.id || cand.type !== 'income') return false;
      const inCodeMatch = /^(.+)-IN$/i.exec((cand.txCode || '').trim());
      if (!inCodeMatch || inCodeMatch[1].trim().toLowerCase() !== baseLower) return false;
      if (cand.date !== outEntry.date) return false;
      if (Math.round(cand.amount * 100) !== outAmt) return false;
      return cand.paymentMethod.trim().toLowerCase() !== outMethodKey;
    });

    if (inEntry) {
      usedIds.add(outEntry.id);
      usedIds.add(inEntry.id);
      pairs.push(buildPairResult(outEntry, inEntry, baseCode));
    }
  }

  // Pass 2: Legacy Transfer expense + income pairs without -OUT/-IN codes
  for (const outEntry of entries) {
    if (usedIds.has(outEntry.id) || outEntry.type !== 'expense') continue;
    if (outEntry.category.trim().toLowerCase() !== 'transfer') continue;

    const outAmt = Math.round(outEntry.amount * 100);
    const outMethodKey = outEntry.paymentMethod.trim().toLowerCase();
    const toSubMatch = /^to\s+(.+)$/i.exec((outEntry.subcategory || '').trim());
    const expectedToKey = toSubMatch ? toSubMatch[1].trim().toLowerCase() : '';

    const inEntry = entries.find((cand) => {
      if (usedIds.has(cand.id) || cand.id === outEntry.id || cand.type !== 'income') return false;
      if (cand.category.trim().toLowerCase() !== 'transfer') return false;
      if (cand.date !== outEntry.date) return false;
      if (Math.round(cand.amount * 100) !== outAmt) return false;
      const inMethodKey = cand.paymentMethod.trim().toLowerCase();
      if (inMethodKey === outMethodKey) return false;
      if (expectedToKey && inMethodKey === expectedToKey) return true;
      const fromSubMatch = /^from\s+(.+)$/i.exec((cand.subcategory || '').trim());
      return Boolean(fromSubMatch && fromSubMatch[1].trim().toLowerCase() === outMethodKey);
    });

    if (inEntry) {
      usedIds.add(outEntry.id);
      usedIds.add(inEntry.id);
      const rawCode = (outEntry.txCode || inEntry.txCode || '')
        .trim()
        .replace(/-(OUT|IN)$/i, '');
      pairs.push(buildPairResult(outEntry, inEntry, rawCode));
    }
  }

  return pairs;
}

export function validateAndNormalizeEntryInput(
  input: EntryInput
): EntryInput & { monthKey: string; txCode: string; includeInShare: boolean } {
  const type: TransactionType =
    input.type === 'income' ? 'income' : input.type === 'transfer' ? 'transfer' : 'expense';
  const rawAmount = Number(input.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
    throw new Error(
      `Amount must be greater than 0 and at most Rs. ${VALIDATION_LIMITS.AMOUNT_MAX.toLocaleString()}.`
    );
  }
  const amount = Math.round(rawAmount * 100) / 100;
  if (amount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }

  const paymentMethod = input.paymentMethod.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  if (paymentMethod.length < VALIDATION_LIMITS.PAYMENT_METHOD_MIN) {
    throw new Error(type === 'transfer' ? 'Please select a source account.' : 'Please select a payment method.');
  }

  let transferToAccount = '';
  let category = (input.category || '').trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
  let subcategory = (input.subcategory || '').trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);

  if (type === 'transfer') {
    transferToAccount = (input.transferToAccount || '')
      .trim()
      .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
    if (transferToAccount.length < VALIDATION_LIMITS.PAYMENT_METHOD_MIN) {
      throw new Error('Please select a destination account for this transfer.');
    }
    if (transferToAccount.toLowerCase() === paymentMethod.toLowerCase()) {
      throw new Error('Source and destination accounts cannot be the same.');
    }
    if (isNonAccountPaymentMethod(paymentMethod) || isNonAccountPaymentMethod(transferToAccount)) {
      throw new Error('Transfers must be between personal Cash or Bank accounts.');
    }
    category = 'Transfer';
    subcategory = formatTransferRouteLabel(paymentMethod, transferToAccount);
  } else if (category.length < VALIDATION_LIMITS.CATEGORY_MIN) {
    throw new Error('Please choose or enter a category.');
  }

  const date = input.date.trim();
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(date)) {
    throw new Error('Date must use YYYY-MM-DD format.');
  }
  const monthKey = date.slice(0, 7);

  const description =
    type === 'transfer'
      ? formatTransferDescription(paymentMethod, transferToAccount, input.description)
      : input.description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const txCode = (input.txCode || '').trim().slice(0, VALIDATION_LIMITS.CODE_MAX);
  const includeInShare = type === 'transfer' ? false : input.includeInShare !== false;
  const rawRuleId = (input.recurringRuleId || '').trim().slice(0, 128);
  const recurringRuleId = /^[a-zA-Z0-9_-]+$/.test(rawRuleId) ? rawRuleId : '';
  const rawAttachmentId = (input.attachmentId || '').trim().slice(0, 128);
  const attachmentId = /^[a-zA-Z0-9_-]+$/.test(rawAttachmentId) ? rawAttachmentId : '';

  return {
    txCode,
    includeInShare,
    ...(recurringRuleId ? { recurringRuleId } : {}),
    ...(attachmentId ? { attachmentId } : {}),
    type,
    amount,
    category,
    subcategory,
    date,
    monthKey,
    paymentMethod,
    ...(transferToAccount ? { transferToAccount } : {}),
    description,
  };
}

export function validateAndNormalizeLoanInput(
  input: WaqasLoanInput,
  fallbackCode: string
): WaqasLoanInput & { loanCode: string } {
  const entryType: LoanEntryType = input.entryType === 'repayment' ? 'repayment' : 'lent';
  const rawAmount = Number(input.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
    throw new Error(
      `Amount must be greater than 0 and at most Rs. ${VALIDATION_LIMITS.AMOUNT_MAX.toLocaleString()}.`
    );
  }
  const amount = Math.round(rawAmount * 100) / 100;
  if (amount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }

  const loanCode =
    (input.loanCode || fallbackCode).trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || fallbackCode;

  const purpose = input.purpose.trim().slice(0, VALIDATION_LIMITS.LOAN_PURPOSE_MAX);
  if (purpose.length < VALIDATION_LIMITS.LOAN_PURPOSE_MIN) {
    throw new Error('Please choose or enter a loan category / purpose.');
  }

  const date = input.date.trim();
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(date)) {
    throw new Error('Date must use YYYY-MM-DD format.');
  }

  const paymentMethod = input.paymentMethod.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  if (paymentMethod.length < VALIDATION_LIMITS.PAYMENT_METHOD_MIN) {
    throw new Error('Please select a payment method.');
  }

  const description = input.description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

  return {
    loanCode,
    entryType,
    amount,
    purpose,
    date,
    paymentMethod,
    description,
  };
}

function getActiveShareTargets(
  profile: UserProfile | null
): Array<{ token: string; scope: ShareScope }> {
  if (!profile) return [];
  const targets: Array<{ token: string; scope: ShareScope }> = [];
  if (profile.shareEnabled && VALIDATION_LIMITS.TOKEN_PATTERN.test(profile.shareToken)) {
    targets.push({ token: profile.shareToken, scope: 'combined' });
  }
  if (profile.txShareEnabled && VALIDATION_LIMITS.TOKEN_PATTERN.test(profile.txShareToken || '')) {
    targets.push({ token: profile.txShareToken as string, scope: 'transactions' });
  }
  if (profile.loanShareEnabled && VALIDATION_LIMITS.TOKEN_PATTERN.test(profile.loanShareToken || '')) {
    targets.push({ token: profile.loanShareToken as string, scope: 'loan' });
  }
  return targets;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  assertCanWrite('initialize user profile');
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      if (existing.currency !== DEFAULT_CURRENCY) {
        const batch = writeBatch(db);
        batch.update(ref, {
          currency: DEFAULT_CURRENCY,
          updatedAt: serverTimestamp(),
        });
        for (const target of getActiveShareTargets(existing)) {
          const sharedRef = doc(db, 'sharedLedgers', target.token);
          const sharedSnap = await getDoc(sharedRef);
          if (sharedSnap.exists()) {
            batch.update(sharedRef, {
              currency: DEFAULT_CURRENCY,
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
        return { ...existing, currency: DEFAULT_CURRENCY };
      }
      return existing;
    }

    const safeName =
      (user.displayName || user.email?.split('@')[0] || 'Personal User')
        .trim()
        .slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX) || 'Personal User';
    const firstName = safeName.split(/\s+/)[0] || 'Personal';
    const ledgerTitle = `${firstName}'s Ledger`.slice(0, VALIDATION_LIMITS.LEDGER_TITLE_MAX);
    const email = (user.email || 'user@example.com').trim().slice(0, 200);

    const newProfile = {
      uid: user.uid,
      displayName: safeName,
      email,
      currency: DEFAULT_CURRENCY,
      ledgerTitle,
      shareEnabled: false,
      shareToken: '',
      txShareEnabled: false,
      txShareToken: '',
      loanShareEnabled: false,
      loanShareToken: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, newProfile);
    const createdSnap = await getDoc(ref);
    return (
      (createdSnap.data() as UserProfile) || {
        ...newProfile,
        createdAt: null,
        updatedAt: null,
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function seedDefaultCategoriesIfEmpty(uid: string): Promise<void> {
  assertCanWrite('seed categories');
  const path = `users/${uid}/categories`;
  try {
    const q = query(collection(db, 'users', uid, 'categories'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    if (!snap.empty) return;

    const batch = writeBatch(db);
    DEFAULT_CATEGORIES.forEach((cat, idx) => {
      const ref = doc(collection(db, 'users', uid, 'categories'));
      batch.set(ref, {
        ownerId: uid,
        name: cat.name.slice(0, VALIDATION_LIMITS.CATEGORY_MAX),
        type: cat.type,
        subcategories: cat.subcategories
          .map((s) => s.trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX))
          .filter(Boolean)
          .slice(0, VALIDATION_LIMITS.MAX_SUBCATEGORIES),
        sortOrder: idx,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserCategories(
  uid: string,
  onData: (categories: UserCategory[]) => void
): Unsubscribe {
  const path = `users/${uid}/categories`;
  const q = query(collection(db, 'users', uid, 'categories'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: UserCategory[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<UserCategory, 'id'>),
      }));
      items.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function sanitizeSubcategories(subcategories: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of subcategories) {
    const trimmed = raw.trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= VALIDATION_LIMITS.MAX_SUBCATEGORIES) break;
  }
  return cleaned;
}

export async function addUserCategory(
  uid: string,
  input: { name: string; type: CategoryType; subcategories: string[]; sortOrder: number },
  explicitId?: string
): Promise<string> {
  assertCanWrite('add categories');
  const name = input.name.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
  if (!name) {
    throw new Error('Category name cannot be empty.');
  }
  const type: CategoryType = input.type === 'income' ? 'income' : 'expense';
  const subcategories = sanitizeSubcategories(input.subcategories);
  const sortOrder = Math.max(0, Math.min(10000, Math.floor(input.sortOrder)));

  const safeId = sanitizeExplicitId(explicitId);
  const ref = safeId
    ? doc(db, 'users', uid, 'categories', safeId)
    : doc(collection(db, 'users', uid, 'categories'));
  const path = `users/${uid}/categories/${ref.id}`;
  try {
    if (safeId) {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          name,
          type,
          subcategories,
          sortOrder,
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      }
    }
    await setDoc(ref, {
      ownerId: uid,
      name,
      type,
      subcategories,
      sortOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserCategory(
  uid: string,
  categoryId: string,
  input: { name: string; type: CategoryType; subcategories: string[]; sortOrder: number }
): Promise<void> {
  assertCanWrite('update categories');
  const name = input.name.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
  if (!name) {
    throw new Error('Category name cannot be empty.');
  }
  const type: CategoryType = input.type === 'income' ? 'income' : 'expense';
  const subcategories = sanitizeSubcategories(input.subcategories);
  const sortOrder = Math.max(0, Math.min(10000, Math.floor(input.sortOrder)));

  const path = `users/${uid}/categories/${categoryId}`;
  try {
    const ref = doc(db, 'users', uid, 'categories', categoryId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        name,
        type,
        subcategories,
        sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }
    await updateDoc(ref, {
      name,
      type,
      subcategories,
      sortOrder,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserCategory(uid: string, categoryId: string): Promise<void> {
  assertCanWrite('delete categories');
  const path = `users/${uid}/categories/${categoryId}`;
  try {
    const ref = doc(db, 'users', uid, 'categories', categoryId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function restoreDefaultCategories(
  uid: string,
  existingCategories: UserCategory[]
): Promise<number> {
  assertCanWrite('restore default categories');
  const path = `users/${uid}/categories`;
  try {
    const existingByKey = new Map(
      existingCategories.map((c) => [`${c.type}::${c.name.trim().toLowerCase()}`, c])
    );

    const batch = writeBatch(db);
    let changeCount = 0;
    let nextOrder =
      existingCategories.reduce((max, c) => Math.max(max, c.sortOrder || 0), 0) + 1;

    for (const defCat of DEFAULT_CATEGORIES) {
      const key = `${defCat.type}::${defCat.name.trim().toLowerCase()}`;
      const existing = existingByKey.get(key);
      if (!existing) {
        const ref = doc(collection(db, 'users', uid, 'categories'));
        batch.set(ref, {
          ownerId: uid,
          name: defCat.name.slice(0, VALIDATION_LIMITS.CATEGORY_MAX),
          type: defCat.type,
          subcategories: sanitizeSubcategories(defCat.subcategories),
          sortOrder: nextOrder++,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        changeCount += 1;
      } else {
        const currentSubs = existing.subcategories || [];
        const currentLower = new Set(currentSubs.map((s) => s.trim().toLowerCase()));
        const missingSubs = defCat.subcategories.filter(
          (s) => !currentLower.has(s.trim().toLowerCase())
        );
        if (missingSubs.length > 0) {
          const mergedSubs = sanitizeSubcategories([...currentSubs, ...missingSubs]);
          batch.update(doc(db, 'users', uid, 'categories', existing.id), {
            subcategories: mergedSubs,
            updatedAt: serverTimestamp(),
          });
          changeCount += 1;
        }
      }
    }

    if (changeCount === 0) return 0;
    await batch.commit();
    return changeCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

// ---------------------------------------------------------------------------
// Monthly Configurations (Opening Balance & Category Budgets)
// ---------------------------------------------------------------------------

export function subscribeMonthlyConfigs(
  uid: string,
  onData: (configs: Record<string, MonthlyConfig>) => void
): Unsubscribe {
  const path = `users/${uid}/monthlyConfigs`;
  const q = query(collection(db, 'users', uid, 'monthlyConfigs'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, MonthlyConfig> = {};
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data() as MonthlyConfig;
        map[data.monthKey || docSnap.id] = {
          ...data,
          monthKey: data.monthKey || docSnap.id,
          openingBalance: Number(data.openingBalance) || 0,
          categoryBudgets: data.categoryBudgets || {},
        };
      }
      onData(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function sanitizeBudgetsMap(raw: Record<string, number>): Record<string, number> {
  const cleaned: Record<string, number> = {};
  const entries = Object.entries(raw).slice(0, VALIDATION_LIMITS.MAX_BUDGET_KEYS);
  for (const [k, v] of entries) {
    const key = k.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
    const num = Number(v);
    if (key && Number.isFinite(num) && num >= 0 && num <= VALIDATION_LIMITS.AMOUNT_MAX) {
      cleaned[key] = Math.round(num * 100) / 100;
    }
  }
  return cleaned;
}

export async function saveMonthlyConfig(
  uid: string,
  profile: UserProfile | null,
  monthKey: string,
  openingBalance: number,
  categoryBudgets: Record<string, number>
): Promise<void> {
  assertCanWrite('save monthly budgets');
  if (!VALIDATION_LIMITS.MONTH_KEY_PATTERN.test(monthKey)) {
    throw new Error('Invalid month format.');
  }
  const safeOpening = Number.isFinite(Number(openingBalance))
    ? Math.max(
        -VALIDATION_LIMITS.AMOUNT_MAX,
        Math.min(VALIDATION_LIMITS.AMOUNT_MAX, Math.round(Number(openingBalance) * 100) / 100)
      )
    : 0;
  const safeBudgets = sanitizeBudgetsMap(categoryBudgets);

  const path = `users/${uid}/monthlyConfigs/${monthKey}`;
  const ref = doc(db, 'users', uid, 'monthlyConfigs', monthKey);

  try {
    const snap = await getDoc(ref);
    const batch = writeBatch(db);

    if (snap.exists()) {
      batch.update(ref, {
        openingBalance: safeOpening,
        categoryBudgets: safeBudgets,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ownerId: uid,
        monthKey,
        openingBalance: safeOpening,
        categoryBudgets: safeBudgets,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const target of getActiveShareTargets(profile)) {
      if (target.scope === 'transactions' || target.scope === 'combined') {
        const sharedCfgRef = doc(db, 'sharedLedgers', target.token, 'monthlyConfigs', monthKey);
        const sharedSnap = await getDoc(sharedCfgRef);
        if (sharedSnap.exists()) {
          batch.update(sharedCfgRef, {
            openingBalance: safeOpening,
            categoryBudgets: safeBudgets,
            shareEnabled: true,
            shareScope: target.scope,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(sharedCfgRef, {
            ownerId: uid,
            shareToken: target.token,
            shareScope: target.scope,
            shareEnabled: true,
            monthKey,
            openingBalance: safeOpening,
            categoryBudgets: safeBudgets,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Transactions CRUD
// ---------------------------------------------------------------------------

export function subscribePrivateEntries(
  uid: string,
  onData: (entries: LedgerEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/entries`;
  const q = query(collection(db, 'users', uid, 'entries'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: LedgerEntry[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<LedgerEntry, 'id'>;
        return {
          id: docSnap.id,
          ...data,
          txCode: data.txCode || '',
          includeInShare: data.includeInShare !== false,
          subcategory: data.subcategory || '',
        };
      });
      items.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return b.id.localeCompare(a.id);
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function addEntry(
  uid: string,
  profile: UserProfile | null,
  input: EntryInput,
  existingEntries: LedgerEntry[] = [],
  explicitId?: string
): Promise<string> {
  assertCanWrite('add entries');
  const normalized = validateAndNormalizeEntryInput(input);
  const txCode = normalized.txCode || generateNextCode('TX', existingEntries.map((e) => e.txCode));
  const safeId = sanitizeExplicitId(explicitId);
  const entryRef = safeId
    ? doc(db, 'users', uid, 'entries', safeId)
    : doc(collection(db, 'users', uid, 'entries'));
  const entryId = entryRef.id;
  const path = `users/${uid}/entries/${entryId}`;

  try {
    if (safeId) {
      const existingSnap = await getDoc(entryRef);
      if (existingSnap.exists()) {
        await updateEntry(uid, profile, entryId, { ...normalized, txCode });
        return entryId;
      }
    }

    const batch = writeBatch(db);
    batch.set(entryRef, {
      ownerId: uid,
      txCode,
      includeInShare: normalized.includeInShare,
      ...(normalized.recurringRuleId ? { recurringRuleId: normalized.recurringRuleId } : {}),
      ...(normalized.attachmentId ? { attachmentId: normalized.attachmentId } : {}),
      type: normalized.type,
      amount: normalized.amount,
      category: normalized.category,
      subcategory: normalized.subcategory,
      date: normalized.date,
      monthKey: normalized.monthKey,
      paymentMethod: normalized.paymentMethod,
      ...(normalized.type === 'transfer' && normalized.transferToAccount
        ? { transferToAccount: normalized.transferToAccount }
        : {}),
      description: normalized.description,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (normalized.includeInShare && normalized.type !== 'transfer') {
      for (const target of getActiveShareTargets(profile)) {
        if (target.scope === 'transactions' || target.scope === 'combined') {
          const sharedRef = doc(db, 'sharedLedgers', target.token, 'entries', entryId);
          batch.set(sharedRef, {
            ownerId: uid,
            shareToken: target.token,
            shareScope: target.scope,
            shareEnabled: true,
            txCode,
            ...(normalized.recurringRuleId ? { recurringRuleId: normalized.recurringRuleId } : {}),
            type: normalized.type,
            amount: normalized.amount,
            category: normalized.category,
            subcategory: normalized.subcategory,
            date: normalized.date,
            monthKey: normalized.monthKey,
            paymentMethod: normalized.paymentMethod,
            description: normalized.description,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
    return entryId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEntry(
  uid: string,
  profile: UserProfile | null,
  entryId: string,
  input: EntryInput
): Promise<void> {
  assertCanWrite('update entries');
  const normalized = validateAndNormalizeEntryInput(input);
  const entryRef = doc(db, 'users', uid, 'entries', entryId);
  const path = `users/${uid}/entries/${entryId}`;

  try {
    const existingPrivateSnap = await getDoc(entryRef);
    if (!existingPrivateSnap.exists()) {
      await addEntry(uid, profile, normalized, [], entryId);
      return;
    }

    const targets = getActiveShareTargets(profile).filter(
      (t) => t.scope === 'transactions' || t.scope === 'combined'
    );
    const existenceMap = new Map<string, boolean>();
    for (const t of targets) {
      const sharedSnap = await getDoc(doc(db, 'sharedLedgers', t.token, 'entries', entryId));
      existenceMap.set(t.token, sharedSnap.exists());
    }

    const batch = writeBatch(db);
    batch.update(entryRef, {
      txCode: normalized.txCode,
      includeInShare: normalized.includeInShare,
      type: normalized.type,
      amount: normalized.amount,
      category: normalized.category,
      subcategory: normalized.subcategory,
      date: normalized.date,
      monthKey: normalized.monthKey,
      paymentMethod: normalized.paymentMethod,
      transferToAccount: normalized.type === 'transfer' ? normalized.transferToAccount || '' : '',
      attachmentId: normalized.attachmentId || '',
      description: normalized.description,
      updatedAt: serverTimestamp(),
    });

    for (const t of targets) {
      const sharedRef = doc(db, 'sharedLedgers', t.token, 'entries', entryId);
      const exists = existenceMap.get(t.token) === true;

      if (!normalized.includeInShare || normalized.type === 'transfer') {
        if (exists) {
          batch.delete(sharedRef);
        }
      } else if (exists) {
        batch.update(sharedRef, {
          txCode: normalized.txCode,
          type: normalized.type,
          amount: normalized.amount,
          category: normalized.category,
          subcategory: normalized.subcategory,
          date: normalized.date,
          monthKey: normalized.monthKey,
          paymentMethod: normalized.paymentMethod,
          description: normalized.description,
          shareEnabled: true,
          shareScope: t.scope,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(sharedRef, {
          ownerId: uid,
          shareToken: t.token,
          shareScope: t.scope,
          shareEnabled: true,
          txCode: normalized.txCode,
          type: normalized.type,
          amount: normalized.amount,
          category: normalized.category,
          subcategory: normalized.subcategory,
          date: normalized.date,
          monthKey: normalized.monthKey,
          paymentMethod: normalized.paymentMethod,
          description: normalized.description,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEntry(
  uid: string,
  profile: UserProfile | null,
  entryId: string,
  deletedEntryMeta?: { recurringRuleId?: string; date?: string }
): Promise<void> {
  assertCanWrite('delete entries');
  const entryRef = doc(db, 'users', uid, 'entries', entryId);
  const path = `users/${uid}/entries/${entryId}`;

  try {
    const shareTargets = getActiveShareTargets(profile).filter(
      (t) => t.scope === 'transactions' || t.scope === 'combined'
    );
    const sharedRefsToDelete = [];
    for (const t of shareTargets) {
      const sharedRef = doc(db, 'sharedLedgers', t.token, 'entries', entryId);
      const sharedSnap = await getDoc(sharedRef);
      if (sharedSnap.exists()) {
        sharedRefsToDelete.push(sharedRef);
      }
    }

    const privateSnap = await getDoc(entryRef);
    const batch = writeBatch(db);
    let hasOps = false;
    if (privateSnap.exists()) {
      batch.delete(entryRef);
      hasOps = true;
    }
    for (const sharedRef of sharedRefsToDelete) {
      batch.delete(sharedRef);
      hasOps = true;
    }

    if (hasOps) {
      await batch.commit();
    }

    // If this entry was auto-generated from a recurring rule, remember its skipped date
    const parsedFromId = parseRecurringEntryId(entryId);
    const ruleId = deletedEntryMeta?.recurringRuleId || parsedFromId?.ruleId || '';
    const occDate = deletedEntryMeta?.date || parsedFromId?.date || '';
    if (ruleId && VALIDATION_LIMITS.DATE_PATTERN.test(occDate)) {
      const ruleRef = doc(db, 'users', uid, 'recurringRules', ruleId);
      const ruleSnap = await getDoc(ruleRef);
      if (ruleSnap.exists()) {
        const existingData = ruleSnap.data() as Partial<RecurringRule>;
        const prevSkipped = Array.isArray(existingData.skippedDates)
          ? existingData.skippedDates.filter((d) => VALIDATION_LIMITS.DATE_PATTERN.test(d))
          : [];
        if (!prevSkipped.includes(occDate)) {
          const nextSkipped = [...prevSkipped, occDate].slice(-VALIDATION_LIMITS.MAX_SKIPPED_DATES);
          await updateDoc(ruleRef, {
            skippedDates: nextSkipped,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Waqas Loan Ledger CRUD
// ---------------------------------------------------------------------------

export function subscribeWaqasLoans(
  uid: string,
  onData: (loans: WaqasLoanEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/waqasLoans`;
  const q = query(collection(db, 'users', uid, 'waqasLoans'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: WaqasLoanEntry[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<WaqasLoanEntry, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function addWaqasLoan(
  uid: string,
  profile: UserProfile | null,
  input: WaqasLoanInput,
  existingLoans: WaqasLoanEntry[] = [],
  explicitId?: string
): Promise<string> {
  assertCanWrite('add loan entries');
  const fallbackCode = generateNextCode(
    'WL',
    existingLoans.map((l) => l.loanCode)
  );
  const normalized = validateAndNormalizeLoanInput(input, fallbackCode);
  const safeId = sanitizeExplicitId(explicitId);
  const loanRef = safeId
    ? doc(db, 'users', uid, 'waqasLoans', safeId)
    : doc(collection(db, 'users', uid, 'waqasLoans'));
  const loanId = loanRef.id;
  const path = `users/${uid}/waqasLoans/${loanId}`;

  try {
    if (safeId) {
      const existingSnap = await getDoc(loanRef);
      if (existingSnap.exists()) {
        await updateWaqasLoan(uid, profile, loanId, normalized);
        return loanId;
      }
    }

    const batch = writeBatch(db);
    batch.set(loanRef, {
      ownerId: uid,
      loanCode: normalized.loanCode,
      entryType: normalized.entryType,
      amount: normalized.amount,
      purpose: normalized.purpose,
      date: normalized.date,
      paymentMethod: normalized.paymentMethod,
      description: normalized.description,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const target of getActiveShareTargets(profile)) {
      if (target.scope === 'loan' || target.scope === 'combined') {
        const sharedRef = doc(db, 'sharedLedgers', target.token, 'loans', loanId);
        batch.set(sharedRef, {
          ownerId: uid,
          shareToken: target.token,
          shareScope: target.scope,
          shareEnabled: true,
          loanCode: normalized.loanCode,
          entryType: normalized.entryType,
          amount: normalized.amount,
          purpose: normalized.purpose,
          date: normalized.date,
          paymentMethod: normalized.paymentMethod,
          description: normalized.description,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return loanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWaqasLoan(
  uid: string,
  profile: UserProfile | null,
  loanId: string,
  input: WaqasLoanInput
): Promise<void> {
  assertCanWrite('update loan entries');
  const normalized = validateAndNormalizeLoanInput(input, 'WL-001');
  const loanRef = doc(db, 'users', uid, 'waqasLoans', loanId);
  const path = `users/${uid}/waqasLoans/${loanId}`;

  try {
    const existingSnap = await getDoc(loanRef);
    if (!existingSnap.exists()) {
      await addWaqasLoan(uid, profile, normalized, [], loanId);
      return;
    }

    const targets = getActiveShareTargets(profile).filter(
      (t) => t.scope === 'loan' || t.scope === 'combined'
    );
    const existenceMap = new Map<string, boolean>();
    for (const t of targets) {
      const snap = await getDoc(doc(db, 'sharedLedgers', t.token, 'loans', loanId));
      existenceMap.set(t.token, snap.exists());
    }

    const batch = writeBatch(db);
    batch.update(loanRef, {
      loanCode: normalized.loanCode,
      entryType: normalized.entryType,
      amount: normalized.amount,
      purpose: normalized.purpose,
      date: normalized.date,
      paymentMethod: normalized.paymentMethod,
      description: normalized.description,
      updatedAt: serverTimestamp(),
    });

    for (const t of targets) {
      const sharedRef = doc(db, 'sharedLedgers', t.token, 'loans', loanId);
      if (existenceMap.get(t.token)) {
        batch.update(sharedRef, {
          loanCode: normalized.loanCode,
          entryType: normalized.entryType,
          amount: normalized.amount,
          purpose: normalized.purpose,
          date: normalized.date,
          paymentMethod: normalized.paymentMethod,
          description: normalized.description,
          shareEnabled: true,
          shareScope: t.scope,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(sharedRef, {
          ownerId: uid,
          shareToken: t.token,
          shareScope: t.scope,
          shareEnabled: true,
          loanCode: normalized.loanCode,
          entryType: normalized.entryType,
          amount: normalized.amount,
          purpose: normalized.purpose,
          date: normalized.date,
          paymentMethod: normalized.paymentMethod,
          description: normalized.description,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWaqasLoan(
  uid: string,
  profile: UserProfile | null,
  loanId: string
): Promise<void> {
  assertCanWrite('delete loan entries');
  const loanRef = doc(db, 'users', uid, 'waqasLoans', loanId);
  const path = `users/${uid}/waqasLoans/${loanId}`;

  try {
    const shareTargets = getActiveShareTargets(profile).filter(
      (t) => t.scope === 'loan' || t.scope === 'combined'
    );
    const sharedRefsToDelete = [];
    for (const t of shareTargets) {
      const sharedRef = doc(db, 'sharedLedgers', t.token, 'loans', loanId);
      const sharedSnap = await getDoc(sharedRef);
      if (sharedSnap.exists()) {
        sharedRefsToDelete.push(sharedRef);
      }
    }

    const privateSnap = await getDoc(loanRef);
    const batch = writeBatch(db);
    let hasOps = false;
    if (privateSnap.exists()) {
      batch.delete(loanRef);
      hasOps = true;
    }
    for (const sharedRef of sharedRefsToDelete) {
      batch.delete(sharedRef);
      hasOps = true;
    }

    if (hasOps) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Preferences & Scoped Read-Only Share Links
// ---------------------------------------------------------------------------

export async function updateLedgerPreferences(
  uid: string,
  profile: UserProfile,
  updates: { displayName: string; ledgerTitle: string }
): Promise<void> {
  assertCanWrite('update preferences');
  const displayName = updates.displayName.trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const ledgerTitle = updates.ledgerTitle.trim().slice(0, VALIDATION_LIMITS.LEDGER_TITLE_MAX);
  const currency = DEFAULT_CURRENCY;

  if (displayName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Display name cannot be empty.');
  }
  if (ledgerTitle.length < VALIDATION_LIMITS.LEDGER_TITLE_MIN) {
    throw new Error('Ledger title cannot be empty.');
  }

  const userPath = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      displayName,
      ledgerTitle,
      currency,
      updatedAt: serverTimestamp(),
    });

    for (const t of getActiveShareTargets(profile)) {
      const sharedRef = doc(db, 'sharedLedgers', t.token);
      const sharedSnap = await getDoc(sharedRef);
      if (sharedSnap.exists()) {
        batch.update(sharedRef, {
          ledgerTitle,
          currency,
          enabled: true,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

async function deleteSubcollectionDocs(
  uid: string,
  token: string,
  subcol: 'entries' | 'loans' | 'monthlyConfigs'
): Promise<void> {
  const q = query(
    collection(db, 'sharedLedgers', token, subcol),
    where('ownerId', '==', uid)
  );
  const snap = await getDocs(q);
  const refs = snap.docs.map((d) => d.ref);
  const CHUNK_SIZE = 420;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + CHUNK_SIZE)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

async function cleanupSharedLedger(uid: string, token: string): Promise<void> {
  if (!VALIDATION_LIMITS.TOKEN_PATTERN.test(token)) return;
  try {
    await deleteSubcollectionDocs(uid, token, 'entries');
    await deleteSubcollectionDocs(uid, token, 'loans');
    await deleteSubcollectionDocs(uid, token, 'monthlyConfigs');

    const metaRef = doc(db, 'sharedLedgers', token);
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists()) {
      await deleteDoc(metaRef);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (!msg.includes('not-found') && !msg.includes('permission')) {
      throw error;
    }
  }
}

function toSafeSharedEntryPayload(
  uid: string,
  token: string,
  scope: 'transactions' | 'combined',
  entry: LedgerEntry
) {
  if (entry.includeInShare === false || entry.type === 'transfer') return null;
  const safeType: CategoryType = entry.type === 'income' ? 'income' : 'expense';
  const rawAmount = Number(entry.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return null;
  }
  const amount = Math.min(Math.round(rawAmount * 100) / 100, VALIDATION_LIMITS.AMOUNT_MAX);
  const date =
    typeof entry.date === 'string' && VALIDATION_LIMITS.DATE_PATTERN.test(entry.date.trim())
      ? entry.date.trim()
      : null;
  if (!date) return null;

  const category =
    (entry.category || 'Other').trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX) || 'Other';
  const subcategory = (entry.subcategory || '').trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);
  const paymentMethod =
    (entry.paymentMethod || 'Cash').trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) ||
    'Cash';
  const description = (entry.description || '').trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const txCode = (entry.txCode || '').trim().slice(0, VALIDATION_LIMITS.CODE_MAX);
  const rawRuleId = (entry.recurringRuleId || '').trim().slice(0, 128);
  const recurringRuleId = /^[a-zA-Z0-9_-]+$/.test(rawRuleId) ? rawRuleId : '';

  return {
    ownerId: uid,
    shareToken: token,
    shareScope: scope,
    shareEnabled: true,
    txCode,
    ...(recurringRuleId ? { recurringRuleId } : {}),
    type: safeType,
    amount,
    category,
    subcategory,
    date,
    monthKey: date.slice(0, 7),
    paymentMethod,
    description,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function toSafeSharedLoanPayload(
  uid: string,
  token: string,
  scope: 'loan' | 'combined',
  loan: WaqasLoanEntry
) {
  const rawAmount = Number(loan.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) return null;
  const amount = Math.min(Math.round(rawAmount * 100) / 100, VALIDATION_LIMITS.AMOUNT_MAX);
  const date =
    typeof loan.date === 'string' && VALIDATION_LIMITS.DATE_PATTERN.test(loan.date.trim())
      ? loan.date.trim()
      : null;
  if (!date) return null;

  const entryType: LoanEntryType = loan.entryType === 'repayment' ? 'repayment' : 'lent';
  const loanCode = (loan.loanCode || 'WL-001').trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || 'WL-001';
  const purpose = (loan.purpose || 'Personal Loan').trim().slice(0, VALIDATION_LIMITS.LOAN_PURPOSE_MAX) || 'Personal Loan';
  const paymentMethod =
    (loan.paymentMethod || 'Cash').trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) || 'Cash';
  const description = (loan.description || '').trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

  return {
    ownerId: uid,
    shareToken: token,
    shareScope: scope,
    shareEnabled: true,
    loanCode,
    entryType,
    amount,
    purpose,
    date,
    paymentMethod,
    description,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function getProfileTokenForScope(profile: UserProfile, scope: ShareScope): string {
  if (scope === 'transactions') return profile.txShareToken || '';
  if (scope === 'loan') return profile.loanShareToken || '';
  return profile.shareToken || '';
}

function getProfileUpdateFieldsForScope(
  scope: ShareScope,
  enabled: boolean,
  token: string
): Record<string, unknown> {
  if (scope === 'transactions') {
    return {
      txShareEnabled: enabled,
      txShareToken: token,
      updatedAt: serverTimestamp(),
    };
  }
  if (scope === 'loan') {
    return {
      loanShareEnabled: enabled,
      loanShareToken: token,
      updatedAt: serverTimestamp(),
    };
  }
  return {
    shareEnabled: enabled,
    shareToken: token,
    updatedAt: serverTimestamp(),
  };
}

export async function enableScopedShareLink(
  uid: string,
  profile: UserProfile,
  scope: ShareScope,
  entries: LedgerEntry[],
  loans: WaqasLoanEntry[],
  monthlyConfigs: Record<string, MonthlyConfig>,
  rotate = false
): Promise<string> {
  assertCanWrite('enable share links');
  const path = `users/${uid}`;
  try {
    const existingToken = getProfileTokenForScope(profile, scope);
    if (existingToken && VALIDATION_LIMITS.TOKEN_PATTERN.test(existingToken)) {
      await cleanupSharedLedger(uid, existingToken);
    }

    const token =
      !rotate && existingToken && VALIDATION_LIMITS.TOKEN_PATTERN.test(existingToken)
        ? existingToken
        : generateSecureToken(32);

    const safeLedgerTitle =
      (profile.ledgerTitle || 'Personal Ledger')
        .trim()
        .slice(0, VALIDATION_LIMITS.LEDGER_TITLE_MAX) || 'Personal Ledger';

    const sharedMetaRef = doc(db, 'sharedLedgers', token);
    const userRef = doc(db, 'users', uid);

    await setDoc(sharedMetaRef, {
      ownerId: uid,
      scope,
      ledgerTitle: safeLedgerTitle,
      currency: DEFAULT_CURRENCY,
      enabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const CHUNK_SIZE = 400;

    if (scope === 'transactions' || scope === 'combined') {
      const validEntries = entries
        .map((entry) => ({
          id: entry.id,
          payload: toSafeSharedEntryPayload(uid, token, scope, entry),
        }))
        .filter(
          (
            item
          ): item is {
            id: string;
            payload: NonNullable<ReturnType<typeof toSafeSharedEntryPayload>>;
          } => item.payload !== null
        );

      for (let i = 0; i < validEntries.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const item of validEntries.slice(i, i + CHUNK_SIZE)) {
          batch.set(doc(db, 'sharedLedgers', token, 'entries', item.id), item.payload);
        }
        await batch.commit();
      }

      const configList = Object.values(monthlyConfigs);
      for (let i = 0; i < configList.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const cfg of configList.slice(i, i + CHUNK_SIZE)) {
          if (!VALIDATION_LIMITS.MONTH_KEY_PATTERN.test(cfg.monthKey)) continue;
          batch.set(doc(db, 'sharedLedgers', token, 'monthlyConfigs', cfg.monthKey), {
            ownerId: uid,
            shareToken: token,
            shareScope: scope,
            shareEnabled: true,
            monthKey: cfg.monthKey,
            openingBalance: Number(cfg.openingBalance) || 0,
            categoryBudgets: sanitizeBudgetsMap(cfg.categoryBudgets || {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    if (scope === 'loan' || scope === 'combined') {
      const validLoans = loans
        .map((loan) => ({
          id: loan.id,
          payload: toSafeSharedLoanPayload(uid, token, scope, loan),
        }))
        .filter(
          (
            item
          ): item is {
            id: string;
            payload: NonNullable<ReturnType<typeof toSafeSharedLoanPayload>>;
          } => item.payload !== null
        );

      for (let i = 0; i < validLoans.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const item of validLoans.slice(i, i + CHUNK_SIZE)) {
          batch.set(doc(db, 'sharedLedgers', token, 'loans', item.id), item.payload);
        }
        await batch.commit();
      }
    }

    await updateDoc(userRef, getProfileUpdateFieldsForScope(scope, true, token));

    return token;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function disableScopedShareLink(
  uid: string,
  profile: UserProfile,
  scope: ShareScope
): Promise<void> {
  assertCanWrite('disable share links');
  const path = `users/${uid}`;
  try {
    const existingToken = getProfileTokenForScope(profile, scope);
    if (existingToken && VALIDATION_LIMITS.TOKEN_PATTERN.test(existingToken)) {
      await cleanupSharedLedger(uid, existingToken);
    }
    await updateDoc(
      doc(db, 'users', uid),
      getProfileUpdateFieldsForScope(scope, false, existingToken)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Read-Only Viewer Subscriptions
// ---------------------------------------------------------------------------

export async function getSharedLedgerMeta(shareToken: string): Promise<SharedLedgerMeta | null> {
  if (!VALIDATION_LIMITS.TOKEN_PATTERN.test(shareToken)) {
    return null;
  }
  const path = `sharedLedgers/${shareToken}`;
  try {
    const snap = await getDoc(doc(db, 'sharedLedgers', shareToken));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data.enabled) return null;
    const rawScope = data.scope;
    const scope: ShareScope =
      rawScope === 'transactions' || rawScope === 'loan' || rawScope === 'combined'
        ? rawScope
        : 'combined';
    return {
      shareToken,
      ownerId: String(data.ownerId || ''),
      scope,
      ledgerTitle: String(data.ledgerTitle || 'Shared Ledger'),
      currency: DEFAULT_CURRENCY,
      enabled: Boolean(data.enabled),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeSharedEntries(
  shareToken: string,
  scope: ShareScope,
  onData: (entries: LedgerEntry[]) => void,
  onRevoked: () => void
): Unsubscribe {
  const path = `sharedLedgers/${shareToken}/entries`;
  const q = query(
    collection(db, 'sharedLedgers', shareToken, 'entries'),
    where('shareToken', '==', shareToken),
    where('shareEnabled', '==', true),
    where('shareScope', '==', scope)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: LedgerEntry[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<LedgerEntry, 'id'>;
        return {
          id: docSnap.id,
          ...data,
          txCode: data.txCode || '',
          includeInShare: true,
          subcategory: data.subcategory || '',
        };
      });
      items.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return b.id.localeCompare(a.id);
      });
      onData(items);
    },
    (error) => {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('permission') || msg.includes('insufficient')) {
        onRevoked();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeSharedLoans(
  shareToken: string,
  scope: ShareScope,
  onData: (loans: WaqasLoanEntry[]) => void,
  onRevoked: () => void
): Unsubscribe {
  const path = `sharedLedgers/${shareToken}/loans`;
  const q = query(
    collection(db, 'sharedLedgers', shareToken, 'loans'),
    where('shareToken', '==', shareToken),
    where('shareEnabled', '==', true),
    where('shareScope', '==', scope)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: WaqasLoanEntry[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<WaqasLoanEntry, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('permission') || msg.includes('insufficient')) {
        onRevoked();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeSharedMonthlyConfigs(
  shareToken: string,
  scope: ShareScope,
  onData: (configs: Record<string, MonthlyConfig>) => void
): Unsubscribe {
  const path = `sharedLedgers/${shareToken}/monthlyConfigs`;
  const q = query(
    collection(db, 'sharedLedgers', shareToken, 'monthlyConfigs'),
    where('shareToken', '==', shareToken),
    where('shareEnabled', '==', true),
    where('shareScope', '==', scope)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, MonthlyConfig> = {};
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data() as MonthlyConfig;
        map[data.monthKey || docSnap.id] = {
          ...data,
          monthKey: data.monthKey || docSnap.id,
          openingBalance: Number(data.openingBalance) || 0,
          categoryBudgets: data.categoryBudgets || {},
        };
      }
      onData(map);
    },
    () => {
      onData({});
    }
  );
}

// ---------------------------------------------------------------------------
// Financial Accounts & Live PKR Balances
// ---------------------------------------------------------------------------

export function inferAccountType(name: string): AccountType {
  const lower = name.toLowerCase();
  if (lower.includes('cash') && !lower.includes('jazz') && !lower.includes('easy')) return 'cash';
  if (
    lower.includes('jazz') ||
    lower.includes('easy') ||
    lower.includes('sada') ||
    lower.includes('naya') ||
    lower.includes('wallet') ||
    lower.includes('raast') ||
    lower.includes('upaisa')
  ) {
    return 'mobile_wallet';
  }
  if (lower.includes('bank') || lower.includes('meezan') || lower.includes('hbl') || lower.includes('ubl') || lower.includes('mcb') || lower.includes('alfalah') || lower.includes('transfer') || lower.includes('check')) {
    return 'bank';
  }
  if (lower.includes('card') || lower.includes('debit') || lower.includes('credit')) {
    return 'card';
  }
  return 'other';
}

export async function seedDefaultAccountsIfEmpty(uid: string): Promise<void> {
  assertCanWrite('seed accounts');
  const path = `users/${uid}/accounts`;
  try {
    const q = query(collection(db, 'users', uid, 'accounts'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    if (!snap.empty) return;

    const batch = writeBatch(db);
    DEFAULT_ACCOUNTS.forEach((acc, idx) => {
      const ref = doc(collection(db, 'users', uid, 'accounts'));
      batch.set(ref, {
        ownerId: uid,
        name: acc.name.slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX),
        accountType: acc.accountType,
        openingBalance: acc.openingBalance,
        sortOrder: idx,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserAccounts(
  uid: string,
  onData: (accounts: UserAccount[]) => void
): Unsubscribe {
  const path = `users/${uid}/accounts`;
  const q = query(collection(db, 'users', uid, 'accounts'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: UserAccount[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<UserAccount, 'id'>;
        return {
          id: docSnap.id,
          ...data,
          openingBalance: Number(data.openingBalance) || 0,
          sortOrder: Number(data.sortOrder) || 0,
        };
      });
      items.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function addUserAccount(
  uid: string,
  input: UserAccountInput,
  explicitId?: string
): Promise<string> {
  assertCanWrite('add accounts');
  const name = input.name.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  if (!name) {
    throw new Error('Account name cannot be empty.');
  }
  const allowedTypes: AccountType[] = ['cash', 'mobile_wallet', 'bank', 'card', 'other'];
  const accountType: AccountType = allowedTypes.includes(input.accountType)
    ? input.accountType
    : inferAccountType(name);
  const rawOpening = Number(input.openingBalance);
  const openingBalance = Number.isFinite(rawOpening)
    ? Math.max(
        -VALIDATION_LIMITS.AMOUNT_MAX,
        Math.min(VALIDATION_LIMITS.AMOUNT_MAX, Math.round(rawOpening * 100) / 100)
      )
    : 0;
  const sortOrder = Math.max(0, Math.min(10000, Math.floor(input.sortOrder ?? 0)));

  const safeId = sanitizeExplicitId(explicitId);
  const ref = safeId
    ? doc(db, 'users', uid, 'accounts', safeId)
    : doc(collection(db, 'users', uid, 'accounts'));
  const path = `users/${uid}/accounts/${ref.id}`;
  try {
    if (safeId) {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          name,
          accountType,
          openingBalance,
          sortOrder,
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      }
    }
    await setDoc(ref, {
      ownerId: uid,
      name,
      accountType,
      openingBalance,
      sortOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserAccount(
  uid: string,
  accountId: string,
  input: UserAccountInput
): Promise<void> {
  assertCanWrite('update accounts');
  const name = input.name.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  if (!name) {
    throw new Error('Account name cannot be empty.');
  }
  const allowedTypes: AccountType[] = ['cash', 'mobile_wallet', 'bank', 'card', 'other'];
  const accountType: AccountType = allowedTypes.includes(input.accountType)
    ? input.accountType
    : inferAccountType(name);
  const rawOpening = Number(input.openingBalance);
  const openingBalance = Number.isFinite(rawOpening)
    ? Math.max(
        -VALIDATION_LIMITS.AMOUNT_MAX,
        Math.min(VALIDATION_LIMITS.AMOUNT_MAX, Math.round(rawOpening * 100) / 100)
      )
    : 0;
  const sortOrder = Math.max(0, Math.min(10000, Math.floor(input.sortOrder ?? 0)));

  const path = `users/${uid}/accounts/${accountId}`;
  try {
    const ref = doc(db, 'users', uid, 'accounts', accountId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        name,
        accountType,
        openingBalance,
        sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }
    await updateDoc(ref, {
      name,
      accountType,
      openingBalance,
      sortOrder,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserAccount(uid: string, accountId: string): Promise<void> {
  assertCanWrite('delete accounts');
  const path = `users/${uid}/accounts/${accountId}`;
  try {
    const ref = doc(db, 'users', uid, 'accounts', accountId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function computeAccountSummaries(
  accounts: UserAccount[],
  entries: LedgerEntry[],
  loans: WaqasLoanEntry[],
  timeRange: FlowTimeRange = 'all_time'
): {
  items: AccountSummary[];
  totalBalance: number;
  totalOpeningBalance: number;
  totalInflow: number;
  totalOutflow: number;
} {
  const byKey = new Map<string, AccountSummary>();
  const periodByKey = new Map<
    string,
    {
      income: number;
      expense: number;
      transferIn: number;
      transferOut: number;
      loanInflow: number;
      loanOutflow: number;
    }
  >();

  const getPeriodSlot = (key: string) => {
    let p = periodByKey.get(key);
    if (!p) {
      p = {
        income: 0,
        expense: 0,
        transferIn: 0,
        transferOut: 0,
        loanInflow: 0,
        loanOutflow: 0,
      };
      periodByKey.set(key, p);
    }
    return p;
  };

  for (const acc of accounts) {
    const key = acc.name.trim().toLowerCase();
    if (!key || isNonAccountPaymentMethod(acc.name)) continue;
    const opening = Number(acc.openingBalance) || 0;
    const existing = byKey.get(key);
    if (existing) {
      existing.openingBalance += opening;
      existing.currentBalance += opening;
      continue;
    }
    byKey.set(key, {
      id: acc.id,
      name: acc.name.trim(),
      accountType: acc.accountType,
      openingBalance: opening,
      totalIncome: 0,
      totalExpense: 0,
      totalTransferIn: 0,
      totalTransferOut: 0,
      totalLoanInflow: 0,
      totalLoanOutflow: 0,
      periodInflow: 0,
      periodOutflow: 0,
      currentBalance: opening,
      transactionCount: 0,
      loanCount: 0,
      isSaved: true,
    });
  }

  const ensureSlot = (rawMethod: string): AccountSummary | null => {
    const clean = (rawMethod || '').trim();
    if (!clean) return null;
    const key = clean.toLowerCase();
    if (isNonAccountPaymentMethod(clean)) {
      return null;
    }
    const existing = byKey.get(key);
    if (existing) return existing;
    const created: AccountSummary = {
      id: null,
      name: clean,
      accountType: inferAccountType(clean),
      openingBalance: 0,
      totalIncome: 0,
      totalExpense: 0,
      totalTransferIn: 0,
      totalTransferOut: 0,
      totalLoanInflow: 0,
      totalLoanOutflow: 0,
      periodInflow: 0,
      periodOutflow: 0,
      currentBalance: 0,
      transactionCount: 0,
      loanCount: 0,
      isSaved: false,
    };
    byKey.set(key, created);
    return created;
  };

  for (const entry of entries) {
    const inPeriod = isDateInFlowTimeRange(entry.date, timeRange);
    if (entry.type === 'transfer') {
      const fromSlot = ensureSlot(entry.paymentMethod);
      if (fromSlot) {
        fromSlot.transactionCount += 1;
        fromSlot.totalTransferOut = (fromSlot.totalTransferOut || 0) + entry.amount;
        if (inPeriod) {
          getPeriodSlot(fromSlot.name.trim().toLowerCase()).transferOut += entry.amount;
        }
      }
      const toSlot = ensureSlot(entry.transferToAccount || '');
      if (toSlot) {
        toSlot.transactionCount += 1;
        toSlot.totalTransferIn = (toSlot.totalTransferIn || 0) + entry.amount;
        if (inPeriod) {
          getPeriodSlot(toSlot.name.trim().toLowerCase()).transferIn += entry.amount;
        }
      }
      continue;
    }
    const slot = ensureSlot(entry.paymentMethod);
    if (!slot) continue;
    const slotKey = slot.name.trim().toLowerCase();
    slot.transactionCount += 1;
    if (entry.type === 'income') {
      slot.totalIncome += entry.amount;
      if (inPeriod) {
        getPeriodSlot(slotKey).income += entry.amount;
      }
    } else {
      slot.totalExpense += entry.amount;
      if (inPeriod) {
        getPeriodSlot(slotKey).expense += entry.amount;
      }
    }
  }

  for (const loan of loans) {
    const slot = ensureSlot(loan.paymentMethod);
    if (!slot) continue;
    const slotKey = slot.name.trim().toLowerCase();
    const inPeriod = isDateInFlowTimeRange(loan.date, timeRange);
    slot.loanCount += 1;
    if (loan.entryType === 'repayment') {
      slot.totalLoanInflow += loan.amount;
      if (inPeriod) {
        getPeriodSlot(slotKey).loanInflow += loan.amount;
      }
    } else {
      slot.totalLoanOutflow += loan.amount;
      if (inPeriod) {
        getPeriodSlot(slotKey).loanOutflow += loan.amount;
      }
    }
  }

  let totalBalance = 0;
  let totalOpeningBalance = 0;
  let totalInflow = 0;
  let totalOutflow = 0;

  const items = Array.from(byKey.values()).map((slot) => {
    const slotKey = slot.name.trim().toLowerCase();
    const transferIn = slot.totalTransferIn || 0;
    const transferOut = slot.totalTransferOut || 0;
    const allTimeInflow = slot.totalIncome + transferIn + slot.totalLoanInflow;
    const allTimeOutflow = slot.totalExpense + transferOut + slot.totalLoanOutflow;
    const currentBalance =
      Math.round((slot.openingBalance + allTimeInflow - allTimeOutflow) * 100) / 100;

    const p = periodByKey.get(slotKey);
    const pIncome = p?.income || 0;
    const pExpense = p?.expense || 0;
    const pTransferIn = p?.transferIn || 0;
    const pTransferOut = p?.transferOut || 0;
    const pLoanIn = p?.loanInflow || 0;
    const pLoanOut = p?.loanOutflow || 0;

    totalBalance += currentBalance;
    totalOpeningBalance += slot.openingBalance;
    // Exclude transfers from global Inflow / Outflow totals
    totalInflow += pIncome + pLoanIn;
    totalOutflow += pExpense + pLoanOut;

    return {
      ...slot,
      openingBalance: Math.round(slot.openingBalance * 100) / 100,
      totalIncome: Math.round(slot.totalIncome * 100) / 100,
      totalExpense: Math.round(slot.totalExpense * 100) / 100,
      totalTransferIn: Math.round(transferIn * 100) / 100,
      totalTransferOut: Math.round(transferOut * 100) / 100,
      totalLoanInflow: Math.round(slot.totalLoanInflow * 100) / 100,
      totalLoanOutflow: Math.round(slot.totalLoanOutflow * 100) / 100,
      periodInflow: Math.round((pIncome + pTransferIn + pLoanIn) * 100) / 100,
      periodOutflow: Math.round((pExpense + pTransferOut + pLoanOut) * 100) / 100,
      currentBalance,
    };
  });

  // Always pin Cash first while preserving the existing order of all other accounts
  items.sort((a, b) => {
    const aCash = a.name.trim().toLowerCase() === 'cash';
    const bCash = b.name.trim().toLowerCase() === 'cash';
    if (aCash && !bCash) return -1;
    if (!aCash && bCash) return 1;
    return 0;
  });

  return {
    items,
    totalBalance: Math.round(totalBalance * 100) / 100,
    totalOpeningBalance: Math.round(totalOpeningBalance * 100) / 100,
    totalInflow: Math.round(totalInflow * 100) / 100,
    totalOutflow: Math.round(totalOutflow * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Excel Workbook Batch Import
// ---------------------------------------------------------------------------

export interface ImportWorkbookBatchParams {
  uid: string;
  profile: UserProfile | null;
  entriesToImport: EntryInput[];
  loansToImport: WaqasLoanInput[];
  entryDateUpdates?: Array<{ id: string; date: string }>;
  loanDateUpdates?: Array<{ id: string; date: string }>;
  accountsToUpsert: UserAccountInput[];
  additionalCategories?: Array<{ type: CategoryType; category: string; subcategory: string }>;
  existingEntries: LedgerEntry[];
  existingLoans: WaqasLoanEntry[];
  existingAccounts: UserAccount[];
  existingCategories: UserCategory[];
  targetMonthKey?: string;
  importedOpeningBalance?: number | null;
  importedCategoryBudgets?: Record<string, number> | null;
  updateExistingAccountBalances?: boolean;
  existingMonthConfig?: MonthlyConfig | null;
}

export async function importWorkbookBatch({
  uid,
  profile,
  entriesToImport,
  loansToImport,
  entryDateUpdates = [],
  loanDateUpdates = [],
  accountsToUpsert,
  additionalCategories = [],
  existingEntries,
  existingLoans,
  existingAccounts,
  existingCategories,
  targetMonthKey,
  importedOpeningBalance,
  importedCategoryBudgets,
  updateExistingAccountBalances = false,
  existingMonthConfig,
}: ImportWorkbookBatchParams): Promise<{
  importedEntries: number;
  importedLoans: number;
  restoredEntryDates: number;
  restoredLoanDates: number;
  upsertedAccounts: number;
  updatedCategories: number;
}> {
  assertCanWrite('import Excel workbooks');
  const path = `users/${uid}`;
  const CHUNK_SIZE = 150;

  try {
    const shareTargets = getActiveShareTargets(profile);
    const txCodes = existingEntries.map((e) => e.txCode);
    const loanCodes = existingLoans.map((l) => l.loanCode);

    type PendingWrite = {
      apply: (batch: ReturnType<typeof writeBatch>) => void;
    };
    const operations: PendingWrite[] = [];

    // 0. Validate and queue in-place date restorations (no duplicates created)
    const entryById = new Map(existingEntries.map((e) => [e.id, e]));
    const loanById = new Map(existingLoans.map((l) => [l.id, l]));

    const dedupEntryUpdates = new Map<string, string>();
    for (const upd of entryDateUpdates) {
      const cleanDate = upd.date.trim();
      if (!VALIDATION_LIMITS.DATE_PATTERN.test(cleanDate)) {
        throw new Error(`Invalid restored transaction date "${upd.date}". Expected YYYY-MM-DD.`);
      }
      const existing = entryById.get(upd.id);
      if (existing && existing.date !== cleanDate) {
        dedupEntryUpdates.set(upd.id, cleanDate);
      }
    }

    const dedupLoanUpdates = new Map<string, string>();
    for (const upd of loanDateUpdates) {
      const cleanDate = upd.date.trim();
      if (!VALIDATION_LIMITS.DATE_PATTERN.test(cleanDate)) {
        throw new Error(`Invalid restored loan date "${upd.date}". Expected YYYY-MM-DD.`);
      }
      const existing = loanById.get(upd.id);
      if (existing && existing.date !== cleanDate) {
        dedupLoanUpdates.set(upd.id, cleanDate);
      }
    }

    const sharedEntryIdsByToken = new Map<string, Set<string>>();
    if (dedupEntryUpdates.size > 0) {
      for (const target of shareTargets) {
        if (target.scope === 'transactions' || target.scope === 'combined') {
          const snap = await getDocs(
            query(collection(db, 'sharedLedgers', target.token, 'entries'), where('ownerId', '==', uid))
          );
          sharedEntryIdsByToken.set(target.token, new Set(snap.docs.map((d) => d.id)));
        }
      }
    }

    const sharedLoanIdsByToken = new Map<string, Set<string>>();
    if (dedupLoanUpdates.size > 0) {
      for (const target of shareTargets) {
        if (target.scope === 'loan' || target.scope === 'combined') {
          const snap = await getDocs(
            query(collection(db, 'sharedLedgers', target.token, 'loans'), where('ownerId', '==', uid))
          );
          sharedLoanIdsByToken.set(target.token, new Set(snap.docs.map((d) => d.id)));
        }
      }
    }

    for (const [entryId, restoredDate] of dedupEntryUpdates.entries()) {
      const restoredMonthKey = restoredDate.slice(0, 7);
      const entryRef = doc(db, 'users', uid, 'entries', entryId);
      operations.push({
        apply: (batch) => {
          batch.update(entryRef, {
            date: restoredDate,
            monthKey: restoredMonthKey,
            updatedAt: serverTimestamp(),
          });
          for (const target of shareTargets) {
            if (sharedEntryIdsByToken.get(target.token)?.has(entryId)) {
              batch.update(doc(db, 'sharedLedgers', target.token, 'entries', entryId), {
                date: restoredDate,
                monthKey: restoredMonthKey,
                updatedAt: serverTimestamp(),
              });
            }
          }
        },
      });
    }

    for (const [loanId, restoredDate] of dedupLoanUpdates.entries()) {
      const loanRef = doc(db, 'users', uid, 'waqasLoans', loanId);
      operations.push({
        apply: (batch) => {
          batch.update(loanRef, {
            date: restoredDate,
            updatedAt: serverTimestamp(),
          });
          for (const target of shareTargets) {
            if (sharedLoanIdsByToken.get(target.token)?.has(loanId)) {
              batch.update(doc(db, 'sharedLedgers', target.token, 'loans', loanId), {
                date: restoredDate,
                updatedAt: serverTimestamp(),
              });
            }
          }
        },
      });
    }

    // 1. Transactions
    for (const rawEntry of entriesToImport) {
      const normalized = validateAndNormalizeEntryInput(rawEntry);
      const txCode = normalized.txCode || generateNextCode('TX', txCodes);
      txCodes.push(txCode);
      const entryRef = doc(collection(db, 'users', uid, 'entries'));
      const entryId = entryRef.id;

      operations.push({
        apply: (batch) => {
          batch.set(entryRef, {
            ownerId: uid,
            txCode,
            includeInShare: normalized.includeInShare,
            type: normalized.type,
            amount: normalized.amount,
            category: normalized.category,
            subcategory: normalized.subcategory,
            date: normalized.date,
            monthKey: normalized.monthKey,
            paymentMethod: normalized.paymentMethod,
            ...(normalized.type === 'transfer' && normalized.transferToAccount
              ? { transferToAccount: normalized.transferToAccount }
              : {}),
            description: normalized.description,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (normalized.includeInShare && normalized.type !== 'transfer') {
            for (const target of shareTargets) {
              if (target.scope === 'transactions' || target.scope === 'combined') {
                batch.set(doc(db, 'sharedLedgers', target.token, 'entries', entryId), {
                  ownerId: uid,
                  shareToken: target.token,
                  shareScope: target.scope,
                  shareEnabled: true,
                  txCode,
                  type: normalized.type,
                  amount: normalized.amount,
                  category: normalized.category,
                  subcategory: normalized.subcategory,
                  date: normalized.date,
                  monthKey: normalized.monthKey,
                  paymentMethod: normalized.paymentMethod,
                  description: normalized.description,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
        },
      });
    }

    // 2. Waqas Loan Entries
    for (const rawLoan of loansToImport) {
      const fallbackCode = generateNextCode('WL', loanCodes);
      const normalized = validateAndNormalizeLoanInput(rawLoan, fallbackCode);
      loanCodes.push(normalized.loanCode);
      const loanRef = doc(collection(db, 'users', uid, 'waqasLoans'));
      const loanId = loanRef.id;

      operations.push({
        apply: (batch) => {
          batch.set(loanRef, {
            ownerId: uid,
            loanCode: normalized.loanCode,
            entryType: normalized.entryType,
            amount: normalized.amount,
            purpose: normalized.purpose,
            date: normalized.date,
            paymentMethod: normalized.paymentMethod,
            description: normalized.description,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          for (const target of shareTargets) {
            if (target.scope === 'loan' || target.scope === 'combined') {
              batch.set(doc(db, 'sharedLedgers', target.token, 'loans', loanId), {
                ownerId: uid,
                shareToken: target.token,
                shareScope: target.scope,
                shareEnabled: true,
                loanCode: normalized.loanCode,
                entryType: normalized.entryType,
                amount: normalized.amount,
                purpose: normalized.purpose,
                date: normalized.date,
                paymentMethod: normalized.paymentMethod,
                description: normalized.description,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
        },
      });
    }

    // 3. Accounts (create new or update opening balance if specified explicitly)
    const accountByKey = new Map(
      existingAccounts.map((a) => [a.name.trim().toLowerCase(), a])
    );
    let nextAccOrder =
      existingAccounts.reduce((m, a) => Math.max(m, a.sortOrder || 0), 0) + 1;
    let upsertedAccounts = 0;

    for (const acc of accountsToUpsert) {
      const cleanName = acc.name.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const existingAcc = accountByKey.get(key);
      const safeOpening = Number.isFinite(Number(acc.openingBalance))
        ? Math.max(
            -VALIDATION_LIMITS.AMOUNT_MAX,
            Math.min(
              VALIDATION_LIMITS.AMOUNT_MAX,
              Math.round(Number(acc.openingBalance) * 100) / 100
            )
          )
        : 0;

      if (!existingAcc) {
        const ref = doc(collection(db, 'users', uid, 'accounts'));
        const sortOrder = nextAccOrder++;
        const accType = acc.accountType || inferAccountType(cleanName);
        accountByKey.set(key, {
          id: ref.id,
          ownerId: uid,
          name: cleanName,
          accountType: accType,
          openingBalance: safeOpening,
          sortOrder,
        });
        operations.push({
          apply: (batch) => {
            batch.set(ref, {
              ownerId: uid,
              name: cleanName,
              accountType: accType,
              openingBalance: safeOpening,
              sortOrder,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          },
        });
        upsertedAccounts += 1;
      } else if (
        (updateExistingAccountBalances && safeOpening !== existingAcc.openingBalance) ||
        (acc.openingBalance !== 0 && existingAcc.openingBalance === 0)
      ) {
        const ref = doc(db, 'users', uid, 'accounts', existingAcc.id);
        operations.push({
          apply: (batch) => {
            batch.update(ref, {
              openingBalance: safeOpening,
              updatedAt: serverTimestamp(),
            });
          },
        });
        upsertedAccounts += 1;
      }
    }

    // 4. Categories & Subcategories discovered in imported entries
    const catByKey = new Map<string, { id: string | null; name: string; type: CategoryType; subcategories: string[]; sortOrder: number }>();
    for (const c of existingCategories) {
      catByKey.set(`${c.type}::${c.name.trim().toLowerCase()}`, {
        id: c.id,
        name: c.name,
        type: c.type,
        subcategories: [...(c.subcategories || [])],
        sortOrder: c.sortOrder ?? 0,
      });
    }
    let nextCatOrder =
      existingCategories.reduce((m, c) => Math.max(m, c.sortOrder || 0), 0) + 1;

    const dirtyCatKeys = new Set<string>();
    const combinedDiscoveredCats = [
      ...entriesToImport
        .filter((e) => e.type !== 'transfer')
        .map((e) => ({
          type: (e.type === 'income' ? 'income' : 'expense') as CategoryType,
          category: e.category,
          subcategory: e.subcategory || '',
        })),
      ...additionalCategories,
    ];
    for (const e of combinedDiscoveredCats) {
      const catName = e.category.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
      if (!catName) continue;
      const type: CategoryType = e.type === 'income' ? 'income' : 'expense';
      const key = `${type}::${catName.toLowerCase()}`;
      const subName = (e.subcategory || '').trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);

      let slot = catByKey.get(key);
      if (!slot) {
        slot = {
          id: null,
          name: catName,
          type,
          subcategories: subName ? [subName] : [],
          sortOrder: nextCatOrder++,
        };
        catByKey.set(key, slot);
        dirtyCatKeys.add(key);
      } else if (
        subName &&
        !slot.subcategories.some((s) => s.trim().toLowerCase() === subName.toLowerCase()) &&
        slot.subcategories.length < VALIDATION_LIMITS.MAX_SUBCATEGORIES
      ) {
        slot.subcategories.push(subName);
        dirtyCatKeys.add(key);
      }
    }

    let updatedCategories = 0;
    for (const key of dirtyCatKeys) {
      const slot = catByKey.get(key);
      if (!slot) continue;
      updatedCategories += 1;
      if (slot.id) {
        const ref = doc(db, 'users', uid, 'categories', slot.id);
        operations.push({
          apply: (batch) => {
            batch.update(ref, {
              subcategories: sanitizeSubcategories(slot.subcategories),
              updatedAt: serverTimestamp(),
            });
          },
        });
      } else {
        const ref = doc(collection(db, 'users', uid, 'categories'));
        operations.push({
          apply: (batch) => {
            batch.set(ref, {
              ownerId: uid,
              name: slot.name,
              type: slot.type,
              subcategories: sanitizeSubcategories(slot.subcategories),
              sortOrder: slot.sortOrder,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          },
        });
      }
    }

    // 5. Commit chunked batches
    for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const op of operations.slice(i, i + CHUNK_SIZE)) {
        op.apply(batch);
      }
      await batch.commit();
    }

    // 6. Optional Monthly Opening Balance & Category Budgets from Summary / Budget sheets
    const hasImportedOpening =
      importedOpeningBalance !== null &&
      importedOpeningBalance !== undefined &&
      Number.isFinite(importedOpeningBalance);
    const hasImportedBudgets =
      importedCategoryBudgets !== null &&
      importedCategoryBudgets !== undefined &&
      Object.keys(importedCategoryBudgets).length > 0;

    if (
      targetMonthKey &&
      VALIDATION_LIMITS.MONTH_KEY_PATTERN.test(targetMonthKey) &&
      (hasImportedOpening || hasImportedBudgets)
    ) {
      const nextOpening = hasImportedOpening
        ? (importedOpeningBalance as number)
        : existingMonthConfig?.openingBalance || 0;
      const nextBudgets = hasImportedBudgets
        ? { ...(existingMonthConfig?.categoryBudgets || {}), ...importedCategoryBudgets }
        : existingMonthConfig?.categoryBudgets || {};
      await saveMonthlyConfig(
        uid,
        profile,
        targetMonthKey,
        nextOpening,
        nextBudgets
      );
    }

    return {
      importedEntries: entriesToImport.length,
      importedLoans: loansToImport.length,
      restoredEntryDates: dedupEntryUpdates.size,
      restoredLoanDates: dedupLoanUpdates.size,
      upsertedAccounts,
      updatedCategories,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Recurring Transactions & Financial Forecasting
// ---------------------------------------------------------------------------

export function buildDeterministicRecurringEntryId(ruleId: string, occurrenceDate: string): string {
  return `rec_${ruleId}_${occurrenceDate}`;
}

export function parseRecurringEntryId(entryId: string): { ruleId: string; date: string } | null {
  const match = /^rec_([a-zA-Z0-9_-]+)_([0-9]{4}-[0-9]{2}-[0-9]{2})$/.exec(entryId);
  if (!match) return null;
  return { ruleId: match[1], date: match[2] };
}

export function validateAndNormalizeRecurringInput(
  input: RecurringRuleInput
): RecurringRuleInput {
  const title = input.title.trim().slice(0, VALIDATION_LIMITS.RECURRING_TITLE_MAX);
  if (title.length < VALIDATION_LIMITS.RECURRING_TITLE_MIN) {
    throw new Error('Please enter a title for this recurring schedule.');
  }

  const type: CategoryType = input.type === 'income' ? 'income' : 'expense';
  const rawAmount = Number(input.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
    throw new Error(
      `Amount must be greater than 0 and at most Rs. ${VALIDATION_LIMITS.AMOUNT_MAX.toLocaleString()}.`
    );
  }
  const amount = Math.round(rawAmount * 100) / 100;
  if (amount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }

  const category = input.category.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
  if (category.length < VALIDATION_LIMITS.CATEGORY_MIN) {
    throw new Error('Please choose or enter a category.');
  }

  const subcategory = (input.subcategory || '').trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);
  const paymentMethod = input.paymentMethod.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  if (paymentMethod.length < VALIDATION_LIMITS.PAYMENT_METHOD_MIN) {
    throw new Error('Please select a payment method.');
  }

  const description = (input.description || '').trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const frequency: RecurringFrequency =
    input.frequency === 'daily' || input.frequency === 'weekly' || input.frequency === 'monthly'
      ? input.frequency
      : 'monthly';

  const rawInterval = Math.floor(Number(input.interval) || 1);
  const interval = Math.max(
    VALIDATION_LIMITS.MIN_INTERVAL,
    Math.min(VALIDATION_LIMITS.MAX_INTERVAL, rawInterval)
  );

  const startDate = input.startDate.trim();
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(startDate)) {
    throw new Error('Start date must use YYYY-MM-DD format.');
  }

  const endDate = (input.endDate || '').trim();
  if (endDate && !VALIDATION_LIMITS.DATE_PATTERN.test(endDate)) {
    throw new Error('End date must use YYYY-MM-DD format.');
  }
  if (endDate && endDate < startDate) {
    throw new Error('End date cannot be earlier than start date.');
  }

  const rawForecast = Math.floor(Number(input.forecastMonths) || 6);
  const forecastMonths = Math.max(
    VALIDATION_LIMITS.MIN_FORECAST_MONTHS,
    Math.min(VALIDATION_LIMITS.MAX_FORECAST_MONTHS, rawForecast)
  );

  return {
    title,
    type,
    amount,
    category,
    subcategory,
    paymentMethod,
    description,
    frequency,
    interval,
    startDate,
    endDate,
    forecastMonths,
    includeInShare: input.includeInShare !== false,
    active: input.active !== false,
  };
}

export function generateOccurrenceDatesForRule(
  rule: Pick<RecurringRule, 'frequency' | 'interval' | 'startDate' | 'endDate'>,
  horizonEndDate: string,
  maxCount = 450
): string[] {
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(rule.startDate)) return [];
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(horizonEndDate)) return [];

  const interval = Math.max(1, Math.min(365, Math.floor(rule.interval || 1)));
  const effectiveEnd =
    rule.endDate && VALIDATION_LIMITS.DATE_PATTERN.test(rule.endDate) && rule.endDate < horizonEndDate
      ? rule.endDate
      : horizonEndDate;

  if (rule.startDate > effectiveEnd) return [];

  const dates: string[] = [];
  for (let step = 0; step < maxCount; step += 1) {
    let nextDate: string;
    if (rule.frequency === 'daily') {
      nextDate = addDaysISO(rule.startDate, step * interval);
    } else if (rule.frequency === 'weekly') {
      nextDate = addDaysISO(rule.startDate, step * interval * 7);
    } else {
      nextDate = addMonthsClampedISO(rule.startDate, step * interval);
    }
    if (nextDate > effectiveEnd) break;
    dates.push(nextDate);
  }
  return dates;
}

export function getRuleHorizonEndDate(
  rule: Pick<RecurringRule, 'forecastMonths'>,
  targetMonthKey?: string
): string {
  const currentMonth = getCurrentMonthKey();
  const maxAllowedFutureMonth = shiftMonthKey(currentMonth, VALIDATION_LIMITS.MAX_FORECAST_MONTHS);
  const ruleHorizonMonth = shiftMonthKey(
    currentMonth,
    Math.max(0, Math.min(VALIDATION_LIMITS.MAX_FORECAST_MONTHS - 1, (rule.forecastMonths || 6) - 1))
  );
  let effectiveMonth = ruleHorizonMonth;
  if (
    targetMonthKey &&
    VALIDATION_LIMITS.MONTH_KEY_PATTERN.test(targetMonthKey) &&
    targetMonthKey > effectiveMonth
  ) {
    effectiveMonth = targetMonthKey <= maxAllowedFutureMonth ? targetMonthKey : maxAllowedFutureMonth;
  }
  return getMonthEndISO(effectiveMonth);
}

export function computeRecurringMonthlyEquivalent(rule: RecurringRule): number {
  const interval = Math.max(1, rule.interval || 1);
  if (rule.frequency === 'daily') {
    return (rule.amount * 30) / interval;
  }
  if (rule.frequency === 'weekly') {
    return (rule.amount * 4.3333) / interval;
  }
  return rule.amount / interval;
}

export function subscribeRecurringRules(
  uid: string,
  onData: (rules: RecurringRule[]) => void
): Unsubscribe {
  const path = `users/${uid}/recurringRules`;
  const q = query(collection(db, 'users', uid, 'recurringRules'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: RecurringRule[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<RecurringRule, 'id'>;
        return {
          id: docSnap.id,
          ...data,
          subcategory: data.subcategory || '',
          description: data.description || '',
          endDate: data.endDate || '',
          interval: Number(data.interval) || 1,
          forecastMonths: Number(data.forecastMonths) || 6,
          includeInShare: data.includeInShare !== false,
          active: data.active !== false,
          skippedDates: Array.isArray(data.skippedDates) ? data.skippedDates : [],
        };
      });
      items.sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return a.title.localeCompare(b.title);
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

const recurringOpQueues = new Map<string, Promise<unknown>>();

function withRecurringLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const previous = recurringOpQueues.get(uid) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const marker = next.catch(() => undefined);
  recurringOpQueues.set(uid, marker);
  marker.finally(() => {
    if (recurringOpQueues.get(uid) === marker) {
      recurringOpQueues.delete(uid);
    }
  });
  return next;
}

async function syncRecurringRulesHorizonUnlocked(
  uid: string,
  profile: UserProfile | null,
  rules: RecurringRule[],
  existingEntries: LedgerEntry[],
  targetMonthKey?: string
): Promise<number> {
  const activeRules = rules.filter((r) => r.active);
  if (activeRules.length === 0) return 0;

  const path = `users/${uid}/entries`;
  try {
    // Query live Firestore entry IDs so concurrent or stale React state never triggers a duplicate batch.set
    const liveEntriesSnap = await getDocs(
      query(collection(db, 'users', uid, 'entries'), where('ownerId', '==', uid))
    );
    const existingIds = new Set<string>(existingEntries.map((e) => e.id));
    const txCodes: Array<string | undefined> = existingEntries.map((e) => e.txCode);
    for (const docSnap of liveEntriesSnap.docs) {
      existingIds.add(docSnap.id);
      const data = docSnap.data() as Partial<LedgerEntry>;
      if (data.txCode) txCodes.push(data.txCode);
    }

    const shareTargets = getActiveShareTargets(profile).filter(
      (t) => t.scope === 'transactions' || t.scope === 'combined'
    );
    const sharedExistsByToken = new Map<string, Set<string>>();
    for (const t of shareTargets) {
      const sharedSnap = await getDocs(
        query(collection(db, 'sharedLedgers', t.token, 'entries'), where('ownerId', '==', uid))
      );
      sharedExistsByToken.set(t.token, new Set(sharedSnap.docs.map((d) => d.id)));
    }

    type PendingOp = (batch: ReturnType<typeof writeBatch>) => void;
    const ops: PendingOp[] = [];
    let generatedCount = 0;

    for (const rule of activeRules) {
      const horizonEnd = getRuleHorizonEndDate(rule, targetMonthKey);
      const skippedSet = new Set(rule.skippedDates || []);
      const dates = generateOccurrenceDatesForRule(rule, horizonEnd);

      for (const occDate of dates) {
        if (skippedSet.has(occDate)) continue;
        const entryId = buildDeterministicRecurringEntryId(rule.id, occDate);
        if (existingIds.has(entryId)) continue;

        existingIds.add(entryId);
        const txCode = generateNextCode('TX', txCodes);
        txCodes.push(txCode);
        const monthKey = occDate.slice(0, 7);
        const desc = (rule.description || rule.title)
          .trim()
          .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
        const sub = (rule.subcategory || '').trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);

        ops.push((batch) => {
          batch.set(doc(db, 'users', uid, 'entries', entryId), {
            ownerId: uid,
            txCode,
            includeInShare: rule.includeInShare,
            recurringRuleId: rule.id,
            type: rule.type,
            amount: rule.amount,
            category: rule.category,
            subcategory: sub,
            date: occDate,
            monthKey,
            paymentMethod: rule.paymentMethod,
            description: desc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (rule.includeInShare) {
            for (const t of shareTargets) {
              const sharedRef = doc(db, 'sharedLedgers', t.token, 'entries', entryId);
              if (sharedExistsByToken.get(t.token)?.has(entryId)) {
                batch.update(sharedRef, {
                  txCode,
                  recurringRuleId: rule.id,
                  type: rule.type,
                  amount: rule.amount,
                  category: rule.category,
                  subcategory: sub,
                  date: occDate,
                  monthKey,
                  paymentMethod: rule.paymentMethod,
                  description: desc,
                  shareEnabled: true,
                  shareScope: t.scope,
                  updatedAt: serverTimestamp(),
                });
              } else {
                batch.set(sharedRef, {
                  ownerId: uid,
                  shareToken: t.token,
                  shareScope: t.scope,
                  shareEnabled: true,
                  txCode,
                  recurringRuleId: rule.id,
                  type: rule.type,
                  amount: rule.amount,
                  category: rule.category,
                  subcategory: sub,
                  date: occDate,
                  monthKey,
                  paymentMethod: rule.paymentMethod,
                  description: desc,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
        });
        generatedCount += 1;
      }
    }

    if (ops.length === 0) return 0;

    const CHUNK_SIZE = 320;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const applyOp of ops.slice(i, i + CHUNK_SIZE)) {
        applyOp(batch);
      }
      await batch.commit();
    }
    return generatedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncRecurringRulesHorizon(
  uid: string,
  profile: UserProfile | null,
  rules: RecurringRule[],
  existingEntries: LedgerEntry[],
  targetMonthKey?: string
): Promise<number> {
  assertCanWrite('sync recurring schedules');
  return withRecurringLock(uid, () =>
    syncRecurringRulesHorizonUnlocked(uid, profile, rules, existingEntries, targetMonthKey)
  );
}

export async function addRecurringRule(
  uid: string,
  profile: UserProfile | null,
  input: RecurringRuleInput,
  existingEntries: LedgerEntry[] = [],
  targetMonthKey?: string,
  explicitId?: string
): Promise<{ ruleId: string; generatedCount: number }> {
  assertCanWrite('add recurring schedules');
  return withRecurringLock(uid, async () => {
    const normalized = validateAndNormalizeRecurringInput(input);
    const safeId = sanitizeExplicitId(explicitId);
    const ruleRef = safeId
      ? doc(db, 'users', uid, 'recurringRules', safeId)
      : doc(collection(db, 'users', uid, 'recurringRules'));
    const ruleId = ruleRef.id;
    const path = `users/${uid}/recurringRules/${ruleId}`;

    try {
      const existingSnap = safeId ? await getDoc(ruleRef) : null;
      if (existingSnap && existingSnap.exists()) {
        const existingData = existingSnap.data() as RecurringRule;
        await updateDoc(ruleRef, {
          ...normalized,
          skippedDates: Array.isArray(existingData.skippedDates) ? existingData.skippedDates : [],
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ruleRef, {
          ownerId: uid,
          ...normalized,
          skippedDates: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      let generatedCount = 0;
      if (normalized.active) {
        const createdRule: RecurringRule = {
          id: ruleId,
          ownerId: uid,
          ...normalized,
          skippedDates:
            existingSnap && existingSnap.exists() && Array.isArray(existingSnap.data().skippedDates)
              ? (existingSnap.data().skippedDates as string[])
              : [],
        };
        generatedCount = await syncRecurringRulesHorizonUnlocked(
          uid,
          profile,
          [createdRule],
          existingEntries,
          targetMonthKey
        );
      }
      return { ruleId, generatedCount };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  });
}

export async function updateRecurringRule(
  uid: string,
  profile: UserProfile | null,
  ruleId: string,
  existingRule: RecurringRule,
  input: RecurringRuleInput,
  existingEntries: LedgerEntry[] = [],
  targetMonthKey?: string
): Promise<{ generatedCount: number; updatedCount: number; removedCount: number }> {
  assertCanWrite('update recurring schedules');
  return withRecurringLock(uid, async () => {
    const normalized = validateAndNormalizeRecurringInput(input);
    const ruleRef = doc(db, 'users', uid, 'recurringRules', ruleId);
    const path = `users/${uid}/recurringRules/${ruleId}`;

    try {
      const ruleSnap = await getDoc(ruleRef);
      if (ruleSnap.exists()) {
        await updateDoc(ruleRef, {
          ...normalized,
          skippedDates: existingRule.skippedDates || [],
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ruleRef, {
          ownerId: uid,
          ...normalized,
          skippedDates: existingRule.skippedDates || [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const liveEntriesSnap = await getDocs(
        query(collection(db, 'users', uid, 'entries'), where('ownerId', '==', uid))
      );
      const liveEntryMap = new Map<string, LedgerEntry>();
      for (const docSnap of liveEntriesSnap.docs) {
        const data = docSnap.data() as Omit<LedgerEntry, 'id'>;
        liveEntryMap.set(docSnap.id, {
          id: docSnap.id,
          ...data,
          txCode: data.txCode || '',
          includeInShare: data.includeInShare !== false,
          subcategory: data.subcategory || '',
        });
      }
      const allLiveEntries = Array.from(liveEntryMap.values());
      void existingEntries;

      const today = getTodayISO();
      const horizonEnd = getRuleHorizonEndDate(normalized, targetMonthKey);
      const skippedSet = new Set(existingRule.skippedDates || []);
      const desiredDates = normalized.active
        ? new Set(
            generateOccurrenceDatesForRule(normalized, horizonEnd).filter((d) => !skippedSet.has(d))
          )
        : new Set<string>();

      const linkedEntries = allLiveEntries.filter(
        (e) => e.recurringRuleId === ruleId || e.id.startsWith(`rec_${ruleId}_`)
      );
      const existingById = new Map(linkedEntries.map((e) => [e.id, e]));
      const shareTargets = getActiveShareTargets(profile).filter(
        (t) => t.scope === 'transactions' || t.scope === 'combined'
      );
      const sharedExistsByToken = new Map<string, Set<string>>();
      for (const t of shareTargets) {
        const sharedSnap = await getDocs(
          query(collection(db, 'sharedLedgers', t.token, 'entries'), where('ownerId', '==', uid))
        );
        sharedExistsByToken.set(t.token, new Set(sharedSnap.docs.map((d) => d.id)));
      }

      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      let removedCount = 0;
      let updatedCount = 0;
      let generatedCount = 0;

      // 1. Update or prune future linked entries (>= today)
      for (const entry of linkedEntries) {
        if (entry.date < today) continue;
        if (!desiredDates.has(entry.date)) {
          ops.push((batch) => {
            batch.delete(doc(db, 'users', uid, 'entries', entry.id));
            for (const t of shareTargets) {
              if (sharedExistsByToken.get(t.token)?.has(entry.id)) {
                batch.delete(doc(db, 'sharedLedgers', t.token, 'entries', entry.id));
              }
            }
          });
          removedCount += 1;
        } else {
          const desc = (normalized.description || normalized.title)
            .trim()
            .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
          ops.push((batch) => {
            batch.update(doc(db, 'users', uid, 'entries', entry.id), {
              includeInShare: normalized.includeInShare,
              type: normalized.type,
              amount: normalized.amount,
              category: normalized.category,
              subcategory: normalized.subcategory,
              paymentMethod: normalized.paymentMethod,
              description: desc,
              updatedAt: serverTimestamp(),
            });
          });
          for (const t of shareTargets) {
            const sharedRef = doc(db, 'sharedLedgers', t.token, 'entries', entry.id);
            const existsInShare = sharedExistsByToken.get(t.token)?.has(entry.id) === true;
            if (!normalized.includeInShare) {
              if (existsInShare) {
                ops.push((batch) => batch.delete(sharedRef));
              }
            } else if (existsInShare) {
              ops.push((batch) =>
                batch.update(sharedRef, {
                  txCode: entry.txCode || 'TX-001',
                  recurringRuleId: ruleId,
                  type: normalized.type,
                  amount: normalized.amount,
                  category: normalized.category,
                  subcategory: normalized.subcategory,
                  date: entry.date,
                  monthKey: entry.date.slice(0, 7),
                  paymentMethod: normalized.paymentMethod,
                  description: desc,
                  shareEnabled: true,
                  shareScope: t.scope,
                  updatedAt: serverTimestamp(),
                })
              );
            } else {
              ops.push((batch) =>
                batch.set(sharedRef, {
                  ownerId: uid,
                  shareToken: t.token,
                  shareScope: t.scope,
                  shareEnabled: true,
                  txCode: entry.txCode || 'TX-001',
                  recurringRuleId: ruleId,
                  type: normalized.type,
                  amount: normalized.amount,
                  category: normalized.category,
                  subcategory: normalized.subcategory,
                  date: entry.date,
                  monthKey: entry.date.slice(0, 7),
                  paymentMethod: normalized.paymentMethod,
                  description: desc,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                })
              );
            }
          }
          updatedCount += 1;
        }
      }

      // 2. Create any missing occurrences across the horizon
      const txCodes = allLiveEntries.map((e) => e.txCode);
      for (const occDate of desiredDates) {
        const detId = buildDeterministicRecurringEntryId(ruleId, occDate);
        if (existingById.has(detId) || liveEntryMap.has(detId)) continue;

        const txCode = generateNextCode('TX', txCodes);
        txCodes.push(txCode);
        const monthKey = occDate.slice(0, 7);
        const desc = (normalized.description || normalized.title)
          .trim()
          .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

        ops.push((batch) => {
          batch.set(doc(db, 'users', uid, 'entries', detId), {
            ownerId: uid,
            txCode,
            includeInShare: normalized.includeInShare,
            recurringRuleId: ruleId,
            type: normalized.type,
            amount: normalized.amount,
            category: normalized.category,
            subcategory: normalized.subcategory,
            date: occDate,
            monthKey,
            paymentMethod: normalized.paymentMethod,
            description: desc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (normalized.includeInShare) {
            for (const t of shareTargets) {
              const sharedRef = doc(db, 'sharedLedgers', t.token, 'entries', detId);
              if (sharedExistsByToken.get(t.token)?.has(detId)) {
                batch.update(sharedRef, {
                  txCode,
                  recurringRuleId: ruleId,
                  type: normalized.type,
                  amount: normalized.amount,
                  category: normalized.category,
                  subcategory: normalized.subcategory,
                  date: occDate,
                  monthKey,
                  paymentMethod: normalized.paymentMethod,
                  description: desc,
                  shareEnabled: true,
                  shareScope: t.scope,
                  updatedAt: serverTimestamp(),
                });
              } else {
                batch.set(sharedRef, {
                  ownerId: uid,
                  shareToken: t.token,
                  shareScope: t.scope,
                  shareEnabled: true,
                  txCode,
                  recurringRuleId: ruleId,
                  type: normalized.type,
                  amount: normalized.amount,
                  category: normalized.category,
                  subcategory: normalized.subcategory,
                  date: occDate,
                  monthKey,
                  paymentMethod: normalized.paymentMethod,
                  description: desc,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
        });
        generatedCount += 1;
      }

      const CHUNK_SIZE = 320;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const applyOp of ops.slice(i, i + CHUNK_SIZE)) {
          applyOp(batch);
        }
        await batch.commit();
      }

      return { generatedCount, updatedCount, removedCount };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  });
}

export async function toggleRecurringRuleActive(
  uid: string,
  profile: UserProfile | null,
  rule: RecurringRule,
  active: boolean,
  existingEntries: LedgerEntry[] = [],
  targetMonthKey?: string
): Promise<number> {
  assertCanWrite('toggle recurring schedules');
  return withRecurringLock(uid, async () => {
    const ruleRef = doc(db, 'users', uid, 'recurringRules', rule.id);
    const path = `users/${uid}/recurringRules/${rule.id}`;
    try {
      await updateDoc(ruleRef, {
        active,
        updatedAt: serverTimestamp(),
      });
      if (active) {
        return syncRecurringRulesHorizonUnlocked(
          uid,
          profile,
          [{ ...rule, active: true }],
          existingEntries,
          targetMonthKey
        );
      }
      return 0;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  });
}

export async function deleteRecurringRule(
  uid: string,
  profile: UserProfile | null,
  ruleId: string,
  deleteFutureGeneratedEntries: boolean,
  existingEntries: LedgerEntry[] = []
): Promise<number> {
  assertCanWrite('delete recurring schedules');
  return withRecurringLock(uid, async () => {
    const path = `users/${uid}/recurringRules/${ruleId}`;
    try {
      const ruleRef = doc(db, 'users', uid, 'recurringRules', ruleId);
      const ruleSnap = await getDoc(ruleRef);
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      if (ruleSnap.exists()) {
        ops.push((batch) => {
          batch.delete(ruleRef);
        });
      }

      let removedEntries = 0;
      if (deleteFutureGeneratedEntries) {
        const today = getTodayISO();
        const shareTargets = getActiveShareTargets(profile).filter(
          (t) => t.scope === 'transactions' || t.scope === 'combined'
        );
        const sharedExistsByToken = new Map<string, Set<string>>();
        for (const t of shareTargets) {
          const sharedSnap = await getDocs(
            query(collection(db, 'sharedLedgers', t.token, 'entries'), where('ownerId', '==', uid))
          );
          sharedExistsByToken.set(t.token, new Set(sharedSnap.docs.map((d) => d.id)));
        }

        const liveEntriesSnap = await getDocs(
          query(collection(db, 'users', uid, 'entries'), where('ownerId', '==', uid))
        );
        const liveIds = new Set<string>();
        const targetsMap = new Map<string, { id: string; date: string }>();
        for (const docSnap of liveEntriesSnap.docs) {
          liveIds.add(docSnap.id);
          const data = docSnap.data() as Partial<LedgerEntry>;
          const date = typeof data.date === 'string' ? data.date : '';
          if (
            (data.recurringRuleId === ruleId || docSnap.id.startsWith(`rec_${ruleId}_`)) &&
            date >= today
          ) {
            targetsMap.set(docSnap.id, { id: docSnap.id, date });
          }
        }
        void existingEntries;

        for (const entry of targetsMap.values()) {
          if (!liveIds.has(entry.id)) continue;
          ops.push((batch) => {
            batch.delete(doc(db, 'users', uid, 'entries', entry.id));
            for (const t of shareTargets) {
              if (sharedExistsByToken.get(t.token)?.has(entry.id)) {
                batch.delete(doc(db, 'sharedLedgers', t.token, 'entries', entry.id));
              }
            }
          });
          removedEntries += 1;
        }
      }

      const CHUNK_SIZE = 350;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const applyOp of ops.slice(i, i + CHUNK_SIZE)) {
          applyOp(batch);
        }
        await batch.commit();
      }

      return removedEntries;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

// ---------------------------------------------------------------------------
// Restore Vault to Zero (Full Wipe of Entries, Loans, Budgets & Accounts)
// ---------------------------------------------------------------------------

async function deleteUserSubcollectionDocs(
  uid: string,
  subcol:
    | 'entries'
    | 'waqasLoans'
    | 'recurringRules'
    | 'monthlyConfigs'
    | 'accounts'
    | 'categories'
    | 'universityFees'
    | 'universityFeeSettings'
    | 'attachments'
): Promise<number> {
  const q = query(collection(db, 'users', uid, subcol), where('ownerId', '==', uid));
  const snap = await getDocs(q);
  const refs = snap.docs.map((d) => d.ref);
  const CHUNK_SIZE = 400;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + CHUNK_SIZE)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
  return refs.length;
}

export interface RestoreVaultResult {
  deletedEntries: number;
  deletedLoans: number;
  deletedRecurringRules: number;
  deletedMonthlyConfigs: number;
  deletedAccounts: number;
  deletedCategories: number;
  deletedUniversityFees: number;
  deletedAttachments: number;
}

export async function restoreVaultToZero(
  uid: string,
  profile: UserProfile | null,
  includeCategories = false
): Promise<RestoreVaultResult> {
  assertCanWrite('wipe vault data');
  return withRecurringLock(uid, async () => {
    const path = `users/${uid}`;
    try {
      // 1. Delete recurring rules first so no background sync regenerates entries
      const deletedRecurringRules = await deleteUserSubcollectionDocs(uid, 'recurringRules');

      // 2. Wipe all synced read-only share subcollections for configured tokens
      const candidateTokens = Array.from(
        new Set(
          [profile?.shareToken, profile?.txShareToken, profile?.loanShareToken].filter(
            (t): t is string => Boolean(t && VALIDATION_LIMITS.TOKEN_PATTERN.test(t))
          )
        )
      );
      for (const token of candidateTokens) {
        try {
          await deleteSubcollectionDocs(uid, token, 'entries');
          await deleteSubcollectionDocs(uid, token, 'loans');
          await deleteSubcollectionDocs(uid, token, 'monthlyConfigs');
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : '';
          if (!msg.includes('not-found') && !msg.includes('permission')) {
            throw err;
          }
        }
      }

      // 3. Delete all private entries, loans, university fees, attachments, monthly configs, and accounts
      const deletedEntries = await deleteUserSubcollectionDocs(uid, 'entries');
      const deletedLoans = await deleteUserSubcollectionDocs(uid, 'waqasLoans');
      const deletedUniversityFees = await deleteUserSubcollectionDocs(uid, 'universityFees');
      const deletedAttachments = await deleteUserSubcollectionDocs(uid, 'attachments');
      const deletedMonthlyConfigs = await deleteUserSubcollectionDocs(uid, 'monthlyConfigs');
      const deletedAccounts = await deleteUserSubcollectionDocs(uid, 'accounts');
      const deletedCategories = includeCategories
        ? await deleteUserSubcollectionDocs(uid, 'categories')
        : 0;

      return {
        deletedEntries,
        deletedLoans,
        deletedRecurringRules,
        deletedMonthlyConfigs,
        deletedAccounts,
        deletedCategories,
        deletedUniversityFees,
        deletedAttachments,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

// ---------------------------------------------------------------------------
// University Fee & Challan Ledger CRUD
// ---------------------------------------------------------------------------

export function buildDeterministicUniversityExpenseId(feeId: string): string {
  return `ufee_${feeId}`.slice(0, 128);
}

export function buildDeterministicInstallmentExpenseId(
  feeId: string,
  installmentId: string,
  existingLinkedEntryId?: string
): string {
  const existing = (existingLinkedEntryId || '').trim();
  if (existing && /^[a-zA-Z0-9_-]{1,128}$/.test(existing)) {
    return existing;
  }
  if (installmentId === 'inst_legacy_1') {
    return buildDeterministicUniversityExpenseId(feeId);
  }
  return `ufee_${feeId}_${installmentId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export function deriveUniversityFeeStatus(amount: number, paidAmount: number): UniversityFeeStatus {
  const safePaid = Math.round((Number(paidAmount) || 0) * 100) / 100;
  const safeAmount = Math.round((Number(amount) || 0) * 100) / 100;
  if (safePaid <= 0) return 'pending';
  if (safePaid >= safeAmount && safeAmount > 0) return 'paid';
  return 'partial';
}

function normalizeInstallmentItem(
  raw: Partial<UniversityFeeInstallment>,
  index: number,
  fallbackDate: string,
  fallbackMethod: string,
  defaultLogAsExpense: boolean
): UniversityFeeInstallment | null {
  const rawAmt = Number(raw.amount);
  if (!Number.isFinite(rawAmt) || rawAmt <= 0 || rawAmt > VALIDATION_LIMITS.AMOUNT_MAX) {
    return null;
  }
  const amount = Math.round(rawAmt * 100) / 100;
  const rawId = (raw.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const id = rawId || `inst_${index + 1}`;
  const installmentLabel =
    (raw.installmentLabel || `Installment ${index + 1}`)
      .trim()
      .slice(0, VALIDATION_LIMITS.UNI_INSTALLMENT_LABEL_MAX) || `Installment ${index + 1}`;
  const rawDate = (raw.date || '').trim();
  const date = VALIDATION_LIMITS.DATE_PATTERN.test(rawDate) ? rawDate : fallbackDate;
  const paymentMethod =
    (raw.paymentMethod || fallbackMethod || 'Bank Account')
      .trim()
      .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) || 'Bank Account';
  const notes = (raw.notes || '').trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const rawAtt = (raw.attachmentId || '').trim().slice(0, 128);
  const attachmentId = /^[a-zA-Z0-9_-]+$/.test(rawAtt) ? rawAtt : undefined;
  const rawLinked = (raw.linkedEntryId || '').trim().slice(0, 128);
  const linkedEntryId = /^[a-zA-Z0-9_-]+$/.test(rawLinked) ? rawLinked : undefined;
  const logAsExpense =
    raw.logAsExpense !== undefined ? raw.logAsExpense !== false : defaultLogAsExpense;

  return {
    id,
    installmentLabel,
    amount,
    date,
    paymentMethod,
    notes,
    ...(attachmentId ? { attachmentId } : {}),
    ...(linkedEntryId ? { linkedEntryId } : {}),
    logAsExpense,
  };
}

export function resolveUniversityFeeInstallments(
  fee: Partial<UniversityFeeEntry> & {
    id?: string;
    amount?: number;
    paidAmount?: number;
    status?: UniversityFeeStatus;
    date?: string;
    paymentMethod?: string;
    notes?: string;
    attachmentId?: string;
    linkedEntryId?: string;
    logAsExpense?: boolean;
    installments?: UniversityFeeInstallment[];
  }
): UniversityFeeInstallment[] {
  const rawDate = (fee.date || '').trim();
  const fallbackDate = VALIDATION_LIMITS.DATE_PATTERN.test(rawDate) ? rawDate : getTodayISO();
  const fallbackMethod =
    (fee.paymentMethod || 'Bank Account').trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) ||
    'Bank Account';
  const defaultLog = fee.logAsExpense !== false;

  if (Array.isArray(fee.installments) && fee.installments.length > 0) {
    const out: UniversityFeeInstallment[] = [];
    for (let i = 0; i < fee.installments.length; i += 1) {
      const normalized = normalizeInstallmentItem(
        fee.installments[i],
        i,
        fallbackDate,
        fallbackMethod,
        defaultLog
      );
      if (normalized) {
        out.push(normalized);
        if (out.length >= VALIDATION_LIMITS.UNI_MAX_INSTALLMENTS) break;
      }
    }
    return out;
  }

  const rawPaid = Number(fee.paidAmount) || 0;
  const rawAmount = Number(fee.amount) || 0;
  const legacyPaid = fee.status === 'paid' && rawPaid <= 0 ? rawAmount : rawPaid;
  if ((fee.status === 'paid' || fee.status === 'partial' || legacyPaid > 0) && legacyPaid > 0) {
    const rawAtt = (fee.attachmentId || '').trim().slice(0, 128);
    const attachmentId = /^[a-zA-Z0-9_-]+$/.test(rawAtt) ? rawAtt : undefined;
    const rawLinked = (fee.linkedEntryId || '').trim().slice(0, 128);
    const linkedEntryId = /^[a-zA-Z0-9_-]+$/.test(rawLinked)
      ? rawLinked
      : fee.id && defaultLog
        ? buildDeterministicUniversityExpenseId(fee.id)
        : undefined;
    return [
      {
        id: 'inst_legacy_1',
        installmentLabel: 'Installment 1',
        amount: Math.round(legacyPaid * 100) / 100,
        date: fallbackDate,
        paymentMethod: fallbackMethod,
        notes: (fee.notes || '').trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
        ...(attachmentId ? { attachmentId } : {}),
        ...(linkedEntryId ? { linkedEntryId } : {}),
        logAsExpense: defaultLog,
      },
    ];
  }

  return [];
}

export function normalizeUniversityFeeRecord(fee: UniversityFeeEntry): UniversityFeeEntry {
  const installments = resolveUniversityFeeInstallments(fee);
  const amount = Math.round((Number(fee.amount) || 0) * 100) / 100;
  const paidAmount =
    installments.length > 0
      ? Math.round(installments.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
      : 0;
  const status = deriveUniversityFeeStatus(amount, paidAmount);
  return {
    ...fee,
    amount,
    paidAmount,
    status,
    dueDate: fee.dueDate || '',
    notes: fee.notes || '',
    installments,
  };
}

export function validateAndNormalizeUniversityFeeInput(
  input: UniversityFeeInput,
  fallbackCode: string
): UniversityFeeInput & {
  challanCode: string;
  paidAmount: number;
  installments: UniversityFeeInstallment[];
} {
  const challanCode =
    (input.challanCode || fallbackCode).trim().slice(0, VALIDATION_LIMITS.CODE_MAX) || fallbackCode;

  const semester = (input.semester || 'Semester 1')
    .trim()
    .slice(0, VALIDATION_LIMITS.UNI_SEMESTER_MAX);
  if (!semester) {
    throw new Error('Please choose or enter a semester.');
  }

  const feeHead = (input.feeHead || 'Tuition Fee')
    .trim()
    .slice(0, VALIDATION_LIMITS.UNI_FEE_HEAD_MAX);
  if (!feeHead) {
    throw new Error('Please choose or enter a fee head.');
  }

  const rawAmount = Number(input.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
    throw new Error(
      `Fee amount must be greater than 0 and at most Rs. ${VALIDATION_LIMITS.AMOUNT_MAX.toLocaleString()}.`
    );
  }
  const amount = Math.round(rawAmount * 100) / 100;

  const date = input.date.trim();
  if (!VALIDATION_LIMITS.DATE_PATTERN.test(date)) {
    throw new Error('Date must use YYYY-MM-DD format.');
  }

  const dueDate = (input.dueDate || '').trim();
  if (dueDate && !VALIDATION_LIMITS.DATE_PATTERN.test(dueDate)) {
    throw new Error('Due date must use YYYY-MM-DD format.');
  }

  const paymentMethod = (input.paymentMethod || 'Bank Account')
    .trim()
    .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  if (!paymentMethod) {
    throw new Error('Please select a payment method.');
  }

  const notes = (input.notes || '').trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const rawAttachmentId = (input.attachmentId || '').trim().slice(0, 128);
  const attachmentId = /^[a-zA-Z0-9_-]+$/.test(rawAttachmentId) ? rawAttachmentId : '';
  const rawLinkedEntryId = (input.linkedEntryId || '').trim().slice(0, 128);
  const linkedEntryId = /^[a-zA-Z0-9_-]+$/.test(rawLinkedEntryId) ? rawLinkedEntryId : '';
  const defaultLog = input.logAsExpense !== false;

  let installments: UniversityFeeInstallment[] = [];
  if (Array.isArray(input.installments)) {
    for (let i = 0; i < input.installments.length; i += 1) {
      const normalizedItem = normalizeInstallmentItem(
        input.installments[i],
        i,
        date,
        paymentMethod,
        defaultLog
      );
      if (normalizedItem) {
        installments.push(normalizedItem);
        if (installments.length >= VALIDATION_LIMITS.UNI_MAX_INSTALLMENTS) break;
      }
    }
  } else {
    const legacyPaid =
      input.status === 'paid'
        ? amount
        : input.status === 'partial'
          ? Math.round((Number(input.paidAmount ?? 0) || 0) * 100) / 100
          : 0;
    if (legacyPaid > 0) {
      installments = [
        {
          id: 'inst_legacy_1',
          installmentLabel: 'Installment 1',
          amount: legacyPaid,
          date,
          paymentMethod,
          notes,
          ...(attachmentId ? { attachmentId } : {}),
          ...(linkedEntryId ? { linkedEntryId } : {}),
          logAsExpense: defaultLog,
        },
      ];
    }
  }

  const paidAmount =
    installments.length > 0
      ? Math.round(installments.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
      : 0;
  const status = deriveUniversityFeeStatus(amount, paidAmount);

  return {
    challanCode,
    semester,
    feeHead,
    status,
    amount,
    paidAmount,
    date,
    dueDate,
    paymentMethod:
      installments.length > 0
        ? installments[installments.length - 1].paymentMethod
        : paymentMethod,
    notes,
    ...(attachmentId ? { attachmentId } : {}),
    logAsExpense: defaultLog,
    ...(linkedEntryId ? { linkedEntryId } : {}),
    installments,
  };
}

export interface LinkedUniversityInstallmentPayload {
  installmentId: string;
  linkedEntryId: string;
  entryInput: EntryInput;
}

export function buildLinkedUniversityInstallmentPayloads(
  fee: UniversityFeeInput & {
    challanCode: string;
    paidAmount: number;
    installments?: UniversityFeeInstallment[];
  },
  feeId: string
): LinkedUniversityInstallmentPayload[] {
  const resolved = resolveUniversityFeeInstallments({ ...fee, id: feeId });
  const payloads: LinkedUniversityInstallmentPayload[] = [];
  for (const inst of resolved) {
    if (inst.logAsExpense === false || inst.amount <= 0) continue;
    const linkedEntryId = buildDeterministicInstallmentExpenseId(
      feeId,
      inst.id,
      inst.linkedEntryId
    );
    const noteSuffix = inst.notes || fee.notes;
    const summaryNote =
      `${fee.challanCode} · ${fee.semester} — ${fee.feeHead} · ${inst.installmentLabel}${
        noteSuffix ? ` (${noteSuffix})` : ''
      }`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

    payloads.push({
      installmentId: inst.id,
      linkedEntryId,
      entryInput: {
        txCode: fee.challanCode,
        includeInShare: true,
        type: 'expense',
        amount: inst.amount,
        category: 'Education',
        subcategory: 'Semester / Tuition Fee',
        date: inst.date,
        paymentMethod: inst.paymentMethod,
        ...(inst.attachmentId
          ? { attachmentId: inst.attachmentId }
          : fee.attachmentId
            ? { attachmentId: fee.attachmentId }
            : {}),
        description: summaryNote,
      },
    });
  }
  return payloads;
}

export function buildLinkedUniversityExpensePayload(
  fee: UniversityFeeInput & { challanCode: string; paidAmount: number },
  feeId: string
): (EntryInput & { linkedEntryId: string }) | null {
  const payloads = buildLinkedUniversityInstallmentPayloads(fee, feeId);
  if (payloads.length === 0) return null;
  return {
    ...payloads[0].entryInput,
    linkedEntryId: payloads[0].linkedEntryId,
  };
}

export function computeUniversityFeeStats(
  fees: UniversityFeeEntry[],
  settings: UniversityFeeSettings | null
): {
  totalFeeTarget: number;
  totalCharged: number;
  totalPaid: number;
  remainingBalance: number;
  count: number;
  installmentCount: number;
  paidCount: number;
  partialCount: number;
  pendingCount: number;
} {
  let totalCharged = 0;
  let totalPaid = 0;
  let installmentCount = 0;
  let paidCount = 0;
  let partialCount = 0;
  let pendingCount = 0;

  for (const rawFee of fees) {
    const fee = normalizeUniversityFeeRecord(rawFee);
    totalCharged += fee.amount;
    totalPaid += fee.paidAmount;
    installmentCount += fee.installments?.length || 0;
    if (fee.status === 'paid') paidCount += 1;
    else if (fee.status === 'partial') partialCount += 1;
    else pendingCount += 1;
  }

  const configuredTarget = Number(settings?.totalFeeTarget) || 0;
  const effectiveTarget = configuredTarget > 0 ? configuredTarget : totalCharged;
  const remainingBalance = Math.max(0, effectiveTarget - totalPaid);

  return {
    totalFeeTarget: Math.round(effectiveTarget * 100) / 100,
    totalCharged: Math.round(totalCharged * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    remainingBalance: Math.round(remainingBalance * 100) / 100,
    count: fees.length,
    installmentCount,
    paidCount,
    partialCount,
    pendingCount,
  };
}

export function subscribeUniversityFees(
  uid: string,
  onData: (fees: UniversityFeeEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/universityFees`;
  const q = query(collection(db, 'users', uid, 'universityFees'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: UniversityFeeEntry[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<UniversityFeeEntry, 'id'>;
        return normalizeUniversityFeeRecord({
          id: docSnap.id,
          ...data,
          paidAmount: Number(data.paidAmount) || 0,
          dueDate: data.dueDate || '',
          notes: data.notes || '',
        });
      });
      items.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return b.id.localeCompare(a.id);
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function serializeInstallmentsForFirestore(
  installments: UniversityFeeInstallment[],
  payloadMap: Map<string, string>
): UniversityFeeInstallment[] {
  return installments.map((inst) => {
    const activeLinkedId = payloadMap.get(inst.id);
    const clean: UniversityFeeInstallment = {
      id: inst.id,
      installmentLabel: inst.installmentLabel,
      amount: inst.amount,
      date: inst.date,
      paymentMethod: inst.paymentMethod,
      notes: inst.notes || '',
      logAsExpense: inst.logAsExpense !== false,
    };
    if (inst.attachmentId) {
      clean.attachmentId = inst.attachmentId;
    }
    if (activeLinkedId) {
      clean.linkedEntryId = activeLinkedId;
    }
    return clean;
  });
}

export async function addUniversityFee(
  uid: string,
  profile: UserProfile | null,
  input: UniversityFeeInput,
  existingFees: UniversityFeeEntry[] = [],
  explicitId?: string
): Promise<string> {
  assertCanWrite('add university fee records');
  const fallbackCode = generateNextCode(
    'UF',
    existingFees.map((f) => f.challanCode)
  );
  const normalized = validateAndNormalizeUniversityFeeInput(input, fallbackCode);
  const safeId = sanitizeExplicitId(explicitId);
  const feeRef = safeId
    ? doc(db, 'users', uid, 'universityFees', safeId)
    : doc(collection(db, 'users', uid, 'universityFees'));
  const feeId = feeRef.id;
  const path = `users/${uid}/universityFees/${feeId}`;

  try {
    if (safeId) {
      const existingSnap = await getDoc(feeRef);
      if (existingSnap.exists()) {
        await updateUniversityFee(uid, profile, feeId, normalized);
        return feeId;
      }
    }

    const linkedPayloads = buildLinkedUniversityInstallmentPayloads(normalized, feeId);
    const payloadMap = new Map(linkedPayloads.map((p) => [p.installmentId, p.linkedEntryId]));
    const serializedInstallments = serializeInstallmentsForFirestore(
      normalized.installments,
      payloadMap
    );
    const primaryLinkedId = linkedPayloads[0]?.linkedEntryId || '';

    await setDoc(feeRef, {
      ownerId: uid,
      challanCode: normalized.challanCode,
      semester: normalized.semester,
      feeHead: normalized.feeHead,
      status: normalized.status,
      amount: normalized.amount,
      paidAmount: normalized.paidAmount,
      date: normalized.date,
      dueDate: normalized.dueDate,
      paymentMethod: normalized.paymentMethod,
      notes: normalized.notes,
      ...(normalized.attachmentId ? { attachmentId: normalized.attachmentId } : {}),
      logAsExpense: normalized.logAsExpense,
      ...(primaryLinkedId ? { linkedEntryId: primaryLinkedId } : {}),
      installments: serializedInstallments,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const linked of linkedPayloads) {
      await addEntry(uid, profile, linked.entryInput, [], linked.linkedEntryId);
    }

    return feeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUniversityFee(
  uid: string,
  profile: UserProfile | null,
  feeId: string,
  input: UniversityFeeInput
): Promise<void> {
  assertCanWrite('update university fee records');
  const normalized = validateAndNormalizeUniversityFeeInput(input, 'UF-001');
  const feeRef = doc(db, 'users', uid, 'universityFees', feeId);
  const path = `users/${uid}/universityFees/${feeId}`;

  try {
    const existingSnap = await getDoc(feeRef);
    if (!existingSnap.exists()) {
      await addUniversityFee(uid, profile, normalized, [], feeId);
      return;
    }

    const existingData = existingSnap.data() as Partial<UniversityFeeEntry>;
    const prevLinkedIds = new Set<string>();
    if (existingData.linkedEntryId) {
      prevLinkedIds.add(existingData.linkedEntryId);
    }
    if (Array.isArray(existingData.installments)) {
      for (const oldInst of existingData.installments) {
        if (oldInst?.linkedEntryId) prevLinkedIds.add(oldInst.linkedEntryId);
      }
    }
    prevLinkedIds.add(buildDeterministicUniversityExpenseId(feeId));

    const linkedPayloads = buildLinkedUniversityInstallmentPayloads(normalized, feeId);
    const payloadMap = new Map(linkedPayloads.map((p) => [p.installmentId, p.linkedEntryId]));
    const nextLinkedIds = new Set(linkedPayloads.map((p) => p.linkedEntryId));
    const serializedInstallments = serializeInstallmentsForFirestore(
      normalized.installments,
      payloadMap
    );
    const primaryLinkedId = linkedPayloads[0]?.linkedEntryId || '';

    await updateDoc(feeRef, {
      challanCode: normalized.challanCode,
      semester: normalized.semester,
      feeHead: normalized.feeHead,
      status: normalized.status,
      amount: normalized.amount,
      paidAmount: normalized.paidAmount,
      date: normalized.date,
      dueDate: normalized.dueDate,
      paymentMethod: normalized.paymentMethod,
      notes: normalized.notes,
      attachmentId: normalized.attachmentId || '',
      logAsExpense: normalized.logAsExpense,
      linkedEntryId: primaryLinkedId,
      installments: serializedInstallments,
      updatedAt: serverTimestamp(),
    });

    for (const linked of linkedPayloads) {
      await updateEntry(uid, profile, linked.linkedEntryId, linked.entryInput);
    }
    for (const prevId of prevLinkedIds) {
      if (prevId && !nextLinkedIds.has(prevId)) {
        await deleteEntry(uid, profile, prevId);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUniversityFee(
  uid: string,
  profile: UserProfile | null,
  feeId: string,
  explicitLinkedEntryIds?: string | string[]
): Promise<void> {
  assertCanWrite('delete university fee records');
  const feeRef = doc(db, 'users', uid, 'universityFees', feeId);
  const path = `users/${uid}/universityFees/${feeId}`;

  try {
    const snap = await getDoc(feeRef);
    const linkedIds = new Set<string>();
    if (Array.isArray(explicitLinkedEntryIds)) {
      for (const id of explicitLinkedEntryIds) {
        if (id) linkedIds.add(id);
      }
    } else if (typeof explicitLinkedEntryIds === 'string' && explicitLinkedEntryIds) {
      linkedIds.add(explicitLinkedEntryIds);
    }

    if (snap.exists()) {
      const existingData = snap.data() as Partial<UniversityFeeEntry>;
      if (existingData.linkedEntryId) linkedIds.add(existingData.linkedEntryId);
      if (Array.isArray(existingData.installments)) {
        for (const inst of existingData.installments) {
          if (inst?.linkedEntryId) linkedIds.add(inst.linkedEntryId);
        }
      }
      await deleteDoc(feeRef);
    }
    linkedIds.add(buildDeterministicUniversityExpenseId(feeId));

    for (const linkedId of linkedIds) {
      if (linkedId) {
        await deleteEntry(uid, profile, linkedId);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUniversityFeeSettings(
  uid: string,
  onData: (settings: UniversityFeeSettings | null) => void
): Unsubscribe {
  const path = `users/${uid}/universityFeeSettings/default`;
  const ref = doc(db, 'users', uid, 'universityFeeSettings', 'default');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<UniversityFeeSettings>;
      onData({
        ownerId: uid,
        institutionName: data.institutionName || DEFAULT_UNIVERSITY_FEE_SETTINGS.institutionName,
        programName: data.programName || DEFAULT_UNIVERSITY_FEE_SETTINGS.programName,
        totalFeeTarget: Number(data.totalFeeTarget) || 0,
        customFeeHeads:
          Array.isArray(data.customFeeHeads) && data.customFeeHeads.length > 0
            ? data.customFeeHeads
            : [...DEFAULT_UNIVERSITY_FEE_HEADS],
        defaultLogAsExpense: data.defaultLogAsExpense !== false,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveUniversityFeeSettings(
  uid: string,
  input: Omit<UniversityFeeSettings, 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  assertCanWrite('update university fee settings');
  const institutionName =
    (input.institutionName || DEFAULT_UNIVERSITY_FEE_SETTINGS.institutionName)
      .trim()
      .slice(0, VALIDATION_LIMITS.UNI_INSTITUTION_MAX) ||
    DEFAULT_UNIVERSITY_FEE_SETTINGS.institutionName;
  const programName =
    (input.programName || DEFAULT_UNIVERSITY_FEE_SETTINGS.programName)
      .trim()
      .slice(0, VALIDATION_LIMITS.UNI_PROGRAM_MAX) || DEFAULT_UNIVERSITY_FEE_SETTINGS.programName;
  const rawTarget = Number(input.totalFeeTarget);
  const totalFeeTarget = Number.isFinite(rawTarget)
    ? Math.max(0, Math.min(VALIDATION_LIMITS.AMOUNT_MAX, Math.round(rawTarget * 100) / 100))
    : 0;
  const seenHeads = new Set<string>();
  const customFeeHeads: string[] = [];
  for (const h of input.customFeeHeads || DEFAULT_UNIVERSITY_FEE_HEADS) {
    const clean = h.trim().slice(0, VALIDATION_LIMITS.UNI_FEE_HEAD_MAX);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenHeads.has(key)) continue;
    seenHeads.add(key);
    customFeeHeads.push(clean);
    if (customFeeHeads.length >= VALIDATION_LIMITS.UNI_MAX_FEE_HEADS) break;
  }
  const defaultLogAsExpense = input.defaultLogAsExpense !== false;

  const ref = doc(db, 'users', uid, 'universityFeeSettings', 'default');
  const path = `users/${uid}/universityFeeSettings/default`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        institutionName,
        programName,
        totalFeeTarget,
        customFeeHeads,
        defaultLogAsExpense,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        institutionName,
        programName,
        totalFeeTarget,
        customFeeHeads,
        defaultLogAsExpense,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Compressed Receipt & Challan Photo Attachments
// ---------------------------------------------------------------------------

export function subscribeUserAttachments(
  uid: string,
  onData: (attachments: Record<string, AttachmentRecord>) => void
): Unsubscribe {
  const path = `users/${uid}/attachments`;
  const q = query(collection(db, 'users', uid, 'attachments'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, AttachmentRecord> = {};
      for (const docSnap of snapshot.docs) {
        map[docSnap.id] = {
          id: docSnap.id,
          ...(docSnap.data() as Omit<AttachmentRecord, 'id'>),
        };
      }
      onData(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveAttachmentRecord(
  uid: string,
  record: {
    id?: string;
    parentType: AttachmentParentType;
    parentId: string;
    dataUrl: string;
    width: number;
    height: number;
    sizeBytes: number;
  }
): Promise<string> {
  assertCanWrite('save receipt attachments');
  const safeParentId = sanitizeExplicitId(record.parentId);
  if (!safeParentId) {
    throw new Error('Invalid attachment parent reference.');
  }
  if (!record.dataUrl.startsWith('data:image/jpeg;base64,') || record.dataUrl.length > VALIDATION_LIMITS.ATTACHMENT_DATA_URL_MAX) {
    throw new Error('Compressed receipt image exceeds maximum allowed size (450 KB).');
  }

  const safeId = sanitizeExplicitId(record.id);
  const ref = safeId
    ? doc(db, 'users', uid, 'attachments', safeId)
    : doc(collection(db, 'users', uid, 'attachments'));
  const path = `users/${uid}/attachments/${ref.id}`;

  const payload = {
    mimeType: 'image/jpeg' as const,
    dataUrl: record.dataUrl,
    width: Math.max(1, Math.min(2048, Math.round(record.width))),
    height: Math.max(1, Math.min(4096, Math.round(record.height))),
    sizeBytes: Math.max(1, Math.min(VALIDATION_LIMITS.ATTACHMENT_DATA_URL_MAX, Math.round(record.sizeBytes))),
  };

  try {
    const snap = safeId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        parentType: record.parentType,
        parentId: safeParentId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAttachmentRecord(uid: string, attachmentId: string): Promise<void> {
  assertCanWrite('delete receipt attachments');
  const safeId = sanitizeExplicitId(attachmentId);
  if (!safeId) return;
  const path = `users/${uid}/attachments/${safeId}`;
  try {
    const ref = doc(db, 'users', uid, 'attachments', safeId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Authorized Read-Only Viewer Account Access
// ---------------------------------------------------------------------------

const EMAIL_VALIDATION_REGEX = /^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/;
const SECONDARY_PROVISIONER_APP_NAME = 'ViewerProvisioner';

export function normalizeViewerEmail(rawEmail: string): string {
  const normalized = rawEmail.trim().toLowerCase();
  if (
    !normalized ||
    normalized.length < 3 ||
    normalized.length > VALIDATION_LIMITS.EMAIL_MAX ||
    !EMAIL_VALIDATION_REGEX.test(normalized)
  ) {
    throw new Error('Please enter a valid email address.');
  }
  return normalized;
}

export async function resolveUserViewerAccess(
  email?: string | null,
  currentUid?: string | null
): Promise<ViewerAccessRecord | null> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !EMAIL_VALIDATION_REGEX.test(cleanEmail)) {
    return null;
  }
  try {
    const ref = doc(db, 'viewerAccess', cleanEmail);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<ViewerAccessRecord, 'id'>;
    if (
      data.active !== true ||
      data.role !== 'viewer' ||
      !data.ownerUid ||
      (currentUid && data.ownerUid === currentUid)
    ) {
      return null;
    }
    return {
      id: snap.id,
      ownerUid: String(data.ownerUid),
      ownerEmail: String(data.ownerEmail || ''),
      viewerEmail: String(data.viewerEmail || snap.id),
      label: String(data.label || ''),
      role: 'viewer',
      active: true,
      permissions: normalizeViewerPermissions(data.permissions),
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (
      isLikelyOfflineError(error) ||
      msg.includes('permission') ||
      msg.includes('insufficient')
    ) {
      return null;
    }
    return null;
  }
}

export function subscribeViewerSelfAccess(
  email: string,
  currentUid: string,
  onChange: (record: ViewerAccessRecord | null) => void
): Unsubscribe {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !EMAIL_VALIDATION_REGEX.test(cleanEmail)) {
    return () => undefined;
  }
  const ref = doc(db, 'viewerAccess', cleanEmail);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const data = snap.data() as Omit<ViewerAccessRecord, 'id'>;
      if (
        data.active !== true ||
        data.role !== 'viewer' ||
        !data.ownerUid ||
        data.ownerUid === currentUid
      ) {
        onChange(null);
        return;
      }
      onChange({
        id: snap.id,
        ownerUid: String(data.ownerUid),
        ownerEmail: String(data.ownerEmail || ''),
        viewerEmail: String(data.viewerEmail || snap.id),
        label: String(data.label || ''),
        role: 'viewer',
        active: true,
        permissions: normalizeViewerPermissions(data.permissions),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    },
    () => {
      // Permission denied or network hiccup: keep current or notify revoked on permission errors
    }
  );
}

export function subscribeAuthorizedViewers(
  ownerUid: string,
  onData: (viewers: ViewerAccessRecord[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const path = 'viewerAccess';
  const q = query(
    collection(db, 'viewerAccess'),
    where('ownerUid', '==', ownerUid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ViewerAccessRecord[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<ViewerAccessRecord, 'id'>;
        return {
          id: docSnap.id,
          ownerUid: String(data.ownerUid || ownerUid),
          ownerEmail: String(data.ownerEmail || ''),
          viewerEmail: String(data.viewerEmail || docSnap.id),
          label: String(data.label || ''),
          role: 'viewer',
          active: data.active === true,
          permissions: normalizeViewerPermissions(data.permissions),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      list.sort((a, b) => a.viewerEmail.localeCompare(b.viewerEmail));
      onData(list);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function grantViewerAccessByEmail(
  ownerUser: Pick<User, 'uid' | 'email'>,
  rawViewerEmail: string,
  rawLabel = ''
): Promise<ViewerAccessRecord> {
  assertCanWrite('manage authorized viewers');
  const viewerEmail = normalizeViewerEmail(rawViewerEmail);
  const ownerEmail = (ownerUser.email || '').trim().toLowerCase().slice(0, VALIDATION_LIMITS.EMAIL_MAX);
  if (ownerEmail && viewerEmail === ownerEmail) {
    throw new Error('You cannot add your own email as a read-only viewer.');
  }

  const label = rawLabel.trim().slice(0, VALIDATION_LIMITS.VIEWER_LABEL_MAX);
  const ref = doc(db, 'viewerAccess', viewerEmail);
  const path = `viewerAccess/${viewerEmail}`;

  try {
    // Check whether this owner already owns a record for this viewerEmail
    const existingListSnap = await getDocs(
      query(collection(db, 'viewerAccess'), where('ownerUid', '==', ownerUser.uid), limit(50))
    );
    const existingDoc = existingListSnap.docs.find((d) => d.id === viewerEmail);

    if (existingDoc) {
      const prevData = existingDoc.data() as Partial<ViewerAccessRecord>;
      const nextPermissions = normalizeViewerPermissions(prevData.permissions);
      await updateDoc(ref, {
        ownerEmail,
        label,
        active: true,
        updatedAt: serverTimestamp(),
      });
      return {
        id: viewerEmail,
        ownerUid: ownerUser.uid,
        ownerEmail,
        viewerEmail,
        label,
        role: 'viewer',
        active: true,
        permissions: nextPermissions,
      };
    }

    const defaultPermissions = { ...DEFAULT_VIEWER_PERMISSIONS, allowedMonths: [] };
    await setDoc(ref, {
      ownerUid: ownerUser.uid,
      ownerEmail,
      viewerEmail,
      label,
      role: 'viewer',
      active: true,
      permissions: defaultPermissions,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id: viewerEmail,
      ownerUid: ownerUser.uid,
      ownerEmail,
      viewerEmail,
      label,
      role: 'viewer',
      active: true,
      permissions: defaultPermissions,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error('This email address is already linked to another ledger.');
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function provisionViewerEmailPasswordAccount(
  ownerUser: Pick<User, 'uid' | 'email'>,
  rawLabel: string,
  rawViewerEmail: string,
  password: string
): Promise<ViewerAccessRecord> {
  assertCanWrite('create viewer login accounts');
  const viewerEmail = normalizeViewerEmail(rawViewerEmail);
  const ownerEmail = (ownerUser.email || '').trim().toLowerCase().slice(0, VALIDATION_LIMITS.EMAIL_MAX);
  if (ownerEmail && viewerEmail === ownerEmail) {
    throw new Error('You cannot create a viewer login using your own owner email.');
  }
  if (!password || password.length < 6) {
    throw new Error('Temporary password must be at least 6 characters.');
  }
  const label = rawLabel.trim().slice(0, VALIDATION_LIMITS.VIEWER_LABEL_MAX);

  // Clean up any stale secondary app instance first
  const staleApp = getApps().find((a) => a.name === SECONDARY_PROVISIONER_APP_NAME);
  if (staleApp) {
    await deleteApp(staleApp).catch(() => undefined);
  }

  const secondaryApp = initializeApp(firebaseConfig, SECONDARY_PROVISIONER_APP_NAME);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, viewerEmail, password);
    if (label && cred.user) {
      await updateProfile(cred.user, { displayName: label }).catch(() => undefined);
    }
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/email-already-in-use') {
      throw new Error(
        'An account with this email already exists. Use "Grant Access by Email" above instead.'
      );
    }
    if (code === 'auth/weak-password') {
      throw new Error('Temporary password is too weak. Use at least 6 characters.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Please enter a valid viewer email address.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is disabled in Firebase Console. Enable it under Authentication -> Sign-in method.'
      );
    }
    throw err instanceof Error ? err : new Error('Failed to create viewer account.');
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
    await deleteApp(secondaryApp).catch(() => undefined);
  }

  // Write viewerAccess record using the owner's primary Firestore session
  return grantViewerAccessByEmail(ownerUser, viewerEmail, label);
}

export async function toggleViewerAccess(
  ownerUid: string,
  rawViewerEmail: string,
  active: boolean
): Promise<void> {
  assertCanWrite('update authorized viewer access');
  const viewerEmail = normalizeViewerEmail(rawViewerEmail);
  const ref = doc(db, 'viewerAccess', viewerEmail);
  const path = `viewerAccess/${viewerEmail}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('Viewer access record not found.');
    }
    const existingData = snap.data() as Partial<ViewerAccessRecord>;
    if (existingData.ownerUid !== ownerUid) {
      throw new Error('Only the ledger owner can modify this viewer.');
    }
    await updateDoc(ref, {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateViewerPermissions(
  ownerUid: string,
  rawViewerEmail: string,
  rawPermissions: ViewerPermissions
): Promise<ViewerPermissions> {
  assertCanWrite('update viewer permissions');
  const viewerEmail = normalizeViewerEmail(rawViewerEmail);
  const permissions = normalizeViewerPermissions(rawPermissions);
  const ref = doc(db, 'viewerAccess', viewerEmail);
  const path = `viewerAccess/${viewerEmail}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('Viewer access record not found.');
    }
    const existingData = snap.data() as Partial<ViewerAccessRecord>;
    if (existingData.ownerUid !== ownerUid) {
      throw new Error('Only the ledger owner can modify this viewer.');
    }
    await updateDoc(ref, {
      permissions,
      updatedAt: serverTimestamp(),
    });
    return permissions;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revokeViewerAccess(
  ownerUid: string,
  rawViewerEmail: string
): Promise<void> {
  assertCanWrite('revoke authorized viewer access');
  const viewerEmail = normalizeViewerEmail(rawViewerEmail);
  const ref = doc(db, 'viewerAccess', viewerEmail);
  const path = `viewerAccess/${viewerEmail}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const existingData = snap.data() as Partial<ViewerAccessRecord>;
    if (existingData.ownerUid !== ownerUid) {
      throw new Error('Only the ledger owner can revoke this viewer.');
    }
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}





