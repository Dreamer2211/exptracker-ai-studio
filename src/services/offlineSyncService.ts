import {
  addEntry,
  addRecurringRule,
  addUniversityFee,
  addUserAccount,
  addUserCategory,
  addWaqasLoan,
  buildDeterministicRecurringEntryId,
  buildLinkedUniversityInstallmentPayloads,
  deleteAttachmentRecord,
  deleteEntry,
  deleteRecurringRule,
  deleteUniversityFee,
  deleteUserAccount,
  deleteUserCategory,
  deleteWaqasLoan,
  generateNextCode,
  generateOccurrenceDatesForRule,
  getRuleHorizonEndDate,
  inferAccountType,
  isLikelyOfflineError,
  parseRecurringEntryId,
  resolveUniversityFeeInstallments,
  saveAttachmentRecord,
  saveMonthlyConfig,
  saveUniversityFeeSettings,
  toggleRecurringRuleActive,
  updateEntry,
  updateLedgerPreferences,
  updateRecurringRule,
  updateUniversityFee,
  updateUserAccount,
  updateUserCategory,
  updateWaqasLoan,
  validateAndNormalizeEntryInput,
  validateAndNormalizeLoanInput,
  validateAndNormalizeRecurringInput,
  validateAndNormalizeUniversityFeeInput,
  type DetectedLegacyTransferPair,
} from './ledgerService';
import { getNetworkOnlineStatus } from '../hooks/useOnlineStatus';
import {
  DEFAULT_CURRENCY,
  VALIDATION_LIMITS,
  type AccountType,
  type AttachmentParentType,
  type AttachmentRecord,
  type CategoryType,
  type EntryInput,
  type LedgerEntry,
  type MonthlyConfig,
  type RecurringRule,
  type RecurringRuleInput,
  type UniversityFeeEntry,
  type UniversityFeeInput,
  type UniversityFeeSettings,
  type UserAccount,
  type UserAccountInput,
  type UserCategory,
  type UserProfile,
  type WaqasLoanEntry,
  type WaqasLoanInput,
} from '../types';
import { getTodayISO } from '../utils/formatters';
import {
  clearOfflineQueueForUser,
  commitSingleQueueItemToBaseStores,
  enqueueOfflineOperation,
  generateClientUUID,
  markOfflineQueueItemRetry,
  readCachedLedgerSnapshot,
  readOfflineQueue,
  readSyncMeta,
  recomputeAndPersistDerivedCaches,
  writeEntityStores,
  writeSyncMeta,
  type CachedLedgerSnapshot,
  type OfflineSyncQueueItem,
} from './offlineDb';
import { assertCanWrite, isWriteAllowed } from './writeGuard';

export interface SyncStatusState {
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

type SyncListener = (state: SyncStatusState) => void;

const syncListeners = new Set<SyncListener>();
let currentSyncState: SyncStatusState = {
  isSyncing: false,
  pendingCount: 0,
  lastSyncedAt: null,
  lastSyncError: null,
};

const flushLocks = new Map<string, Promise<{ synced: number; remaining: number; error: string | null }>>();

function emitSyncState(patch: Partial<SyncStatusState>): void {
  currentSyncState = { ...currentSyncState, ...patch };
  for (const listener of syncListeners) {
    listener(currentSyncState);
  }
}

export function getSyncStatusSnapshot(): SyncStatusState {
  return currentSyncState;
}

export function subscribeSyncStatus(listener: SyncListener): () => void {
  syncListeners.add(listener);
  listener(currentSyncState);
  return () => {
    syncListeners.delete(listener);
  };
}

export async function refreshSyncStatus(uid: string): Promise<SyncStatusState> {
  const [queue, meta] = await Promise.all([readOfflineQueue(uid), readSyncMeta(uid)]);
  emitSyncState({
    pendingCount: queue.length,
    lastSyncedAt: meta.lastSyncedAt,
    lastSyncError: meta.lastSyncError,
  });
  return currentSyncState;
}

export async function hydrateFromOfflineDb(uid: string): Promise<CachedLedgerSnapshot> {
  const snapshot = await readCachedLedgerSnapshot(uid);
  emitSyncState({
    pendingCount: snapshot.pendingCount,
    lastSyncedAt: snapshot.lastSyncedAt,
    lastSyncError: snapshot.lastSyncError,
  });
  return snapshot;
}

export async function persistCloudCollectionAndOverlay(
  uid: string,
  partial: Partial<{
    profile: UserProfile | null;
    entries: LedgerEntry[];
    loans: WaqasLoanEntry[];
    accounts: UserAccount[];
    categories: UserCategory[];
    monthlyConfigs: Record<string, MonthlyConfig>;
    recurringRules: RecurringRule[];
    universityFees: UniversityFeeEntry[];
    universityFeeSettings: UniversityFeeSettings | null;
    attachments: Record<string, AttachmentRecord>;
  }>
): Promise<CachedLedgerSnapshot> {
  await writeEntityStores(uid, partial);
  const queue = await readOfflineQueue(uid);
  const snapshot = await readCachedLedgerSnapshot(uid);

  await recomputeAndPersistDerivedCaches(uid, {
    entries: snapshot.entries,
    loans: snapshot.loans,
    accounts: snapshot.accounts,
    monthlyConfigs: snapshot.monthlyConfigs,
  });

  if (queue.length === 0) {
    const nowIso = new Date().toISOString();
    await writeSyncMeta({
      uid,
      lastSyncedAt: nowIso,
      lastSyncError: null,
    });
    emitSyncState({
      pendingCount: 0,
      lastSyncedAt: nowIso,
      lastSyncError: null,
    });
    snapshot.lastSyncedAt = nowIso;
    snapshot.lastSyncError = null;
  } else {
    emitSyncState({ pendingCount: queue.length });
  }

  return snapshot;
}

// ---------------------------------------------------------------------------
// Outbox Mutation Helpers (Update Local DB + Queue + Background Flush)
// ---------------------------------------------------------------------------

async function persistOverlayAndNotify(uid: string): Promise<CachedLedgerSnapshot> {
  const snapshot = await readCachedLedgerSnapshot(uid);
  await recomputeAndPersistDerivedCaches(uid, {
    entries: snapshot.entries,
    loans: snapshot.loans,
    accounts: snapshot.accounts,
    monthlyConfigs: snapshot.monthlyConfigs,
  });
  emitSyncState({ pendingCount: snapshot.pendingCount });
  return snapshot;
}

export async function offlineCreateEntry(
  uid: string,
  profile: UserProfile | null,
  input: EntryInput,
  existingEntries: LedgerEntry[]
): Promise<{ entryId: string; snapshot: CachedLedgerSnapshot }> {
  assertCanWrite('create entries');
  const normalized = validateAndNormalizeEntryInput(input);
  const txCode = normalized.txCode || generateNextCode('TX', existingEntries.map((e) => e.txCode));
  const entryId = generateClientUUID();

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'CREATE',
    entityType: 'entry',
    targetPath: `users/${uid}/entries/${entryId}`,
    recordId: entryId,
    payload: {
      ...normalized,
      txCode,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return { entryId, snapshot };
}

export async function offlineUpdateEntry(
  uid: string,
  profile: UserProfile | null,
  entryId: string,
  input: EntryInput
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update entries');
  const normalized = validateAndNormalizeEntryInput(input);

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'entry',
    targetPath: `users/${uid}/entries/${entryId}`,
    recordId: entryId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineDeleteEntry(
  uid: string,
  profile: UserProfile | null,
  entry: Pick<LedgerEntry, 'id' | 'recurringRuleId' | 'date'>
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete entries');
  const parsed = parseRecurringEntryId(entry.id);
  const recurringRuleId = entry.recurringRuleId || parsed?.ruleId || '';
  const occDate = entry.date || parsed?.date || '';

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'entry',
    targetPath: `users/${uid}/entries/${entry.id}`,
    recordId: entry.id,
    payload: {},
    meta: {
      ...(recurringRuleId ? { recurringRuleId } : {}),
      ...(occDate ? { date: occDate } : {}),
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineCreateLoan(
  uid: string,
  profile: UserProfile | null,
  input: WaqasLoanInput,
  existingLoans: WaqasLoanEntry[]
): Promise<{ loanId: string; snapshot: CachedLedgerSnapshot }> {
  assertCanWrite('create loan entries');
  const fallbackCode = generateNextCode(
    'WL',
    existingLoans.map((l) => l.loanCode)
  );
  const normalized = validateAndNormalizeLoanInput(input, fallbackCode);
  const loanId = generateClientUUID();

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'CREATE',
    entityType: 'loan',
    targetPath: `users/${uid}/waqasLoans/${loanId}`,
    recordId: loanId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return { loanId, snapshot };
}

export async function offlineUpdateLoan(
  uid: string,
  profile: UserProfile | null,
  loanId: string,
  input: WaqasLoanInput
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update loan entries');
  const normalized = validateAndNormalizeLoanInput(input, 'WL-001');

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'loan',
    targetPath: `users/${uid}/waqasLoans/${loanId}`,
    recordId: loanId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineDeleteLoan(
  uid: string,
  profile: UserProfile | null,
  loanId: string
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete loan entries');
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'loan',
    targetPath: `users/${uid}/waqasLoans/${loanId}`,
    recordId: loanId,
    payload: {},
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

function normalizeAccountInput(input: UserAccountInput): {
  name: string;
  accountType: AccountType;
  openingBalance: number;
  sortOrder: number;
} {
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
  return { name, accountType, openingBalance, sortOrder };
}

export async function offlineCreateAccount(
  uid: string,
  profile: UserProfile | null,
  input: UserAccountInput
): Promise<{ accountId: string; snapshot: CachedLedgerSnapshot }> {
  assertCanWrite('create accounts');
  const normalized = normalizeAccountInput(input);
  const accountId = generateClientUUID();

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'CREATE',
    entityType: 'account',
    targetPath: `users/${uid}/accounts/${accountId}`,
    recordId: accountId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return { accountId, snapshot };
}

export async function offlineUpdateAccount(
  uid: string,
  profile: UserProfile | null,
  accountId: string,
  input: UserAccountInput
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update accounts');
  const normalized = normalizeAccountInput(input);

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'account',
    targetPath: `users/${uid}/accounts/${accountId}`,
    recordId: accountId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineDeleteAccount(
  uid: string,
  profile: UserProfile | null,
  accountId: string
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete accounts');
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'account',
    targetPath: `users/${uid}/accounts/${accountId}`,
    recordId: accountId,
    payload: {},
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export interface MergeAccountsInput {
  sourceAccountId: string | null;
  sourceAccountName: string;
  sourceOpeningBalance: number;
  targetAccountId: string | null;
  targetName: string;
  targetAccountType: AccountType;
  targetOpeningBalance: number;
  targetSortOrder: number;
}

export async function offlineMergeAccounts(
  uid: string,
  profile: UserProfile | null,
  input: MergeAccountsInput
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('merge accounts');
  const sourceName = input.sourceAccountName
    .trim()
    .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
  const targetName = input.targetName
    .trim()
    .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);

  if (!sourceName || !targetName) {
    throw new Error('Source and target account names are required.');
  }

  const sourceKey = sourceName.toLowerCase();
  const snapshot = await readCachedLedgerSnapshot(uid);
  const combinedOpening =
    Math.round(
      ((Number(input.targetOpeningBalance) || 0) + (Number(input.sourceOpeningBalance) || 0)) *
        100
    ) / 100;
  const normalizedTargetAccount = normalizeAccountInput({
    name: targetName,
    accountType: input.targetAccountType,
    openingBalance: combinedOpening,
    sortOrder: input.targetSortOrder,
  });

  // 1. Update University Fee entries & nested installments (and collect linked expense IDs)
  const uniFeeHandledEntryIds = new Set<string>();
  for (const fee of snapshot.universityFees) {
    const resolvedInstallments = resolveUniversityFeeInstallments(fee);
    const parentMatches = fee.paymentMethod.trim().toLowerCase() === sourceKey;
    const anyInstMatches = resolvedInstallments.some(
      (inst) => inst.paymentMethod.trim().toLowerCase() === sourceKey
    );

    if (!parentMatches && !anyInstMatches) continue;

    const nextInstallments = resolvedInstallments.map((inst) =>
      inst.paymentMethod.trim().toLowerCase() === sourceKey
        ? { ...inst, paymentMethod: targetName }
        : inst
    );

    const feeInput: UniversityFeeInput = {
      challanCode: fee.challanCode,
      semester: fee.semester,
      feeHead: fee.feeHead,
      status: fee.status,
      amount: fee.amount,
      paidAmount: fee.paidAmount,
      date: fee.date,
      dueDate: fee.dueDate || '',
      paymentMethod: parentMatches ? targetName : fee.paymentMethod,
      notes: fee.notes || '',
      ...(fee.attachmentId ? { attachmentId: fee.attachmentId } : {}),
      logAsExpense: fee.logAsExpense,
      ...(fee.linkedEntryId ? { linkedEntryId: fee.linkedEntryId } : {}),
      installments: nextInstallments,
    };

    const normalizedFee = validateAndNormalizeUniversityFeeInput(
      feeInput,
      fee.challanCode || 'UF-001'
    );
    const linkedPayloads = buildLinkedUniversityInstallmentPayloads(normalizedFee, fee.id);
    for (const lp of linkedPayloads) {
      uniFeeHandledEntryIds.add(lp.linkedEntryId);
    }

    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'universityFee',
      targetPath: `users/${uid}/universityFees/${fee.id}`,
      recordId: fee.id,
      payload: { ...normalizedFee },
      timestamp: Date.now(),
    });
  }

  // 2. Update Transactions & Transfers (deleting intra-merged self-transfers that become Target -> Target)
  for (const entry of snapshot.entries) {
    if (uniFeeHandledEntryIds.has(entry.id) && entry.type !== 'transfer') {
      continue;
    }

    const fromMatches = entry.paymentMethod.trim().toLowerCase() === sourceKey;
    const toMatches =
      entry.type === 'transfer' &&
      (entry.transferToAccount || '').trim().toLowerCase() === sourceKey;

    if (!fromMatches && !toMatches) continue;

    const nextFrom = fromMatches ? targetName : entry.paymentMethod;
    const nextTo =
      entry.type === 'transfer'
        ? toMatches
          ? targetName
          : entry.transferToAccount || ''
        : '';

    if (
      entry.type === 'transfer' &&
      nextFrom.trim().toLowerCase() === nextTo.trim().toLowerCase()
    ) {
      const parsed = parseRecurringEntryId(entry.id);
      const recurringRuleId = entry.recurringRuleId || parsed?.ruleId || '';
      const occDate = entry.date || parsed?.date || '';
      await enqueueOfflineOperation({
        idempotencyKey: generateClientUUID(),
        uid,
        operation: 'DELETE',
        entityType: 'entry',
        targetPath: `users/${uid}/entries/${entry.id}`,
        recordId: entry.id,
        payload: {},
        meta: {
          ...(recurringRuleId ? { recurringRuleId } : {}),
          ...(occDate ? { date: occDate } : {}),
        },
        timestamp: Date.now(),
      });
      continue;
    }

    const normalizedEntry = validateAndNormalizeEntryInput({
      txCode: entry.txCode,
      includeInShare: entry.includeInShare !== false,
      recurringRuleId: entry.recurringRuleId,
      type: entry.type,
      amount: entry.amount,
      category: entry.category,
      subcategory: entry.subcategory || '',
      date: entry.date,
      paymentMethod: nextFrom,
      ...(entry.type === 'transfer' ? { transferToAccount: nextTo } : {}),
      ...(entry.attachmentId ? { attachmentId: entry.attachmentId } : {}),
      description: entry.description || '',
    });

    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'entry',
      targetPath: `users/${uid}/entries/${entry.id}`,
      recordId: entry.id,
      payload: { ...normalizedEntry },
      timestamp: Date.now(),
    });
  }

  // 3. Update Waqas Loan entries
  for (const loan of snapshot.loans) {
    if (loan.paymentMethod.trim().toLowerCase() !== sourceKey) continue;
    const normalizedLoan = validateAndNormalizeLoanInput(
      {
        loanCode: loan.loanCode,
        entryType: loan.entryType,
        amount: loan.amount,
        purpose: loan.purpose,
        date: loan.date,
        paymentMethod: targetName,
        description: loan.description || '',
      },
      loan.loanCode || 'WL-001'
    );

    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'loan',
      targetPath: `users/${uid}/waqasLoans/${loan.id}`,
      recordId: loan.id,
      payload: { ...normalizedLoan },
      timestamp: Date.now(),
    });
  }

  // 4. Update Recurring Rules (plus local mirror entries for future occurrences)
  const today = getTodayISO();
  for (const rule of snapshot.recurringRules) {
    if (rule.paymentMethod.trim().toLowerCase() !== sourceKey) continue;
    const normalizedRule = validateAndNormalizeRecurringInput({
      title: rule.title,
      type: rule.type,
      amount: rule.amount,
      category: rule.category,
      subcategory: rule.subcategory || '',
      paymentMethod: targetName,
      description: rule.description || '',
      frequency: rule.frequency,
      interval: rule.interval,
      startDate: rule.startDate,
      endDate: rule.endDate || '',
      forecastMonths: rule.forecastMonths,
      includeInShare: rule.includeInShare !== false,
      active: rule.active,
    });

    const localEntries: LedgerEntry[] = [];
    if (rule.active) {
      const desc = (normalizedRule.description || normalizedRule.title)
        .trim()
        .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
      for (const entry of snapshot.entries) {
        if (
          (entry.recurringRuleId === rule.id || entry.id.startsWith(`rec_${rule.id}_`)) &&
          entry.date >= today
        ) {
          localEntries.push({
            ...entry,
            paymentMethod: targetName,
            description: desc,
          });
        }
      }
    }

    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'recurring',
      targetPath: `users/${uid}/recurringRules/${rule.id}`,
      recordId: rule.id,
      payload: {
        ...normalizedRule,
        skippedDates: rule.skippedDates || [],
      },
      meta: {
        existingRule: rule,
        localEntries,
      },
      timestamp: Date.now(),
    });
  }

  // 5. Combine & persist Target account, and remove Source account
  if (input.targetAccountId) {
    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'account',
      targetPath: `users/${uid}/accounts/${input.targetAccountId}`,
      recordId: input.targetAccountId,
      payload: { ...normalizedTargetAccount },
      timestamp: Date.now(),
    });
    if (input.sourceAccountId && input.sourceAccountId !== input.targetAccountId) {
      await enqueueOfflineOperation({
        idempotencyKey: generateClientUUID(),
        uid,
        operation: 'DELETE',
        entityType: 'account',
        targetPath: `users/${uid}/accounts/${input.sourceAccountId}`,
        recordId: input.sourceAccountId,
        payload: {},
        timestamp: Date.now(),
      });
    }
  } else if (input.sourceAccountId) {
    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'account',
      targetPath: `users/${uid}/accounts/${input.sourceAccountId}`,
      recordId: input.sourceAccountId,
      payload: { ...normalizedTargetAccount },
      timestamp: Date.now(),
    });
  } else {
    const newAccountId = generateClientUUID();
    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'CREATE',
      entityType: 'account',
      targetPath: `users/${uid}/accounts/${newAccountId}`,
      recordId: newAccountId,
      payload: { ...normalizedTargetAccount },
      timestamp: Date.now(),
    });
  }

  const nextSnapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return nextSnapshot;
}

export async function offlineMigrateTransferPairs(
  uid: string,
  profile: UserProfile | null,
  pairs: DetectedLegacyTransferPair[]
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('migrate transfers');
  if (pairs.length === 0) {
    return readCachedLedgerSnapshot(uid);
  }

  for (const { outEntry, inEntry, mergedInput } of pairs) {
    const normalized = validateAndNormalizeEntryInput(mergedInput);
    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'UPDATE',
      entityType: 'entry',
      targetPath: `users/${uid}/entries/${outEntry.id}`,
      recordId: outEntry.id,
      payload: { ...normalized },
      timestamp: Date.now(),
    });
    await enqueueOfflineOperation({
      idempotencyKey: generateClientUUID(),
      uid,
      operation: 'DELETE',
      entityType: 'entry',
      targetPath: `users/${uid}/entries/${inEntry.id}`,
      recordId: inEntry.id,
      payload: {},
      timestamp: Date.now(),
    });
  }

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

function buildLocalRecurringEntries(
  uid: string,
  rule: RecurringRule,
  existingEntries: LedgerEntry[],
  targetMonthKey?: string
): LedgerEntry[] {
  if (!rule.active) return [];
  const horizonEnd = getRuleHorizonEndDate(rule, targetMonthKey);
  const skipped = new Set(rule.skippedDates || []);
  const dates = generateOccurrenceDatesForRule(rule, horizonEnd);
  const existingMap = new Map(existingEntries.map((e) => [e.id, e]));
  const txCodes = existingEntries.map((e) => e.txCode);
  const desc = (rule.description || rule.title).trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const generated: LedgerEntry[] = [];

  for (const occDate of dates) {
    if (skipped.has(occDate)) continue;
    const id = buildDeterministicRecurringEntryId(rule.id, occDate);
    if (existingMap.has(id)) continue;
    const txCode = generateNextCode('TX', txCodes);
    txCodes.push(txCode);
    generated.push({
      id,
      ownerId: uid,
      txCode,
      includeInShare: rule.includeInShare,
      recurringRuleId: rule.id,
      type: rule.type,
      amount: rule.amount,
      category: rule.category,
      subcategory: rule.subcategory || '',
      date: occDate,
      monthKey: occDate.slice(0, 7),
      paymentMethod: rule.paymentMethod,
      description: desc,
    });
  }
  return generated;
}

export async function offlineCreateRecurringRule(
  uid: string,
  profile: UserProfile | null,
  input: RecurringRuleInput,
  existingEntries: LedgerEntry[],
  targetMonthKey?: string
): Promise<{ ruleId: string; snapshot: CachedLedgerSnapshot }> {
  assertCanWrite('create recurring rules');
  const normalized = validateAndNormalizeRecurringInput(input);
  const ruleId = generateClientUUID();
  const createdRule: RecurringRule = {
    id: ruleId,
    ownerId: uid,
    ...normalized,
    skippedDates: [],
  };
  const localEntries = buildLocalRecurringEntries(uid, createdRule, existingEntries, targetMonthKey);

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'CREATE',
    entityType: 'recurring',
    targetPath: `users/${uid}/recurringRules/${ruleId}`,
    recordId: ruleId,
    payload: { ...normalized, skippedDates: [] },
    meta: {
      targetMonthKey,
      localEntries,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return { ruleId, snapshot };
}

export async function offlineUpdateRecurringRule(
  uid: string,
  profile: UserProfile | null,
  ruleId: string,
  existingRule: RecurringRule,
  input: RecurringRuleInput,
  existingEntries: LedgerEntry[],
  targetMonthKey?: string
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update recurring rules');
  const normalized = validateAndNormalizeRecurringInput(input);
  const updatedRule: RecurringRule = {
    ...existingRule,
    ...normalized,
    id: ruleId,
    ownerId: uid,
  };
  const today = getTodayISO();
  const horizonEnd = getRuleHorizonEndDate(normalized, targetMonthKey);
  const skipped = new Set(existingRule.skippedDates || []);
  const desiredDates = normalized.active
    ? new Set(generateOccurrenceDatesForRule(normalized, horizonEnd).filter((d) => !skipped.has(d)))
    : new Set<string>();

  const linked = existingEntries.filter(
    (e) => e.recurringRuleId === ruleId || e.id.startsWith(`rec_${ruleId}_`)
  );
  const removedEntryIds: string[] = [];
  const localEntries: LedgerEntry[] = [];
  const desc = (normalized.description || normalized.title)
    .trim()
    .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

  for (const entry of linked) {
    if (entry.date < today) continue;
    if (!desiredDates.has(entry.date)) {
      removedEntryIds.push(entry.id);
    } else {
      localEntries.push({
        ...entry,
        includeInShare: normalized.includeInShare,
        type: normalized.type,
        amount: normalized.amount,
        category: normalized.category,
        subcategory: normalized.subcategory,
        paymentMethod: normalized.paymentMethod,
        description: desc,
      });
    }
  }

  const extraNew = buildLocalRecurringEntries(uid, updatedRule, existingEntries, targetMonthKey);
  localEntries.push(...extraNew);

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'recurring',
    targetPath: `users/${uid}/recurringRules/${ruleId}`,
    recordId: ruleId,
    payload: {
      ...normalized,
      skippedDates: existingRule.skippedDates || [],
    },
    meta: {
      targetMonthKey,
      existingRule,
      removedEntryIds,
      localEntries,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineToggleRecurringActive(
  uid: string,
  profile: UserProfile | null,
  rule: RecurringRule,
  active: boolean,
  existingEntries: LedgerEntry[],
  targetMonthKey?: string
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('toggle recurring rules');
  const nextRule: RecurringRule = { ...rule, active };
  const localEntries = active
    ? buildLocalRecurringEntries(uid, nextRule, existingEntries, targetMonthKey)
    : [];

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'recurring',
    targetPath: `users/${uid}/recurringRules/${rule.id}`,
    recordId: rule.id,
    payload: { active },
    meta: {
      toggleOnly: true,
      rule,
      targetMonthKey,
      localEntries,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineDeleteRecurringRule(
  uid: string,
  profile: UserProfile | null,
  ruleId: string,
  deleteFutureEntries: boolean
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete recurring rules');
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'recurring',
    targetPath: `users/${uid}/recurringRules/${ruleId}`,
    recordId: ruleId,
    payload: {},
    meta: {
      deleteFutureEntries,
      today: getTodayISO(),
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineSaveMonthlyConfig(
  uid: string,
  profile: UserProfile | null,
  monthKey: string,
  openingBalance: number,
  categoryBudgets: Record<string, number>
): Promise<CachedLedgerSnapshot> {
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
  const cleanedBudgets: Record<string, number> = {};
  for (const [k, v] of Object.entries(categoryBudgets).slice(0, VALIDATION_LIMITS.MAX_BUDGET_KEYS)) {
    const cleanKey = k.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
    const num = Number(v);
    if (cleanKey && Number.isFinite(num) && num >= 0 && num <= VALIDATION_LIMITS.AMOUNT_MAX) {
      cleanedBudgets[cleanKey] = Math.round(num * 100) / 100;
    }
  }

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'monthlyConfig',
    targetPath: `users/${uid}/monthlyConfigs/${monthKey}`,
    recordId: monthKey,
    payload: {
      monthKey,
      openingBalance: safeOpening,
      categoryBudgets: cleanedBudgets,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineAddCategory(
  uid: string,
  profile: UserProfile | null,
  input: { name: string; type: CategoryType; subcategories: string[]; sortOrder: number }
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('add categories');
  const name = input.name.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
  if (!name) throw new Error('Category name cannot be empty.');
  const catId = generateClientUUID();

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'CREATE',
    entityType: 'category',
    targetPath: `users/${uid}/categories/${catId}`,
    recordId: catId,
    payload: {
      name,
      type: input.type === 'income' ? 'income' : 'expense',
      subcategories: input.subcategories.map((s) => s.trim()).filter(Boolean),
      sortOrder: input.sortOrder,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineUpdateCategory(
  uid: string,
  profile: UserProfile | null,
  categoryId: string,
  input: { name: string; type: CategoryType; subcategories: string[]; sortOrder: number }
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update categories');
  const name = input.name.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
  if (!name) throw new Error('Category name cannot be empty.');

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'category',
    targetPath: `users/${uid}/categories/${categoryId}`,
    recordId: categoryId,
    payload: {
      name,
      type: input.type === 'income' ? 'income' : 'expense',
      subcategories: input.subcategories.map((s) => s.trim()).filter(Boolean),
      sortOrder: input.sortOrder,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineDeleteCategory(
  uid: string,
  profile: UserProfile | null,
  categoryId: string
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete categories');
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'category',
    targetPath: `users/${uid}/categories/${categoryId}`,
    recordId: categoryId,
    payload: {},
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineUpdatePreferences(
  uid: string,
  profile: UserProfile,
  updates: { displayName: string; ledgerTitle: string }
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update ledger preferences');
  const displayName = updates.displayName.trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const ledgerTitle = updates.ledgerTitle.trim().slice(0, VALIDATION_LIMITS.LEDGER_TITLE_MAX);
  if (displayName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Display name cannot be empty.');
  }
  if (ledgerTitle.length < VALIDATION_LIMITS.LEDGER_TITLE_MIN) {
    throw new Error('Ledger title cannot be empty.');
  }

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'profile',
    targetPath: `users/${uid}`,
    recordId: uid,
    payload: {
      displayName,
      ledgerTitle,
      currency: DEFAULT_CURRENCY,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineCreateUniversityFee(
  uid: string,
  profile: UserProfile | null,
  input: UniversityFeeInput,
  existingFees: UniversityFeeEntry[]
): Promise<{ feeId: string; snapshot: CachedLedgerSnapshot }> {
  assertCanWrite('create university fee records');
  const fallbackCode = generateNextCode(
    'UF',
    existingFees.map((f) => f.challanCode)
  );
  const normalized = validateAndNormalizeUniversityFeeInput(input, fallbackCode);
  const feeId = generateClientUUID();

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'CREATE',
    entityType: 'universityFee',
    targetPath: `users/${uid}/universityFees/${feeId}`,
    recordId: feeId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return { feeId, snapshot };
}

export async function offlineUpdateUniversityFee(
  uid: string,
  profile: UserProfile | null,
  feeId: string,
  input: UniversityFeeInput
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update university fee records');
  const normalized = validateAndNormalizeUniversityFeeInput(input, 'UF-001');

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'universityFee',
    targetPath: `users/${uid}/universityFees/${feeId}`,
    recordId: feeId,
    payload: { ...normalized },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineDeleteUniversityFee(
  uid: string,
  profile: UserProfile | null,
  fee: Pick<UniversityFeeEntry, 'id' | 'linkedEntryId' | 'installments'>
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete university fee records');
  const linkedSet = new Set<string>();
  if (fee.linkedEntryId) linkedSet.add(fee.linkedEntryId);
  if (Array.isArray(fee.installments)) {
    for (const inst of fee.installments) {
      if (inst?.linkedEntryId) linkedSet.add(inst.linkedEntryId);
    }
  }
  const linkedEntryIds = Array.from(linkedSet);

  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'universityFee',
    targetPath: `users/${uid}/universityFees/${fee.id}`,
    recordId: fee.id,
    payload: {},
    meta: {
      ...(fee.linkedEntryId ? { linkedEntryId: fee.linkedEntryId } : {}),
      ...(linkedEntryIds.length > 0 ? { linkedEntryIds } : {}),
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineSaveUniversityFeeSettings(
  uid: string,
  profile: UserProfile | null,
  input: Omit<UniversityFeeSettings, 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('update university fee settings');
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'UPDATE',
    entityType: 'universityFeeSettings',
    targetPath: `users/${uid}/universityFeeSettings/default`,
    recordId: 'default',
    payload: { ...input },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function offlineSaveAttachment(
  uid: string,
  profile: UserProfile | null,
  record: {
    id?: string;
    parentType: AttachmentParentType;
    parentId: string;
    dataUrl: string;
    width: number;
    height: number;
    sizeBytes: number;
  }
): Promise<{ attachmentId: string; snapshot: CachedLedgerSnapshot }> {
  assertCanWrite('save receipt attachments');
  const attachmentId = record.id || generateClientUUID();
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: record.id ? 'UPDATE' : 'CREATE',
    entityType: 'attachment',
    targetPath: `users/${uid}/attachments/${attachmentId}`,
    recordId: attachmentId,
    payload: {
      id: attachmentId,
      ownerId: uid,
      parentType: record.parentType,
      parentId: record.parentId,
      mimeType: 'image/jpeg',
      dataUrl: record.dataUrl,
      width: record.width,
      height: record.height,
      sizeBytes: record.sizeBytes,
    },
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return { attachmentId, snapshot };
}

export async function offlineDeleteAttachment(
  uid: string,
  profile: UserProfile | null,
  attachmentId: string
): Promise<CachedLedgerSnapshot> {
  assertCanWrite('delete receipt attachments');
  await enqueueOfflineOperation({
    idempotencyKey: generateClientUUID(),
    uid,
    operation: 'DELETE',
    entityType: 'attachment',
    targetPath: `users/${uid}/attachments/${attachmentId}`,
    recordId: attachmentId,
    payload: {},
    timestamp: Date.now(),
  });

  const snapshot = await persistOverlayAndNotify(uid);
  void triggerAutoFlush(uid, profile);
  return snapshot;
}

export async function clearOfflineStorageAfterVaultWipe(uid: string): Promise<void> {
  assertCanWrite('wipe vault storage');
  await clearOfflineQueueForUser(uid);
  await writeEntityStores(uid, {
    entries: [],
    loans: [],
    accounts: [],
    monthlyConfigs: {},
    recurringRules: [],
    universityFees: [],
    attachments: {},
  });
  const nowIso = new Date().toISOString();
  await writeSyncMeta({ uid, lastSyncedAt: nowIso, lastSyncError: null });
  emitSyncState({ pendingCount: 0, lastSyncedAt: nowIso, lastSyncError: null });
}

// ---------------------------------------------------------------------------
// FIFO Outbox Flusher (Runs on Reconnect, App Resume, Startup & Manual Sync)
// ---------------------------------------------------------------------------

async function executeQueuedItem(
  uid: string,
  profile: UserProfile | null,
  item: OfflineSyncQueueItem,
  currentSnapshot: CachedLedgerSnapshot
): Promise<void> {
  const p = item.payload || {};

  switch (item.entityType) {
    case 'entry': {
      if (item.operation === 'CREATE') {
        await addEntry(
          uid,
          profile,
          p as unknown as EntryInput,
          currentSnapshot.entries,
          item.recordId
        );
      } else if (item.operation === 'UPDATE') {
        await updateEntry(uid, profile, item.recordId, p as unknown as EntryInput);
      } else {
        await deleteEntry(uid, profile, item.recordId, {
          recurringRuleId:
            typeof item.meta?.recurringRuleId === 'string' ? item.meta.recurringRuleId : undefined,
          date: typeof item.meta?.date === 'string' ? item.meta.date : undefined,
        });
      }
      break;
    }
    case 'loan': {
      if (item.operation === 'CREATE') {
        await addWaqasLoan(
          uid,
          profile,
          p as unknown as WaqasLoanInput,
          currentSnapshot.loans,
          item.recordId
        );
      } else if (item.operation === 'UPDATE') {
        await updateWaqasLoan(uid, profile, item.recordId, p as unknown as WaqasLoanInput);
      } else {
        await deleteWaqasLoan(uid, profile, item.recordId);
      }
      break;
    }
    case 'account': {
      if (item.operation === 'CREATE') {
        await addUserAccount(uid, p as unknown as UserAccountInput, item.recordId);
      } else if (item.operation === 'UPDATE') {
        await updateUserAccount(uid, item.recordId, p as unknown as UserAccountInput);
      } else {
        await deleteUserAccount(uid, item.recordId);
      }
      break;
    }
    case 'recurring': {
      if (item.operation === 'CREATE') {
        const targetMonthKey =
          typeof item.meta?.targetMonthKey === 'string' ? item.meta.targetMonthKey : undefined;
        await addRecurringRule(
          uid,
          profile,
          p as unknown as RecurringRuleInput,
          currentSnapshot.entries,
          targetMonthKey,
          item.recordId
        );
      } else if (item.operation === 'UPDATE') {
        const targetMonthKey =
          typeof item.meta?.targetMonthKey === 'string' ? item.meta.targetMonthKey : undefined;
        if (item.meta?.toggleOnly && item.meta?.rule) {
          await toggleRecurringRuleActive(
            uid,
            profile,
            item.meta.rule as RecurringRule,
            Boolean(p.active),
            currentSnapshot.entries,
            targetMonthKey
          );
        } else {
          const fallbackRule =
            (item.meta?.existingRule as RecurringRule | undefined) ||
            currentSnapshot.recurringRules.find((r) => r.id === item.recordId) ||
            ({
              id: item.recordId,
              ownerId: uid,
              ...(p as unknown as RecurringRuleInput),
              skippedDates: [],
            } as RecurringRule);
          await updateRecurringRule(
            uid,
            profile,
            item.recordId,
            fallbackRule,
            p as unknown as RecurringRuleInput,
            currentSnapshot.entries,
            targetMonthKey
          );
        }
      } else {
        await deleteRecurringRule(
          uid,
          profile,
          item.recordId,
          Boolean(item.meta?.deleteFutureEntries),
          currentSnapshot.entries
        );
      }
      break;
    }
    case 'monthlyConfig': {
      if (item.operation !== 'DELETE') {
        await saveMonthlyConfig(
          uid,
          profile,
          item.recordId,
          Number(p.openingBalance) || 0,
          (p.categoryBudgets as Record<string, number>) || {}
        );
      }
      break;
    }
    case 'category': {
      if (item.operation === 'CREATE') {
        await addUserCategory(
          uid,
          p as unknown as {
            name: string;
            type: CategoryType;
            subcategories: string[];
            sortOrder: number;
          },
          item.recordId
        );
      } else if (item.operation === 'UPDATE') {
        await updateUserCategory(
          uid,
          item.recordId,
          p as unknown as {
            name: string;
            type: CategoryType;
            subcategories: string[];
            sortOrder: number;
          }
        );
      } else {
        await deleteUserCategory(uid, item.recordId);
      }
      break;
    }
    case 'profile': {
      if (profile && item.operation === 'UPDATE') {
        await updateLedgerPreferences(uid, profile, {
          displayName: String(p.displayName || profile.displayName),
          ledgerTitle: String(p.ledgerTitle || profile.ledgerTitle),
        });
      }
      break;
    }
    case 'universityFee': {
      if (item.operation === 'CREATE') {
        await addUniversityFee(
          uid,
          profile,
          p as unknown as UniversityFeeInput,
          currentSnapshot.universityFees,
          item.recordId
        );
      } else if (item.operation === 'UPDATE') {
        await updateUniversityFee(
          uid,
          profile,
          item.recordId,
          p as unknown as UniversityFeeInput
        );
      } else {
        const metaLinkedIds = Array.isArray(item.meta?.linkedEntryIds)
          ? (item.meta.linkedEntryIds.filter((v): v is string => typeof v === 'string'))
          : typeof item.meta?.linkedEntryId === 'string'
            ? item.meta.linkedEntryId
            : undefined;
        await deleteUniversityFee(
          uid,
          profile,
          item.recordId,
          metaLinkedIds
        );
      }
      break;
    }
    case 'universityFeeSettings': {
      if (item.operation !== 'DELETE') {
        await saveUniversityFeeSettings(
          uid,
          p as unknown as Omit<UniversityFeeSettings, 'ownerId' | 'createdAt' | 'updatedAt'>
        );
      }
      break;
    }
    case 'attachment': {
      if (item.operation === 'DELETE') {
        await deleteAttachmentRecord(uid, item.recordId);
      } else {
        await saveAttachmentRecord(uid, {
          id: item.recordId,
          parentType: (p.parentType as AttachmentParentType) || 'entry',
          parentId: String(p.parentId || item.recordId),
          dataUrl: String(p.dataUrl || ''),
          width: Number(p.width) || 1,
          height: Number(p.height) || 1,
          sizeBytes: Number(p.sizeBytes) || 1,
        });
      }
      break;
    }
  }
}

export async function flushOfflineSyncQueue(
  uid: string,
  profile: UserProfile | null
): Promise<{ synced: number; remaining: number; error: string | null }> {
  if (!isWriteAllowed()) {
    return { synced: 0, remaining: 0, error: null };
  }
  const existingLock = flushLocks.get(uid);
  if (existingLock) return existingLock;

  const task = (async () => {
    const queue = await readOfflineQueue(uid);
    if (queue.length === 0) {
      const meta = await readSyncMeta(uid);
      emitSyncState({
        isSyncing: false,
        pendingCount: 0,
        lastSyncedAt: meta.lastSyncedAt,
        lastSyncError: null,
      });
      return { synced: 0, remaining: 0, error: null };
    }

    const online = await getNetworkOnlineStatus();
    if (!online) {
      emitSyncState({
        isSyncing: false,
        pendingCount: queue.length,
      });
      return { synced: 0, remaining: queue.length, error: null };
    }

    emitSyncState({
      isSyncing: true,
      pendingCount: queue.length,
      lastSyncError: null,
    });

    let synced = 0;
    let lastError: string | null = null;
    const ordered = [...queue].sort((a, b) => a.seq - b.seq || a.timestamp - b.timestamp);

    for (let i = 0; i < ordered.length; i++) {
      const item = ordered[i];
      const stillOnline = await getNetworkOnlineStatus();
      if (!stillOnline) {
        break;
      }

      try {
        const snapshot = await readCachedLedgerSnapshot(uid);
        await executeQueuedItem(uid, profile, item, snapshot);
        await commitSingleQueueItemToBaseStores(uid, item);

        synced += 1;
        const remainingNow = ordered.length - (i + 1);
        emitSyncState({ pendingCount: remainingNow });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err || 'Sync error');
        await markOfflineQueueItemRetry(item.queueId, message);
        lastError = isLikelyOfflineError(err)
          ? 'Waiting for internet connection to finish syncing.'
          : message;
        await writeSyncMeta({
          uid,
          lastSyncedAt: currentSyncState.lastSyncedAt,
          lastSyncError: lastError,
        });
        break;
      }
    }

    const remainingQueue = await readOfflineQueue(uid);
    let nextLastSyncedAt = currentSyncState.lastSyncedAt;
    if (synced > 0 || remainingQueue.length === 0) {
      nextLastSyncedAt = new Date().toISOString();
    }

    await writeSyncMeta({
      uid,
      lastSyncedAt: nextLastSyncedAt,
      lastSyncError: remainingQueue.length === 0 ? null : lastError,
    });

    emitSyncState({
      isSyncing: false,
      pendingCount: remainingQueue.length,
      lastSyncedAt: nextLastSyncedAt,
      lastSyncError: remainingQueue.length === 0 ? null : lastError,
    });

    return {
      synced,
      remaining: remainingQueue.length,
      error: remainingQueue.length === 0 ? null : lastError,
    };
  })();

  flushLocks.set(uid, task);
  try {
    return await task;
  } finally {
    if (flushLocks.get(uid) === task) {
      flushLocks.delete(uid);
    }
  }
}

function triggerAutoFlush(uid: string, profile: UserProfile | null): void {
  void getNetworkOnlineStatus().then((online) => {
    if (online) {
      void flushOfflineSyncQueue(uid, profile);
    }
  });
}
