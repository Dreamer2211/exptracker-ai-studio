import type {
  AttachmentRecord,
  LedgerEntry,
  MonthlyConfig,
  RecurringRule,
  UniversityFeeEntry,
  UniversityFeeSettings,
  UserAccount,
  UserCategory,
  UserProfile,
  UserRole,
  ViewerPermissions,
  WaqasLoanEntry,
} from '../types';
import { normalizeViewerPermissions } from '../types';
import { assertCanWrite } from './writeGuard';
import {
  buildLinkedUniversityInstallmentPayloads,
  computeAccountSummaries,
  computeWaqasLoanLedger,
  normalizeUniversityFeeRecord,
} from './ledgerService';

const DB_NAME = 'exptracker_offline_db';
const DB_VERSION = 2;
const AUTH_HINT_KEY = 'exptracker_offline_auth_hint_v1';
const CACHED_USER_KEY = 'exptracker_cached_user';

export type OfflineQueueOperation = 'CREATE' | 'UPDATE' | 'DELETE';
export type OfflineQueueEntityType =
  | 'entry'
  | 'loan'
  | 'account'
  | 'recurring'
  | 'monthlyConfig'
  | 'category'
  | 'profile'
  | 'universityFee'
  | 'universityFeeSettings'
  | 'attachment';

export interface OfflineSyncQueueItem {
  queueId: string;
  seq: number;
  idempotencyKey: string;
  uid: string;
  operation: OfflineQueueOperation;
  entityType: OfflineQueueEntityType;
  targetPath: string;
  recordId: string;
  payload: Record<string, unknown>;
  meta?: Record<string, unknown>;
  timestamp: number;
  retryCount: number;
  lastError?: string;
}

export interface OfflineAuthHint {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  savedAt: number;
  role?: UserRole;
  activeLedgerUid?: string;
  ownerEmail?: string;
  viewerLabel?: string;
  viewerPermissions?: ViewerPermissions;
}

export interface CachedUserSnapshot {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  lastLoginAt: number;
  role?: UserRole;
  activeLedgerUid?: string;
  ownerEmail?: string;
  viewerLabel?: string;
  viewerPermissions?: ViewerPermissions;
}

export interface CachedMonthSummary {
  monthKey: string;
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  netCashflow: number;
  closingBalance: number;
  entryCount: number;
}

export interface CachedSummaryData {
  uid: string;
  months: Record<string, CachedMonthSummary>;
  loanSummary: {
    totalLent: number;
    totalRepaid: number;
    outstandingBalance: number;
    count: number;
  };
  totalAccountsBalance: number;
  updatedAt: number;
}

export interface CachedCategoryBreakdownRow {
  category: string;
  amount: number;
  budget: number;
  pctOfBudget: number | null;
  count: number;
}

export interface CachedMonthBreakdown {
  monthKey: string;
  expenseTotal: number;
  incomeTotal: number;
  expenseCategories: CachedCategoryBreakdownRow[];
  incomeCategories: CachedCategoryBreakdownRow[];
}

export interface CachedBreakdownData {
  uid: string;
  months: Record<string, CachedMonthBreakdown>;
  updatedAt: number;
}

export interface OfflineSyncMeta {
  uid: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

export interface CachedLedgerSnapshot {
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
  summaryCache: CachedSummaryData | null;
  breakdownCache: CachedBreakdownData | null;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

const STORES = {
  TRANSACTIONS: 'transactions',
  WAQAS_LOANS: 'waqas_loans',
  ACCOUNTS: 'accounts',
  RECURRING_RULES: 'recurring_rules',
  CATEGORIES: 'categories',
  MONTHLY_CONFIGS: 'monthly_configs',
  UNIVERSITY_FEES: 'university_fees',
  UNIVERSITY_FEE_SETTINGS: 'university_fee_settings',
  ATTACHMENTS: 'attachments',
  SUMMARY_CACHE: 'summary_cache',
  BREAKDOWN_CACHE: 'breakdown_cache',
  USER_PROFILES: 'user_profiles',
  SYNC_QUEUE: 'offline_sync_queue',
  SYNC_META: 'sync_meta',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

// In-memory fallback for Node/test environments without IndexedDB
const memoryStores = new Map<string, Map<string, unknown>>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let monotonicSeqCounter = Date.now() * 1000;

function nextQueueSeq(): number {
  const nowFloor = Date.now() * 1000;
  monotonicSeqCounter = Math.max(monotonicSeqCounter + 1, nowFloor);
  return monotonicSeqCounter;
}

export function generateClientUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function sanitizeForIdb<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString() as unknown as T;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        const d = (obj.toDate as () => Date)();
        return (d instanceof Date ? d.toISOString() : null) as unknown as T;
      } catch {
        return null as unknown as T;
      }
    }
    if (
      typeof obj.seconds === 'number' &&
      typeof obj.nanoseconds === 'number' &&
      Object.keys(obj).length <= 3
    ) {
      return new Date(obj.seconds * 1000).toISOString() as unknown as T;
    }
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeForIdb(item)) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'function' || v === undefined) continue;
      out[k] = sanitizeForIdb(v);
    }
    return out as T;
  }
  return null as unknown as T;
}

function getMemStore(storeName: StoreName): Map<string, unknown> {
  let store = memoryStores.get(storeName);
  if (!store) {
    store = new Map<string, unknown>();
    memoryStores.set(storeName, store);
  }
  return store;
}

async function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of Object.values(STORES)) {
          if (name === STORES.SYNC_QUEUE) {
            if (!db.objectStoreNames.contains(name)) {
              const queueStore = db.createObjectStore(name, { keyPath: 'queueId' });
              queueStore.createIndex('by_uid', 'uid', { unique: false });
              queueStore.createIndex('by_uid_seq', ['uid', 'seq'], { unique: false });
            }
          } else if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'uid' });
          }
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet<T>(storeName: StoreName, key: string): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) {
    return (getMemStore(storeName).get(key) as T | undefined) ?? null;
  }
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T extends Record<string, unknown>>(
  storeName: StoreName,
  value: T
): Promise<void> {
  const clean = sanitizeForIdb(value);
  const db = await openOfflineDb();
  if (!db) {
    const key = String(clean.queueId ?? clean.uid ?? '');
    getMemStore(storeName).set(key, clean);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(clean);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    } catch (err) {
      reject(err);
    }
  });
}

async function idbDelete(storeName: StoreName, key: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    getMemStore(storeName).delete(key);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    } catch (err) {
      reject(err);
    }
  });
}

async function idbGetAllByUid(storeName: StoreName, uid: string): Promise<OfflineSyncQueueItem[]> {
  const db = await openOfflineDb();
  if (!db) {
    const items: OfflineSyncQueueItem[] = [];
    for (const val of getMemStore(storeName).values()) {
      const item = val as OfflineSyncQueueItem;
      if (item.uid === uid) items.push(item);
    }
    return items.sort((a, b) => a.seq - b.seq || a.timestamp - b.timestamp);
  }
  return new Promise<OfflineSyncQueueItem[]>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const index = store.index('by_uid');
      const req = index.getAll(uid);
      req.onsuccess = () => {
        const list = ((req.result as OfflineSyncQueueItem[]) || []).sort(
          (a, b) => a.seq - b.seq || a.timestamp - b.timestamp
        );
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

// ---------------------------------------------------------------------------
// Offline Auth Session Hint Helpers
// ---------------------------------------------------------------------------

export function saveCachedUserSnapshot(snapshot: CachedUserSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CACHED_USER_KEY, JSON.stringify(snapshot));
    localStorage.setItem(
      AUTH_HINT_KEY,
      JSON.stringify({
        uid: snapshot.uid,
        email: snapshot.email,
        displayName: snapshot.displayName,
        photoURL: snapshot.photoURL,
        savedAt: snapshot.lastLoginAt,
        role: snapshot.role,
        activeLedgerUid: snapshot.activeLedgerUid,
        ownerEmail: snapshot.ownerEmail,
        viewerLabel: snapshot.viewerLabel,
        viewerPermissions: snapshot.viewerPermissions,
      })
    );
  } catch {
    // ignore quota errors
  }
}

export function getCachedUserSnapshot(): CachedUserSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY) || localStorage.getItem(AUTH_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedUserSnapshot & OfflineAuthHint>;
    if (!parsed.uid || typeof parsed.uid !== 'string') return null;
    return {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : '',
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Personal User',
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : '',
      lastLoginAt:
        typeof parsed.lastLoginAt === 'number'
          ? parsed.lastLoginAt
          : typeof parsed.savedAt === 'number'
            ? parsed.savedAt
            : Date.now(),
      role: parsed.role === 'viewer' ? 'viewer' : 'owner',
      activeLedgerUid:
        typeof parsed.activeLedgerUid === 'string' && parsed.activeLedgerUid
          ? parsed.activeLedgerUid
          : parsed.uid,
      ownerEmail: typeof parsed.ownerEmail === 'string' ? parsed.ownerEmail : undefined,
      viewerLabel: typeof parsed.viewerLabel === 'string' ? parsed.viewerLabel : undefined,
      viewerPermissions: parsed.viewerPermissions
        ? normalizeViewerPermissions(parsed.viewerPermissions)
        : undefined,
    };
  } catch {
    return null;
  }
}

export function clearCachedUserSnapshot(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CACHED_USER_KEY);
    localStorage.removeItem(AUTH_HINT_KEY);
  } catch {
    // ignore
  }
}

export function saveOfflineAuthHint(hint: OfflineAuthHint): void {
  saveCachedUserSnapshot({
    uid: hint.uid,
    email: hint.email,
    displayName: hint.displayName,
    photoURL: hint.photoURL || '',
    lastLoginAt: hint.savedAt,
    role: hint.role,
    activeLedgerUid: hint.activeLedgerUid,
    ownerEmail: hint.ownerEmail,
    viewerLabel: hint.viewerLabel,
    viewerPermissions: hint.viewerPermissions,
  });
}

export function getOfflineAuthHint(): OfflineAuthHint | null {
  const cached = getCachedUserSnapshot();
  if (!cached) return null;
  return {
    uid: cached.uid,
    email: cached.email,
    displayName: cached.displayName,
    photoURL: cached.photoURL,
    savedAt: cached.lastLoginAt,
    role: cached.role,
    activeLedgerUid: cached.activeLedgerUid,
    ownerEmail: cached.ownerEmail,
    viewerLabel: cached.viewerLabel,
    viewerPermissions: cached.viewerPermissions,
  };
}

export function clearOfflineAuthHint(): void {
  clearCachedUserSnapshot();
}

// ---------------------------------------------------------------------------
// Summary & Breakdown Cache Computation
// ---------------------------------------------------------------------------

export function computeSummaryAndBreakdownCaches(
  uid: string,
  entries: LedgerEntry[],
  loans: WaqasLoanEntry[],
  accounts: UserAccount[],
  monthlyConfigs: Record<string, MonthlyConfig>
): {
  summaryCache: CachedSummaryData;
  breakdownCache: CachedBreakdownData;
} {
  const monthKeys = new Set<string>(Object.keys(monthlyConfigs));
  for (const entry of entries) {
    if (entry.monthKey) monthKeys.add(entry.monthKey);
  }

  const summaryMonths: Record<string, CachedMonthSummary> = {};
  const breakdownMonths: Record<string, CachedMonthBreakdown> = {};

  for (const monthKey of monthKeys) {
    const cfg = monthlyConfigs[monthKey];
    const openingBalance = Number(cfg?.openingBalance) || 0;
    const budgets = cfg?.categoryBudgets || {};
    const mEntries = entries.filter((e) => e.monthKey === monthKey);

    let totalIncome = 0;
    let totalExpense = 0;
    const expenseMap = new Map<string, { amount: number; count: number }>();
    const incomeMap = new Map<string, { amount: number; count: number }>();

    for (const entry of mEntries) {
      if (entry.type === 'transfer' || entry.category.trim().toLowerCase() === 'transfer') {
        continue;
      }
      if (entry.type === 'income') {
        totalIncome += entry.amount;
        const slot = incomeMap.get(entry.category) || { amount: 0, count: 0 };
        slot.amount += entry.amount;
        slot.count += 1;
        incomeMap.set(entry.category, slot);
      } else if (entry.type === 'expense') {
        totalExpense += entry.amount;
        const slot = expenseMap.get(entry.category) || { amount: 0, count: 0 };
        slot.amount += entry.amount;
        slot.count += 1;
        expenseMap.set(entry.category, slot);
      }
    }

    const netCashflow = Math.round((totalIncome - totalExpense) * 100) / 100;
    const closingBalance = Math.round((openingBalance + netCashflow) * 100) / 100;

    summaryMonths[monthKey] = {
      monthKey,
      openingBalance,
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpense: Math.round(totalExpense * 100) / 100,
      netCashflow,
      closingBalance,
      entryCount: mEntries.length,
    };

    const expenseCategoriesSet = new Set<string>([
      ...expenseMap.keys(),
      ...Object.keys(budgets),
    ]);
    const expenseCategories: CachedCategoryBreakdownRow[] = Array.from(expenseCategoriesSet)
      .map((category) => {
        const slot = expenseMap.get(category) || { amount: 0, count: 0 };
        const budget = Number(budgets[category]) || 0;
        const roundedAmount = Math.round(slot.amount * 100) / 100;
        return {
          category,
          amount: roundedAmount,
          budget,
          pctOfBudget: budget > 0 ? Math.round((roundedAmount / budget) * 1000) / 10 : null,
          count: slot.count,
        };
      })
      .sort((a, b) => b.amount - a.amount || b.budget - a.budget);

    const incomeCategories: CachedCategoryBreakdownRow[] = Array.from(incomeMap.entries())
      .map(([category, slot]) => ({
        category,
        amount: Math.round(slot.amount * 100) / 100,
        budget: 0,
        pctOfBudget: null,
        count: slot.count,
      }))
      .sort((a, b) => b.amount - a.amount);

    breakdownMonths[monthKey] = {
      monthKey,
      expenseTotal: Math.round(totalExpense * 100) / 100,
      incomeTotal: Math.round(totalIncome * 100) / 100,
      expenseCategories,
      incomeCategories,
    };
  }

  const loanLedger = computeWaqasLoanLedger(loans);
  const accountLedger = computeAccountSummaries(accounts, entries, loans);
  const now = Date.now();

  return {
    summaryCache: {
      uid,
      months: summaryMonths,
      loanSummary: {
        totalLent: loanLedger.totalLent,
        totalRepaid: loanLedger.totalRepaid,
        outstandingBalance: loanLedger.outstandingBalance,
        count: loans.length,
      },
      totalAccountsBalance: accountLedger.totalBalance,
      updatedAt: now,
    },
    breakdownCache: {
      uid,
      months: breakdownMonths,
      updatedAt: now,
    },
  };
}

// ---------------------------------------------------------------------------
// Deterministic Sorting Helpers
// ---------------------------------------------------------------------------

export function sortEntriesDesc(items: LedgerEntry[]): LedgerEntry[] {
  return [...items].sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.id.localeCompare(a.id);
  });
}

export function sortAccountsAsc(items: UserAccount[]): UserAccount[] {
  return [...items].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
}

export function sortCategoriesAsc(items: UserCategory[]): UserCategory[] {
  return [...items].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
}

export function sortRecurringRules(items: RecurringRule[]): RecurringRule[] {
  return [...items].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

export function sortUniversityFeesDesc(items: UniversityFeeEntry[]): UniversityFeeEntry[] {
  return [...items].sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.id.localeCompare(a.id);
  });
}

// ---------------------------------------------------------------------------
// Queue Overlay Engine (Guarantees Local Edits Never Revert Behind Cloud Snapshots)
// ---------------------------------------------------------------------------

export function applyPendingQueueToState(
  uid: string,
  base: {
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
  },
  queue: OfflineSyncQueueItem[]
): {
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
} {
  let profile = base.profile ? { ...base.profile } : null;
  const entryMap = new Map(base.entries.map((e) => [e.id, { ...e }]));
  const loanMap = new Map(base.loans.map((l) => [l.id, { ...l }]));
  const accountMap = new Map(base.accounts.map((a) => [a.id, { ...a }]));
  const categoryMap = new Map(base.categories.map((c) => [c.id, { ...c }]));
  const monthlyConfigs: Record<string, MonthlyConfig> = { ...base.monthlyConfigs };
  const ruleMap = new Map(base.recurringRules.map((r) => [r.id, { ...r }]));
  const universityFeeMap = new Map(
    base.universityFees.map((f) => [f.id, normalizeUniversityFeeRecord({ ...f })])
  );
  let universityFeeSettings = base.universityFeeSettings ? { ...base.universityFeeSettings } : null;
  const attachmentMap: Record<string, AttachmentRecord> = { ...base.attachments };

  const ordered = [...queue].sort((a, b) => a.seq - b.seq || a.timestamp - b.timestamp);

  for (const item of ordered) {
    if (item.uid !== uid) continue;
    const p = item.payload || {};

    if (item.entityType === 'entry') {
      if (item.operation === 'DELETE') {
        entryMap.delete(item.recordId);
        const ruleId = typeof item.meta?.recurringRuleId === 'string' ? item.meta.recurringRuleId : '';
        const occDate = typeof item.meta?.date === 'string' ? item.meta.date : '';
        if (ruleId && occDate && ruleMap.has(ruleId)) {
          const rule = ruleMap.get(ruleId)!;
          const skipped = new Set(rule.skippedDates || []);
          skipped.add(occDate);
          ruleMap.set(ruleId, { ...rule, skippedDates: Array.from(skipped) });
        }
      } else {
        const existing = entryMap.get(item.recordId);
        const date = String(p.date || existing?.date || '');
        entryMap.set(item.recordId, {
          ...(existing || {
            id: item.recordId,
            ownerId: uid,
            txCode: '',
            includeInShare: true,
            type: 'expense',
            amount: 0,
            category: 'Other',
            subcategory: '',
            date,
            monthKey: date.slice(0, 7),
            paymentMethod: 'Cash',
            description: '',
          }),
          ...(p as Partial<LedgerEntry>),
          id: item.recordId,
          ownerId: uid,
          monthKey: date ? date.slice(0, 7) : existing?.monthKey || '',
        });
      }
    } else if (item.entityType === 'loan') {
      if (item.operation === 'DELETE') {
        loanMap.delete(item.recordId);
      } else {
        const existing = loanMap.get(item.recordId);
        loanMap.set(item.recordId, {
          ...(existing || {
            id: item.recordId,
            ownerId: uid,
            loanCode: 'WL-001',
            entryType: 'lent',
            amount: 0,
            purpose: 'Personal Loan',
            date: '',
            paymentMethod: 'Cash',
            description: '',
          }),
          ...(p as Partial<WaqasLoanEntry>),
          id: item.recordId,
          ownerId: uid,
        });
      }
    } else if (item.entityType === 'account') {
      if (item.operation === 'DELETE') {
        accountMap.delete(item.recordId);
      } else {
        const existing = accountMap.get(item.recordId);
        accountMap.set(item.recordId, {
          ...(existing || {
            id: item.recordId,
            ownerId: uid,
            name: 'Cash',
            accountType: 'cash',
            openingBalance: 0,
            sortOrder: 0,
          }),
          ...(p as Partial<UserAccount>),
          id: item.recordId,
          ownerId: uid,
          openingBalance: Number(p.openingBalance ?? existing?.openingBalance ?? 0) || 0,
          sortOrder: Number(p.sortOrder ?? existing?.sortOrder ?? 0) || 0,
        });
      }
    } else if (item.entityType === 'recurring') {
      if (item.operation === 'DELETE') {
        ruleMap.delete(item.recordId);
        const deleteFuture = Boolean(item.meta?.deleteFutureEntries);
        const today = typeof item.meta?.today === 'string' ? item.meta.today : '';
        if (deleteFuture && today) {
          for (const [eId, eVal] of entryMap.entries()) {
            if (
              (eVal.recurringRuleId === item.recordId || eId.startsWith(`rec_${item.recordId}_`)) &&
              eVal.date >= today
            ) {
              entryMap.delete(eId);
            }
          }
        }
      } else {
        const existing = ruleMap.get(item.recordId);
        const nextRule: RecurringRule = {
          ...(existing || {
            id: item.recordId,
            ownerId: uid,
            title: 'Recurring',
            type: 'expense',
            amount: 0,
            category: 'Other',
            subcategory: '',
            paymentMethod: 'Cash',
            description: '',
            frequency: 'monthly',
            interval: 1,
            startDate: '',
            endDate: '',
            forecastMonths: 6,
            includeInShare: true,
            active: true,
            skippedDates: [],
          }),
          ...(p as Partial<RecurringRule>),
          id: item.recordId,
          ownerId: uid,
        };
        ruleMap.set(item.recordId, nextRule);

        // Apply optimistic local generated entries saved in meta (if any) so forecast stays intact across snapshots
        const generatedEntries = Array.isArray(item.meta?.localEntries)
          ? (item.meta.localEntries as LedgerEntry[])
          : [];
        const removedEntryIds = Array.isArray(item.meta?.removedEntryIds)
          ? (item.meta.removedEntryIds as string[])
          : [];
        for (const remId of removedEntryIds) {
          entryMap.delete(remId);
        }
        for (const gen of generatedEntries) {
          if (!gen?.id) continue;
          entryMap.set(gen.id, { ...gen, ownerId: uid });
        }
      }
    } else if (item.entityType === 'monthlyConfig') {
      if (item.operation === 'DELETE') {
        delete monthlyConfigs[item.recordId];
      } else {
        monthlyConfigs[item.recordId] = {
          ownerId: uid,
          monthKey: item.recordId,
          openingBalance: Number(p.openingBalance) || 0,
          categoryBudgets: (p.categoryBudgets as Record<string, number>) || {},
        };
      }
    } else if (item.entityType === 'category') {
      if (item.operation === 'DELETE') {
        categoryMap.delete(item.recordId);
      } else {
        const existing = categoryMap.get(item.recordId);
        categoryMap.set(item.recordId, {
          ...(existing || {
            id: item.recordId,
            ownerId: uid,
            name: 'Other',
            type: 'expense',
            subcategories: [],
            sortOrder: 0,
          }),
          ...(p as Partial<UserCategory>),
          id: item.recordId,
          ownerId: uid,
        });
      }
    } else if (item.entityType === 'profile') {
      if (profile) {
        profile = {
          ...profile,
          ...(p as Partial<UserProfile>),
        };
      }
    } else if (item.entityType === 'universityFee') {
      if (item.operation === 'DELETE') {
        const existingFee = universityFeeMap.get(item.recordId);
        const linkedIds = new Set<string>([`ufee_${item.recordId}`]);
        if (typeof item.meta?.linkedEntryId === 'string' && item.meta.linkedEntryId) {
          linkedIds.add(item.meta.linkedEntryId);
        }
        if (Array.isArray(item.meta?.linkedEntryIds)) {
          for (const id of item.meta.linkedEntryIds) {
            if (typeof id === 'string' && id) linkedIds.add(id);
          }
        }
        if (existingFee?.linkedEntryId) linkedIds.add(existingFee.linkedEntryId);
        if (Array.isArray(existingFee?.installments)) {
          for (const inst of existingFee.installments) {
            if (inst?.linkedEntryId) linkedIds.add(inst.linkedEntryId);
          }
        }
        universityFeeMap.delete(item.recordId);
        for (const linkedId of linkedIds) {
          entryMap.delete(linkedId);
        }
      } else {
        const existing = universityFeeMap.get(item.recordId);
        const prevLinkedIds = new Set<string>([`ufee_${item.recordId}`]);
        if (existing?.linkedEntryId) prevLinkedIds.add(existing.linkedEntryId);
        if (Array.isArray(existing?.installments)) {
          for (const inst of existing.installments) {
            if (inst?.linkedEntryId) prevLinkedIds.add(inst.linkedEntryId);
          }
        }

        const mergedFee: UniversityFeeEntry = normalizeUniversityFeeRecord({
          ...(existing || {
            id: item.recordId,
            ownerId: uid,
            challanCode: 'UF-001',
            semester: 'Semester 1',
            feeHead: 'Tuition Fee',
            status: 'pending',
            amount: 0,
            paidAmount: 0,
            date: '',
            dueDate: '',
            paymentMethod: 'Bank Account',
            notes: '',
            logAsExpense: true,
            installments: [],
          }),
          ...(p as Partial<UniversityFeeEntry>),
          id: item.recordId,
          ownerId: uid,
        });

        const linkedPayloads = buildLinkedUniversityInstallmentPayloads(
          mergedFee,
          item.recordId
        );
        const payloadMap = new Map(linkedPayloads.map((lp) => [lp.installmentId, lp.linkedEntryId]));
        const nextLinkedIds = new Set(linkedPayloads.map((lp) => lp.linkedEntryId));

        mergedFee.installments = (mergedFee.installments || []).map((inst) => ({
          ...inst,
          ...(payloadMap.get(inst.id) ? { linkedEntryId: payloadMap.get(inst.id) } : {}),
        }));
        mergedFee.linkedEntryId = linkedPayloads[0]?.linkedEntryId || '';

        for (const prevId of prevLinkedIds) {
          if (prevId && !nextLinkedIds.has(prevId)) {
            entryMap.delete(prevId);
          }
        }
        for (const linked of linkedPayloads) {
          entryMap.set(linked.linkedEntryId, {
            id: linked.linkedEntryId,
            ownerId: uid,
            txCode: linked.entryInput.txCode || mergedFee.challanCode,
            includeInShare: true,
            type: 'expense',
            amount: linked.entryInput.amount,
            category: linked.entryInput.category,
            subcategory: linked.entryInput.subcategory,
            date: linked.entryInput.date,
            monthKey: linked.entryInput.date.slice(0, 7),
            paymentMethod: linked.entryInput.paymentMethod,
            attachmentId: linked.entryInput.attachmentId,
            description: linked.entryInput.description,
          });
        }
        universityFeeMap.set(item.recordId, mergedFee);
      }
    } else if (item.entityType === 'universityFeeSettings') {
      if (item.operation !== 'DELETE') {
        universityFeeSettings = {
          ...(universityFeeSettings || {
            ownerId: uid,
            institutionName: 'Abasyn University Islamabad Campus',
            programName: 'BS Civil Engineering',
            totalFeeTarget: 0,
            customFeeHeads: [],
            defaultLogAsExpense: true,
          }),
          ...(p as Partial<UniversityFeeSettings>),
          ownerId: uid,
        };
      }
    } else if (item.entityType === 'attachment') {
      if (item.operation === 'DELETE') {
        delete attachmentMap[item.recordId];
      } else {
        attachmentMap[item.recordId] = {
          ...(attachmentMap[item.recordId] || {
            id: item.recordId,
            ownerId: uid,
            parentType: 'entry',
            parentId: item.recordId,
            mimeType: 'image/jpeg',
            dataUrl: '',
            width: 1,
            height: 1,
            sizeBytes: 1,
          }),
          ...(p as Partial<AttachmentRecord>),
          id: item.recordId,
          ownerId: uid,
        };
      }
    }
  }

  return {
    profile,
    entries: sortEntriesDesc(Array.from(entryMap.values())),
    loans: Array.from(loanMap.values()),
    accounts: sortAccountsAsc(Array.from(accountMap.values())),
    categories: sortCategoriesAsc(Array.from(categoryMap.values())),
    monthlyConfigs,
    recurringRules: sortRecurringRules(Array.from(ruleMap.values())),
    universityFees: sortUniversityFeesDesc(Array.from(universityFeeMap.values())),
    universityFeeSettings,
    attachments: attachmentMap,
  };
}

// ---------------------------------------------------------------------------
// Public Offline DB Store Accessors
// ---------------------------------------------------------------------------

export async function readOfflineQueue(uid: string): Promise<OfflineSyncQueueItem[]> {
  return idbGetAllByUid(STORES.SYNC_QUEUE, uid);
}

export async function enqueueOfflineOperation(
  item: Omit<OfflineSyncQueueItem, 'queueId' | 'seq' | 'retryCount'>
): Promise<OfflineSyncQueueItem> {
  assertCanWrite('queue changes');
  const queueItem: OfflineSyncQueueItem = {
    ...item,
    queueId: generateClientUUID(),
    seq: nextQueueSeq(),
    retryCount: 0,
  };
  await idbPut(STORES.SYNC_QUEUE, queueItem as unknown as Record<string, unknown>);
  return queueItem;
}

export async function removeOfflineQueueItem(queueId: string): Promise<void> {
  await idbDelete(STORES.SYNC_QUEUE, queueId);
}

export async function markOfflineQueueItemRetry(queueId: string, errorMessage: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    const store = getMemStore(STORES.SYNC_QUEUE);
    const current = store.get(queueId) as OfflineSyncQueueItem | undefined;
    if (current) {
      store.set(queueId, {
        ...current,
        retryCount: (current.retryCount || 0) + 1,
        lastError: errorMessage,
      });
    }
    return;
  }

  const current = await idbGet<OfflineSyncQueueItem>(STORES.SYNC_QUEUE, queueId);
  if (!current) return;
  await idbPut(STORES.SYNC_QUEUE, {
    ...current,
    retryCount: (current.retryCount || 0) + 1,
    lastError: errorMessage,
  } as unknown as Record<string, unknown>);
}

export async function clearOfflineQueueForUser(uid: string): Promise<void> {
  const items = await readOfflineQueue(uid);
  for (const item of items) {
    await removeOfflineQueueItem(item.queueId);
  }
}

export async function readSyncMeta(uid: string): Promise<OfflineSyncMeta> {
  const existing = await idbGet<OfflineSyncMeta>(STORES.SYNC_META, uid);
  return (
    existing || {
      uid,
      lastSyncedAt: null,
      lastSyncError: null,
    }
  );
}

export async function writeSyncMeta(meta: OfflineSyncMeta): Promise<void> {
  await idbPut(STORES.SYNC_META, meta as unknown as Record<string, unknown>);
}

export async function writeEntityStores(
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
): Promise<void> {
  const now = Date.now();
  const tasks: Promise<void>[] = [];

  if (partial.profile !== undefined && partial.profile !== null) {
    tasks.push(
      idbPut(STORES.USER_PROFILES, {
        uid,
        profile: partial.profile,
        updatedAt: now,
      })
    );
  }
  if (partial.entries !== undefined) {
    tasks.push(
      idbPut(STORES.TRANSACTIONS, {
        uid,
        items: sortEntriesDesc(partial.entries),
        updatedAt: now,
      })
    );
  }
  if (partial.loans !== undefined) {
    tasks.push(
      idbPut(STORES.WAQAS_LOANS, {
        uid,
        items: partial.loans,
        updatedAt: now,
      })
    );
  }
  if (partial.accounts !== undefined) {
    tasks.push(
      idbPut(STORES.ACCOUNTS, {
        uid,
        items: sortAccountsAsc(partial.accounts),
        updatedAt: now,
      })
    );
  }
  if (partial.categories !== undefined) {
    tasks.push(
      idbPut(STORES.CATEGORIES, {
        uid,
        items: sortCategoriesAsc(partial.categories),
        updatedAt: now,
      })
    );
  }
  if (partial.monthlyConfigs !== undefined) {
    tasks.push(
      idbPut(STORES.MONTHLY_CONFIGS, {
        uid,
        items: partial.monthlyConfigs,
        updatedAt: now,
      })
    );
  }
  if (partial.recurringRules !== undefined) {
    tasks.push(
      idbPut(STORES.RECURRING_RULES, {
        uid,
        items: sortRecurringRules(partial.recurringRules),
        updatedAt: now,
      })
    );
  }
  if (partial.universityFees !== undefined) {
    tasks.push(
      idbPut(STORES.UNIVERSITY_FEES, {
        uid,
        items: sortUniversityFeesDesc(partial.universityFees),
        updatedAt: now,
      })
    );
  }
  if (partial.universityFeeSettings !== undefined && partial.universityFeeSettings !== null) {
    tasks.push(
      idbPut(STORES.UNIVERSITY_FEE_SETTINGS, {
        uid,
        settings: partial.universityFeeSettings,
        updatedAt: now,
      })
    );
  }
  if (partial.attachments !== undefined) {
    tasks.push(
      idbPut(STORES.ATTACHMENTS, {
        uid,
        items: partial.attachments,
        updatedAt: now,
      })
    );
  }

  await Promise.all(tasks);
}

export async function recomputeAndPersistDerivedCaches(
  uid: string,
  state: {
    entries: LedgerEntry[];
    loans: WaqasLoanEntry[];
    accounts: UserAccount[];
    monthlyConfigs: Record<string, MonthlyConfig>;
  }
): Promise<{
  summaryCache: CachedSummaryData;
  breakdownCache: CachedBreakdownData;
}> {
  const computed = computeSummaryAndBreakdownCaches(
    uid,
    state.entries,
    state.loans,
    state.accounts,
    state.monthlyConfigs
  );
  await Promise.all([
    idbPut(STORES.SUMMARY_CACHE, computed.summaryCache as unknown as Record<string, unknown>),
    idbPut(STORES.BREAKDOWN_CACHE, computed.breakdownCache as unknown as Record<string, unknown>),
  ]);
  return computed;
}

export async function readCachedLedgerSnapshot(uid: string): Promise<CachedLedgerSnapshot> {
  const [
    profileDoc,
    entriesDoc,
    loansDoc,
    accountsDoc,
    categoriesDoc,
    configsDoc,
    rulesDoc,
    uniFeesDoc,
    uniSettingsDoc,
    attachmentsDoc,
    summaryDoc,
    breakdownDoc,
    queue,
    meta,
  ] = await Promise.all([
    idbGet<{ uid: string; profile: UserProfile }>(STORES.USER_PROFILES, uid),
    idbGet<{ uid: string; items: LedgerEntry[] }>(STORES.TRANSACTIONS, uid),
    idbGet<{ uid: string; items: WaqasLoanEntry[] }>(STORES.WAQAS_LOANS, uid),
    idbGet<{ uid: string; items: UserAccount[] }>(STORES.ACCOUNTS, uid),
    idbGet<{ uid: string; items: UserCategory[] }>(STORES.CATEGORIES, uid),
    idbGet<{ uid: string; items: Record<string, MonthlyConfig> }>(STORES.MONTHLY_CONFIGS, uid),
    idbGet<{ uid: string; items: RecurringRule[] }>(STORES.RECURRING_RULES, uid),
    idbGet<{ uid: string; items: UniversityFeeEntry[] }>(STORES.UNIVERSITY_FEES, uid),
    idbGet<{ uid: string; settings: UniversityFeeSettings }>(STORES.UNIVERSITY_FEE_SETTINGS, uid),
    idbGet<{ uid: string; items: Record<string, AttachmentRecord> }>(STORES.ATTACHMENTS, uid),
    idbGet<CachedSummaryData>(STORES.SUMMARY_CACHE, uid),
    idbGet<CachedBreakdownData>(STORES.BREAKDOWN_CACHE, uid),
    readOfflineQueue(uid),
    readSyncMeta(uid),
  ]);

  const merged = applyPendingQueueToState(
    uid,
    {
      profile: profileDoc?.profile ?? null,
      entries: entriesDoc?.items ?? [],
      loans: loansDoc?.items ?? [],
      accounts: accountsDoc?.items ?? [],
      categories: categoriesDoc?.items ?? [],
      monthlyConfigs: configsDoc?.items ?? {},
      recurringRules: rulesDoc?.items ?? [],
      universityFees: uniFeesDoc?.items ?? [],
      universityFeeSettings: uniSettingsDoc?.settings ?? null,
      attachments: attachmentsDoc?.items ?? {},
    },
    queue
  );

  return {
    ...merged,
    summaryCache: summaryDoc,
    breakdownCache: breakdownDoc,
    pendingCount: queue.length,
    lastSyncedAt: meta.lastSyncedAt,
    lastSyncError: meta.lastSyncError,
  };
}

export async function commitSingleQueueItemToBaseStores(
  uid: string,
  item: OfflineSyncQueueItem
): Promise<void> {
  const [
    profileDoc,
    entriesDoc,
    loansDoc,
    accountsDoc,
    categoriesDoc,
    configsDoc,
    rulesDoc,
    uniFeesDoc,
    uniSettingsDoc,
    attachmentsDoc,
  ] = await Promise.all([
    idbGet<{ uid: string; profile: UserProfile }>(STORES.USER_PROFILES, uid),
    idbGet<{ uid: string; items: LedgerEntry[] }>(STORES.TRANSACTIONS, uid),
    idbGet<{ uid: string; items: WaqasLoanEntry[] }>(STORES.WAQAS_LOANS, uid),
    idbGet<{ uid: string; items: UserAccount[] }>(STORES.ACCOUNTS, uid),
    idbGet<{ uid: string; items: UserCategory[] }>(STORES.CATEGORIES, uid),
    idbGet<{ uid: string; items: Record<string, MonthlyConfig> }>(STORES.MONTHLY_CONFIGS, uid),
    idbGet<{ uid: string; items: RecurringRule[] }>(STORES.RECURRING_RULES, uid),
    idbGet<{ uid: string; items: UniversityFeeEntry[] }>(STORES.UNIVERSITY_FEES, uid),
    idbGet<{ uid: string; settings: UniversityFeeSettings }>(STORES.UNIVERSITY_FEE_SETTINGS, uid),
    idbGet<{ uid: string; items: Record<string, AttachmentRecord> }>(STORES.ATTACHMENTS, uid),
  ]);

  const applied = applyPendingQueueToState(
    uid,
    {
      profile: profileDoc?.profile ?? null,
      entries: entriesDoc?.items ?? [],
      loans: loansDoc?.items ?? [],
      accounts: accountsDoc?.items ?? [],
      categories: categoriesDoc?.items ?? [],
      monthlyConfigs: configsDoc?.items ?? {},
      recurringRules: rulesDoc?.items ?? [],
      universityFees: uniFeesDoc?.items ?? [],
      universityFeeSettings: uniSettingsDoc?.settings ?? null,
      attachments: attachmentsDoc?.items ?? {},
    },
    [item]
  );

  await writeEntityStores(uid, applied);
  await removeOfflineQueueItem(item.queueId);
  const fullOverlay = await readCachedLedgerSnapshot(uid);
  await recomputeAndPersistDerivedCaches(uid, {
    entries: fullOverlay.entries,
    loans: fullOverlay.loans,
    accounts: fullOverlay.accounts,
    monthlyConfigs: fullOverlay.monthlyConfigs,
  });
}
