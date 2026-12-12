import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  GraduationCap,
  HandCoins,
  Home,
  Landmark,
  Lock,
  LogOut,
  Moon,
  MoreHorizontal,
  PieChart,
  Plus,
  Receipt,
  RefreshCw,
  Repeat,
  Settings,
  Share2,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AccountsView } from './components/AccountsView';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthGate } from './components/AuthGate';
import { BiometricLockOverlay } from './components/BiometricLockOverlay';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { EntrySheetModal } from './components/EntrySheetModal';
import { ExpTrackerLogo } from './components/ExpTrackerLogo';
import { MonthlySummaryView } from './components/MonthlySummaryView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickLogSheet } from './components/QuickLogSheet';
import { QuickTourModal } from './components/QuickTourModal';
import { ReadOnlyShareView } from './components/ReadOnlyShareView';
import { ReceiptLightboxModal } from './components/ReceiptLightboxModal';
import { RecurringRuleModal } from './components/RecurringRuleModal';
import { RecurringView } from './components/RecurringView';
import { SettingsView } from './components/SettingsView';
import { ShareAndBackupView } from './components/ShareAndBackupView';
import { TransactionList, type TransactionFilterIntent } from './components/TransactionList';
import { UniversityFeeInstallmentModal } from './components/UniversityFeeInstallmentModal';
import { UniversityFeeModal } from './components/UniversityFeeModal';
import { UniversityFeeView } from './components/UniversityFeeView';
import { UpcomingDuesCard } from './components/UpcomingDuesCard';
import { WaqasLoanModal } from './components/WaqasLoanModal';
import { WaqasLoanView } from './components/WaqasLoanView';
import { useAppPreferences } from './contexts/AppPreferencesContext';
import { auth, GOOGLE_WEB_CLIENT_ID, hasConfiguredGoogleWebClientId } from './firebase';
import { getNetworkOnlineStatus, useOnlineStatus } from './hooks/useOnlineStatus';
import { isBiometricLockEnabled, verifyBiometricIdentity } from './services/biometricService';
import {
  computeAccountSummaries,
  computeWaqasLoanLedger,
  detectPairedLegacyTransfers,
  disableScopedShareLink,
  enableScopedShareLink,
  ensureUserProfile,
  generateNextCode,
  grantViewerAccessByEmail,
  importWorkbookBatch,
  isLikelyOfflineError,
  normalizeUniversityFeeRecord,
  provisionViewerEmailPasswordAccount,
  resolveUniversityFeeInstallments,
  resolveUserViewerAccess,
  restoreDefaultCategories,
  restoreVaultToZero,
  revokeViewerAccess,
  seedDefaultAccountsIfEmpty,
  seedDefaultCategoriesIfEmpty,
  subscribeAuthorizedViewers,
  subscribeMonthlyConfigs,
  subscribePrivateEntries,
  subscribeRecurringRules,
  subscribeUniversityFeeSettings,
  subscribeUniversityFees,
  subscribeUserAccounts,
  subscribeUserAttachments,
  subscribeUserCategories,
  subscribeUserProfile,
  subscribeViewerSelfAccess,
  subscribeWaqasLoans,
  syncRecurringRulesHorizon,
  toggleViewerAccess,
  updateViewerPermissions,
} from './services/ledgerService';
import { setWriteAccessState } from './services/writeGuard';
import {
  computeCategoryBudgetAlerts,
  evaluateEntryBudgetImpact,
  isBudgetAlertsEnabled,
  triggerCategoryBudgetNotificationIfNeeded,
  type CategoryBudgetAlert,
} from './services/budgetAlertService';
import { computeUpcomingDues, syncLocalDueNotifications } from './services/notificationService';
import {
  clearCachedUserSnapshot,
  getCachedUserSnapshot,
  saveCachedUserSnapshot,
  type CachedLedgerSnapshot,
  type CachedUserSnapshot,
} from './services/offlineDb';
import {
  clearOfflineStorageAfterVaultWipe,
  flushOfflineSyncQueue,
  hydrateFromOfflineDb,
  offlineAddCategory,
  offlineCreateAccount,
  offlineCreateEntry,
  offlineCreateLoan,
  offlineCreateRecurringRule,
  offlineCreateUniversityFee,
  offlineDeleteAccount,
  offlineDeleteAttachment,
  offlineDeleteCategory,
  offlineDeleteEntry,
  offlineDeleteLoan,
  offlineDeleteRecurringRule,
  offlineDeleteUniversityFee,
  offlineMergeAccounts,
  offlineMigrateTransferPairs,
  offlineSaveAttachment,
  offlineSaveMonthlyConfig,
  offlineSaveUniversityFeeSettings,
  offlineToggleRecurringActive,
  offlineUpdateAccount,
  offlineUpdateCategory,
  offlineUpdateEntry,
  offlineUpdateLoan,
  offlineUpdatePreferences,
  offlineUpdateRecurringRule,
  offlineUpdateUniversityFee,
  persistCloudCollectionAndOverlay,
  subscribeSyncStatus,
  type MergeAccountsInput,
  type SyncStatusState,
} from './services/offlineSyncService';
import {
  applyOtaBundleAndReload,
  checkAndDownloadOtaUpdate,
  getCachedPendingOtaUpdate,
  notifyOtaAppReady,
  type OtaReadyUpdate,
} from './services/otaUpdateService';
import {
  DEFAULT_CURRENCY,
  DEFAULT_VIEWER_PERMISSIONS,
  DIRECT_THIRD_PARTY_METHOD,
  VALIDATION_LIMITS,
  normalizeViewerPermissions,
  type AttachmentRecord,
  type CategoryType,
  type EntryInput,
  type LedgerEntry,
  type MonthlyConfig,
  type RecurringRule,
  type RecurringRuleInput,
  type ShareScope,
  type TransactionType,
  type UniversityFeeEntry,
  type UniversityFeeInput,
  type UniversityFeeInstallment,
  type UniversityFeeSettings,
  type UserAccount,
  type UserAccountInput,
  type UserCategory,
  type UserProfile,
  type UserRole,
  type ViewerAccessRecord,
  type ViewerPermissions,
  type WaqasLoanCompanionExpense,
  type WaqasLoanEntry,
  type WaqasLoanInput,
} from './types';
import { downloadImportTemplateExcel, exportMonthlyExcel } from './utils/exportExcel';
import {
  formatMonthLabel,
  getCurrentMonthKey,
  getTodayISO,
  isMonthAllowedForViewer,
  shiftMonthKey,
} from './utils/formatters';
import type { CompressedImageResult } from './utils/imageCompression';
import { remapDateToMonth, type ParsedExcelWorkbook } from './utils/importExcel';

type AppTab =
  | 'summary'
  | 'transactions'
  | 'recurring'
  | 'accounts'
  | 'unifee'
  | 'loan'
  | 'breakdown'
  | 'backup'
  | 'settings';

function getInitialShareToken(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get('share');
  return token ? token.trim() : null;
}

function parseQuickLogTypeFromUrl(rawUrl: string): TransactionType | null {
  if (!rawUrl) return null;
  try {
    const base =
      typeof window !== 'undefined' ? window.location.origin : 'https://exptracker.app';
    const parsed = new URL(rawUrl, base);
    const param =
      parsed.searchParams.get('quicklog') ||
      (parsed.host === 'quicklog' ? parsed.searchParams.get('type') : null);
    if (param === 'expense' || param === 'income' || param === 'transfer') {
      return param;
    }
  } catch {
    const match = /[?&](?:quicklog|type)=(expense|income|transfer)\b/i.exec(rawUrl);
    if (match) return match[1].toLowerCase() as TransactionType;
  }
  return null;
}

function getInitialQuickLogType(): TransactionType | null {
  if (typeof window === 'undefined') return null;
  return parseQuickLogTypeFromUrl(window.location.href);
}

export default function App() {
  const {
    theme,
    toggleTheme,
    maskBalances,
    toggleMaskBalances,
    tourCompleted,
    markTourCompleted,
    quickLogTemplates,
    saveQuickLogTemplates,
    flowTimeRange,
  } = useAppPreferences();

  const [urlShareToken, setUrlShareToken] = useState<string | null>(getInitialShareToken);
  const [previewToken, setPreviewToken] = useState<string | null>(null);

  const isOnline = useOnlineStatus();
  const [cachedUser, setCachedUser] = useState<CachedUserSnapshot | null>(() =>
    getCachedUserSnapshot()
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({
    isSyncing: false,
    pendingCount: 0,
    lastSyncedAt: null,
    lastSyncError: null,
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole>(() => cachedUser?.role || 'owner');
  const [activeLedgerUid, setActiveLedgerUid] = useState<string | null>(
    () => cachedUser?.activeLedgerUid || cachedUser?.uid || null
  );
  const [viewerAccessInfo, setViewerAccessInfo] = useState<ViewerAccessRecord | null>(() =>
    cachedUser?.role === 'viewer' && cachedUser.activeLedgerUid
      ? {
          id: (cachedUser.email || '').toLowerCase(),
          viewerEmail: (cachedUser.email || '').toLowerCase(),
          ownerUid: cachedUser.activeLedgerUid,
          ownerEmail: cachedUser.ownerEmail || '',
          label: cachedUser.viewerLabel || '',
          role: 'viewer',
          active: true,
          permissions: cachedUser.viewerPermissions
            ? normalizeViewerPermissions(cachedUser.viewerPermissions)
            : DEFAULT_VIEWER_PERMISSIONS,
          createdAt: '',
        }
      : null
  );
  const [authorizedViewers, setAuthorizedViewers] = useState<ViewerAccessRecord[]>([]);
  const [roleResolving, setRoleResolving] = useState(false);
  const [roleResolvedUid, setRoleResolvedUid] = useState<string | null>(
    () => cachedUser?.uid || null
  );
  const [viewerRevokedMessage, setViewerRevokedMessage] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loans, setLoans] = useState<WaqasLoanEntry[]>([]);
  const [monthlyConfigs, setMonthlyConfigs] = useState<Record<string, MonthlyConfig>>({});
  const [categories, setCategories] = useState<UserCategory[]>([]);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [universityFees, setUniversityFees] = useState<UniversityFeeEntry[]>([]);
  const [universityFeeSettings, setUniversityFeeSettings] =
    useState<UniversityFeeSettings | null>(null);
  const [attachments, setAttachments] = useState<Record<string, AttachmentRecord>>({});

  const [dataLoading, setDataLoading] = useState(true);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('summary');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [selectedAccountName, setSelectedAccountName] = useState<string | null>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);

  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogInitialType, setQuickLogInitialType] = useState<TransactionType>('expense');
  const [pendingShortcutType, setPendingShortcutType] = useState<TransactionType | null>(
    getInitialQuickLogType
  );
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<LedgerEntry | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<LedgerEntry | null>(null);
  const [entryDefaultMethod, setEntryDefaultMethod] = useState<string | undefined>(undefined);
  const [deletingEntry, setDeletingEntry] = useState<LedgerEntry | null>(null);
  const [txFilterIntent, setTxFilterIntent] = useState<TransactionFilterIntent | null>(null);

  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<WaqasLoanEntry | null>(null);

  const [recurringModalOpen, setRecurringModalOpen] = useState(false);
  const [editingRecurringRule, setEditingRecurringRule] = useState<RecurringRule | null>(null);

  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [editingFee, setEditingFee] = useState<UniversityFeeEntry | null>(null);
  const [installmentModalOpen, setInstallmentModalOpen] = useState(false);
  const [installmentParentFee, setInstallmentParentFee] = useState<UniversityFeeEntry | null>(null);
  const [editingInstallment, setEditingInstallment] = useState<UniversityFeeInstallment | null>(null);

  const [previewAttachment, setPreviewAttachment] = useState<{
    attachment: AttachmentRecord;
    title: string;
  } | null>(null);

  const [dueBannerDismissed, setDueBannerDismissed] = useState(false);
  const [budgetAlertsEnabled, setBudgetAlertsEnabledState] = useState<boolean>(() =>
    isBudgetAlertsEnabled()
  );
  const [activeBudgetToast, setActiveBudgetToast] = useState<CategoryBudgetAlert | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState(false);

  // OTA Update State
  const [readyOtaUpdate, setReadyOtaUpdate] = useState<OtaReadyUpdate | null>(() =>
    getCachedPendingOtaUpdate()
  );
  const [otaBannerDismissed, setOtaBannerDismissed] = useState(false);
  const [otaApplying, setOtaApplying] = useState(false);

  // Biometric Lock & App Switcher Privacy Shield
  const [biometricLocked, setBiometricLocked] = useState<boolean>(
    () => Capacitor.isNativePlatform() && isBiometricLockEnabled() && Boolean(getCachedUserSnapshot())
  );
  const [appSwitcherShield, setAppSwitcherShield] = useState(false);
  const [biometricError, setBiometricError] = useState<string | null>(null);
  const [biometricVerifying, setBiometricVerifying] = useState(false);
  const backgroundedAtRef = useRef<number | null>(null);

  // Pull-to-refresh & Hardware back double-tap toast
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullStartYRef = useRef<number | null>(null);
  const [exitToastVisible, setExitToastVisible] = useState(false);
  const lastBackPressRef = useRef<number>(0);

  const syncInFlightRef = useRef(false);
  const lastSyncSigRef = useRef('');
  const migratedTransferPairSigRef = useRef('');
  const explicitSignOutRef = useRef(false);
  const profileRef = useRef<UserProfile | null>(null);
  profileRef.current = profile;

  const activeShareToken = urlShareToken || previewToken;
  const effectiveActorUid = user?.uid || cachedUser?.uid || null;
  const effectiveUid = activeLedgerUid || effectiveActorUid;
  const isReadOnlyViewer = !activeShareToken && userRole === 'viewer';
  const isRoleReadyForUser = !user || roleResolvedUid === user.uid;

  const viewerPermissions = useMemo<ViewerPermissions>(() => {
    if (!isReadOnlyViewer) return DEFAULT_VIEWER_PERMISSIONS;
    return normalizeViewerPermissions(viewerAccessInfo?.permissions);
  }, [isReadOnlyViewer, viewerAccessInfo?.permissions]);

  const viewerAllowedTabs = useMemo<AppTab[]>(() => {
    if (!isReadOnlyViewer) {
      return [
        'summary',
        'transactions',
        'recurring',
        'accounts',
        'unifee',
        'loan',
        'breakdown',
        'backup',
        'settings',
      ];
    }
    const tabs: AppTab[] = [];
    if (viewerPermissions.canViewSummary) tabs.push('summary');
    if (viewerPermissions.canViewTransactions) tabs.push('transactions');
    if (viewerPermissions.canViewRecurring) tabs.push('recurring');
    if (viewerPermissions.canViewAccounts) tabs.push('accounts');
    if (viewerPermissions.canViewUniFee) tabs.push('unifee');
    if (viewerPermissions.canViewWaqasLoan) tabs.push('loan');
    if (viewerPermissions.canViewSummary) tabs.push('breakdown');
    tabs.push('settings');
    return tabs;
  }, [isReadOnlyViewer, viewerPermissions]);

  useEffect(() => {
    setWriteAccessState({
      role: userRole,
      actorUid: effectiveActorUid,
      ledgerUid: effectiveUid,
    });
  }, [userRole, effectiveActorUid, effectiveUid]);

  useEffect(() => {
    if (isReadOnlyViewer && !viewerAllowedTabs.includes(activeTab)) {
      setActiveTab(viewerAllowedTabs[0] || 'settings');
    }
  }, [isReadOnlyViewer, activeTab, viewerAllowedTabs]);

  useEffect(() => {
    if (isReadOnlyViewer && selectedAccountName && !viewerPermissions.canViewAccounts) {
      setSelectedAccountName(null);
    }
  }, [isReadOnlyViewer, selectedAccountName, viewerPermissions.canViewAccounts]);

  const applySnapshotToState = useCallback((snapshot: CachedLedgerSnapshot) => {
    if (snapshot.profile) {
      setProfile(snapshot.profile);
    }
    setEntries(snapshot.entries);
    setLoans(snapshot.loans);
    setMonthlyConfigs(snapshot.monthlyConfigs);
    setCategories(snapshot.categories);
    setAccounts(snapshot.accounts);
    setRecurringRules(snapshot.recurringRules);
    setUniversityFees(snapshot.universityFees || []);
    setUniversityFeeSettings(snapshot.universityFeeSettings || null);
    setAttachments(snapshot.attachments || {});
  }, []);

  const triggerBiometricUnlock = useCallback(async () => {
    setBiometricVerifying(true);
    setBiometricError(null);
    try {
      const res = await verifyBiometricIdentity();
      if (res.verified) {
        setBiometricLocked(false);
        setBiometricError(null);
      } else {
        setBiometricError(res.error || 'Authentication required to unlock ExpTracker.');
      }
    } finally {
      setBiometricVerifying(false);
    }
  }, []);

  useEffect(() => {
    return subscribeSyncStatus((next) => {
      setSyncStatus(next);
    });
  }, []);

  // Auto-migrate legacy paired -OUT / -IN transfer entries into unified Transfer records
  useEffect(() => {
    if (
      dataLoading ||
      !effectiveUid ||
      activeShareToken ||
      isReadOnlyViewer ||
      !isRoleReadyForUser
    ) {
      return;
    }
    const pairs = detectPairedLegacyTransfers(entries);
    if (pairs.length === 0) return;

    const sig = pairs
      .map((p) => `${p.outEntry.id}:${p.inEntry.id}`)
      .sort()
      .join('|');
    if (migratedTransferPairSigRef.current === sig) return;
    migratedTransferPairSigRef.current = sig;

    let active = true;
    void offlineMigrateTransferPairs(effectiveUid, profileRef.current, pairs)
      .then((snapshot) => {
        if (active) applySnapshotToState(snapshot);
      })
      .catch(() => {
        migratedTransferPairSigRef.current = '';
      });

    return () => {
      active = false;
    };
  }, [
    dataLoading,
    effectiveUid,
    activeShareToken,
    isReadOnlyViewer,
    isRoleReadyForUser,
    entries,
    applySnapshotToState,
  ]);

  useEffect(() => {
    if (!actionToast) return;
    const timer = window.setTimeout(() => {
      setActionToast(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [actionToast]);

  useEffect(() => {
    const handlePopState = () => {
      setUrlShareToken(getInitialShareToken());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Listen for Android App Shortcuts (cold launch + warm appUrlOpen) & Web PWA quicklog params
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('quicklog=')) {
      const parsed = parseQuickLogTypeFromUrl(window.location.href);
      if (parsed) setPendingShortcutType(parsed);
      const url = new URL(window.location.href);
      url.searchParams.delete('quicklog');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }

    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let urlOpenHandle: { remove: () => Promise<void> } | null = null;

    void CapacitorApp.getLaunchUrl()
      .then((res) => {
        if (!active || !res?.url) return;
        const parsed = parseQuickLogTypeFromUrl(res.url);
        if (parsed) setPendingShortcutType(parsed);
      })
      .catch(() => undefined);

    void CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (!active || !url) return;
      const parsed = parseQuickLogTypeFromUrl(url);
      if (parsed) setPendingShortcutType(parsed);
    })
      .then((handle) => {
        if (!active) void handle.remove();
        else urlOpenHandle = handle;
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (urlOpenHandle) void urlOpenHandle.remove();
    };
  }, []);

  // Execute queued shortcut once user is authenticated and unlocked (Owner only)
  useEffect(() => {
    if (
      !pendingShortcutType ||
      !effectiveUid ||
      activeShareToken ||
      biometricLocked ||
      tourOpen ||
      !isRoleReadyForUser
    ) {
      return;
    }
    if (isReadOnlyViewer) {
      setPendingShortcutType(null);
      return;
    }
    setMoreDrawerOpen(false);
    setEntryModalOpen(false);
    setLoanModalOpen(false);
    setRecurringModalOpen(false);
    setFeeModalOpen(false);
    setInstallmentModalOpen(false);
    setQuickLogInitialType(pendingShortcutType);
    setQuickLogOpen(true);
    setPendingShortcutType(null);
  }, [
    pendingShortcutType,
    effectiveUid,
    activeShareToken,
    biometricLocked,
    tourOpen,
    isReadOnlyViewer,
    isRoleReadyForUser,
  ]);

  // Auth listener with instant cached boot
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        explicitSignOutRef.current = false;
        setViewerRevokedMessage(null);
        const prevCached = getCachedUserSnapshot();
        const sameActor = prevCached?.uid === firebaseUser.uid;
        const snapshot: CachedUserSnapshot = {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName:
            firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Personal User',
          photoURL: firebaseUser.photoURL || '',
          lastLoginAt: Date.now(),
          ...(sameActor && prevCached?.role ? { role: prevCached.role } : {}),
          ...(sameActor && prevCached?.activeLedgerUid
            ? { activeLedgerUid: prevCached.activeLedgerUid }
            : {}),
          ...(sameActor && prevCached?.ownerEmail ? { ownerEmail: prevCached.ownerEmail } : {}),
          ...(sameActor && prevCached?.viewerLabel ? { viewerLabel: prevCached.viewerLabel } : {}),
          ...(sameActor && prevCached?.viewerPermissions
            ? { viewerPermissions: prevCached.viewerPermissions }
            : {}),
        };
        saveCachedUserSnapshot(snapshot);
        setCachedUser(snapshot);
      } else {
        const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
        const stored = getCachedUserSnapshot();
        if (explicitSignOutRef.current || onlineNow || !stored) {
          clearCachedUserSnapshot();
          setCachedUser(null);
          setUserRole('owner');
          setActiveLedgerUid(null);
          setViewerAccessInfo(null);
          setAuthorizedViewers([]);
          setRoleResolvedUid(null);
          setRoleResolving(false);
          setViewerRevokedMessage(null);
          setWriteAccessState({ role: 'owner', actorUid: null, ledgerUid: null });
          setProfile(null);
          setEntries([]);
          setLoans([]);
          setMonthlyConfigs({});
          setCategories([]);
          setAccounts([]);
          setRecurringRules([]);
          setUniversityFees([]);
          setUniversityFeeSettings(null);
          setAttachments({});
          lastSyncSigRef.current = '';
          migratedTransferPairSigRef.current = '';
          setSelectedAccountName(null);
          setBiometricLocked(false);
          setDataLoading(false);
        }
      }
    });
    return () => unsub();
  }, []);

  // Resolve Owner vs Authorized Read-Only Viewer role on sign-in / startup
  useEffect(() => {
    if (!user || urlShareToken) return;
    let active = true;

    const resolveRole = async () => {
      setRoleResolving(true);
      const prevCached = getCachedUserSnapshot();
      const onlineNow = await getNetworkOnlineStatus();
      if (!active) return;

      let resolvedRole: UserRole = 'owner';
      let resolvedLedgerUid = user.uid;
      let resolvedRecord: ViewerAccessRecord | null = null;

      if (onlineNow) {
        try {
          resolvedRecord = await resolveUserViewerAccess(user.email, user.uid);
        } catch {
          // Fall back cleanly if offline or unreachable
          if (
            prevCached?.uid === user.uid &&
            prevCached.role === 'viewer' &&
            prevCached.activeLedgerUid
          ) {
            resolvedRole = 'viewer';
            resolvedLedgerUid = prevCached.activeLedgerUid;
            resolvedRecord = {
              id: (user.email || '').toLowerCase(),
              viewerEmail: (user.email || '').toLowerCase(),
              ownerUid: prevCached.activeLedgerUid,
              ownerEmail: prevCached.ownerEmail || '',
              label: prevCached.viewerLabel || '',
              role: 'viewer',
              active: true,
              permissions: prevCached.viewerPermissions
                ? normalizeViewerPermissions(prevCached.viewerPermissions)
                : DEFAULT_VIEWER_PERMISSIONS,
              createdAt: '',
            };
          }
        }
      } else if (
        prevCached?.uid === user.uid &&
        prevCached.role === 'viewer' &&
        prevCached.activeLedgerUid
      ) {
        resolvedRecord = {
          id: (user.email || '').toLowerCase(),
          viewerEmail: (user.email || '').toLowerCase(),
          ownerUid: prevCached.activeLedgerUid,
          ownerEmail: prevCached.ownerEmail || '',
          label: prevCached.viewerLabel || '',
          role: 'viewer',
          active: true,
          permissions: prevCached.viewerPermissions
            ? normalizeViewerPermissions(prevCached.viewerPermissions)
            : DEFAULT_VIEWER_PERMISSIONS,
          createdAt: '',
        };
      }

      if (!active) return;

      if (resolvedRecord && resolvedRecord.active && resolvedRecord.ownerUid !== user.uid) {
        resolvedRole = 'viewer';
        resolvedLedgerUid = resolvedRecord.ownerUid;
      }

      setWriteAccessState({
        role: resolvedRole,
        actorUid: user.uid,
        ledgerUid: resolvedLedgerUid,
      });
      setUserRole(resolvedRole);
      setActiveLedgerUid(resolvedLedgerUid);
      setViewerAccessInfo(resolvedRole === 'viewer' ? resolvedRecord : null);
      setViewerRevokedMessage(null);
      setRoleResolvedUid(user.uid);
      setRoleResolving(false);

      const nextCached: CachedUserSnapshot = {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Personal User',
        photoURL: user.photoURL || '',
        lastLoginAt: Date.now(),
        role: resolvedRole,
        activeLedgerUid: resolvedLedgerUid,
        ...(resolvedRole === 'viewer' && resolvedRecord
          ? {
              ownerEmail: resolvedRecord.ownerEmail,
              viewerLabel: resolvedRecord.label,
              viewerPermissions: normalizeViewerPermissions(resolvedRecord.permissions),
            }
          : {}),
      };
      saveCachedUserSnapshot(nextCached);
      setCachedUser(nextCached);
    };

    void resolveRole();
    return () => {
      active = false;
    };
  }, [user, urlShareToken]);

  // Real-time listener to revoke/pause Read-Only Viewer access or update permissions immediately
  useEffect(() => {
    if (!user || userRole !== 'viewer' || roleResolvedUid !== user.uid || urlShareToken) {
      return;
    }
    return subscribeViewerSelfAccess(user.email || '', user.uid, (record) => {
      if (!record || !record.active || record.ownerUid === user.uid) {
        setProfile(null);
        setEntries([]);
        setLoans([]);
        setMonthlyConfigs({});
        setCategories([]);
        setAccounts([]);
        setRecurringRules([]);
        setUniversityFees([]);
        setUniversityFeeSettings(null);
        setAttachments({});
        setViewerRevokedMessage(
          'Your read-only access to this ledger was paused or revoked by the owner.'
        );
      } else {
        setViewerAccessInfo(record);
        const latestCached = getCachedUserSnapshot();
        if (latestCached && latestCached.uid === user.uid) {
          saveCachedUserSnapshot({
            ...latestCached,
            viewerPermissions: normalizeViewerPermissions(record.permissions),
          });
        }
      }
    });
  }, [user, userRole, roleResolvedUid, urlShareToken]);

  // Owner-only real-time subscription to Authorized Viewers list
  useEffect(() => {
    if (!user || userRole !== 'owner' || roleResolvedUid !== user.uid || urlShareToken) {
      setAuthorizedViewers([]);
      return;
    }
    return subscribeAuthorizedViewers(user.uid, (list) => {
      setAuthorizedViewers(list);
    });
  }, [user, userRole, roleResolvedUid, urlShareToken]);

  // Auto-open interactive tour once for first-time authenticated owners
  useEffect(() => {
    if (
      !tourCompleted &&
      effectiveUid &&
      !activeShareToken &&
      !isReadOnlyViewer &&
      isRoleReadyForUser &&
      !biometricLocked &&
      !dataLoading
    ) {
      setTourOpen(true);
    }
  }, [
    tourCompleted,
    effectiveUid,
    activeShareToken,
    isReadOnlyViewer,
    isRoleReadyForUser,
    biometricLocked,
    dataLoading,
  ]);

  // Trigger biometric prompt on initial launch when locked
  useEffect(() => {
    if (biometricLocked && !activeShareToken) {
      void triggerBiometricUnlock();
    }
  }, [biometricLocked, activeShareToken, triggerBiometricUnlock]);

  // OTA live update check on startup
  useEffect(() => {
    void notifyOtaAppReady();
    if (!Capacitor.isNativePlatform()) return;
    void checkAndDownloadOtaUpdate().then((res) => {
      if (res.status === 'update_ready' && res.readyUpdate) {
        setReadyOtaUpdate(res.readyUpdate);
        setOtaBannerDismissed(false);
      }
    });
  }, []);

  // Instant IndexedDB hydration & Cloud subscriptions
  useEffect(() => {
    if (!effectiveUid || urlShareToken) return;
    if (user && roleResolvedUid !== user.uid) return;
    if (viewerRevokedMessage) return;
    let active = true;
    let unsubProfile: (() => void) | undefined;
    let unsubEntries: (() => void) | undefined;
    let unsubLoans: (() => void) | undefined;
    let unsubConfigs: (() => void) | undefined;
    let unsubCategories: (() => void) | undefined;
    let unsubAccounts: (() => void) | undefined;
    let unsubRecurring: (() => void) | undefined;
    let unsubUniFees: (() => void) | undefined;
    let unsubUniSettings: (() => void) | undefined;
    let unsubAttachments: (() => void) | undefined;

    async function bootstrap() {
      setSyncNotice(null);

      // 1. Instant IndexedDB hydration so startup renders immediately (< 300ms)
      try {
        const cached = await hydrateFromOfflineDb(effectiveUid!);
        if (!active) return;

        const hasCachedData =
          Boolean(cached.profile) ||
          cached.entries.length > 0 ||
          cached.loans.length > 0 ||
          cached.accounts.length > 0 ||
          (cached.universityFees?.length || 0) > 0;

        if (cached.profile) {
          applySnapshotToState(cached);
        } else {
          const fallbackName =
            (user?.displayName ||
              cachedUser?.displayName ||
              user?.email?.split('@')[0] ||
              cachedUser?.email?.split('@')[0] ||
              'Personal User').trim() || 'Personal User';
          const firstName = fallbackName.split(/\s+/)[0] || 'Personal';
          setProfile({
            uid: effectiveUid!,
            displayName: fallbackName,
            email: user?.email || cachedUser?.email || '',
            currency: DEFAULT_CURRENCY,
            ledgerTitle: `${firstName}'s Ledger`,
            shareEnabled: false,
            shareToken: '',
            txShareEnabled: false,
            txShareToken: '',
            loanShareEnabled: false,
            loanShareToken: '',
          });
          if (hasCachedData) {
            applySnapshotToState(cached);
          }
        }
        setDataLoading(false);
      } catch {
        if (!active) return;
        setDataLoading(false);
      }

      if (!active) return;

      // 2. Attach Firestore subscriptions when authenticated Firebase User is present
      if (user) {
        unsubProfile = subscribeUserProfile(effectiveUid!, (nextProfile) => {
          if (!active || !nextProfile) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, { profile: nextProfile }).then(
            (merged) => {
              if (active) {
                applySnapshotToState(merged);
                setSyncNotice(null);
              }
            }
          );
        });

        unsubCategories = subscribeUserCategories(effectiveUid!, (nextCategories) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, {
            categories: nextCategories,
          }).then((merged) => {
            if (active) applySnapshotToState(merged);
          });
        });

        unsubAccounts = subscribeUserAccounts(effectiveUid!, (nextAccounts) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, { accounts: nextAccounts }).then(
            (merged) => {
              if (active) applySnapshotToState(merged);
            }
          );
        });

        unsubConfigs = subscribeMonthlyConfigs(effectiveUid!, (nextConfigs) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, {
            monthlyConfigs: nextConfigs,
          }).then((merged) => {
            if (active) applySnapshotToState(merged);
          });
        });

        unsubLoans = subscribeWaqasLoans(effectiveUid!, (nextLoans) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, { loans: nextLoans }).then(
            (merged) => {
              if (active) applySnapshotToState(merged);
            }
          );
        });

        unsubRecurring = subscribeRecurringRules(effectiveUid!, (nextRules) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, {
            recurringRules: nextRules,
          }).then((merged) => {
            if (active) applySnapshotToState(merged);
          });
        });

        unsubUniFees = subscribeUniversityFees(effectiveUid!, (nextFees) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, {
            universityFees: nextFees,
          }).then((merged) => {
            if (active) applySnapshotToState(merged);
          });
        });

        unsubUniSettings = subscribeUniversityFeeSettings(effectiveUid!, (nextFeeSettings) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, {
            universityFeeSettings: nextFeeSettings,
          }).then((merged) => {
            if (active) applySnapshotToState(merged);
          });
        });

        unsubAttachments = subscribeUserAttachments(effectiveUid!, (nextAttachments) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, {
            attachments: nextAttachments,
          }).then((merged) => {
            if (active) applySnapshotToState(merged);
          });
        });

        unsubEntries = subscribePrivateEntries(effectiveUid!, (nextEntries) => {
          if (!active) return;
          void persistCloudCollectionAndOverlay(effectiveUid!, { entries: nextEntries }).then(
            (merged) => {
              if (active) {
                applySnapshotToState(merged);
                setDataLoading(false);
              }
            }
          );
        });

        // 3. Owner-only background cloud bootstrap & queue flush when online
        if (!isReadOnlyViewer) {
          try {
            const onlineNow = await getNetworkOnlineStatus();
            if (onlineNow && active) {
              const initialProfile = await ensureUserProfile(user);
              if (!active) return;
              await persistCloudCollectionAndOverlay(effectiveUid!, { profile: initialProfile }).then(
                (merged) => {
                  if (active) applySnapshotToState(merged);
                }
              );
              await Promise.all([
                seedDefaultCategoriesIfEmpty(effectiveUid!),
                seedDefaultAccountsIfEmpty(effectiveUid!),
              ]);
              if (active) {
                await flushOfflineSyncQueue(effectiveUid!, initialProfile);
              }
            }
          } catch (err) {
            if (!active) return;
            if (!isLikelyOfflineError(err)) {
              setSyncNotice('Unable to refresh cloud settings right now. Offline cache remains active.');
            }
          }
        }
      }
    }

    void bootstrap();

    return () => {
      active = false;
      if (unsubProfile) unsubProfile();
      if (unsubEntries) unsubEntries();
      if (unsubLoans) unsubLoans();
      if (unsubConfigs) unsubConfigs();
      if (unsubCategories) unsubCategories();
      if (unsubAccounts) unsubAccounts();
      if (unsubRecurring) unsubRecurring();
      if (unsubUniFees) unsubUniFees();
      if (unsubUniSettings) unsubUniSettings();
      if (unsubAttachments) unsubAttachments();
    };
  }, [
    effectiveUid,
    user,
    urlShareToken,
    isReadOnlyViewer,
    roleResolvedUid,
    viewerRevokedMessage,
    applySnapshotToState,
    cachedUser,
  ]);

  // Automatic flush whenever internet connectivity returns (Owner only)
  useEffect(() => {
    if (
      !user ||
      !effectiveUid ||
      urlShareToken ||
      !isOnline ||
      isReadOnlyViewer ||
      roleResolvedUid !== user.uid
    ) {
      return;
    }
    void flushOfflineSyncQueue(effectiveUid, profileRef.current);
  }, [isOnline, user, effectiveUid, urlShareToken, isReadOnlyViewer, roleResolvedUid]);

  // Foreground resume listener: flush offline sync (owner only), check OTA, and manage biometric shield/timeout
  useEffect(() => {
    if (!effectiveUid || urlShareToken) return;
    let active = true;
    let appListenerHandle: { remove: () => Promise<void> } | null = null;

    const triggerIfOnline = () => {
      if (!active) return;
      void getNetworkOnlineStatus().then((connected) => {
        if (
          connected &&
          active &&
          user &&
          !isReadOnlyViewer &&
          roleResolvedUid === user.uid
        ) {
          void flushOfflineSyncQueue(effectiveUid, profileRef.current);
        }
        if (connected && active && Capacitor.isNativePlatform()) {
          void checkAndDownloadOtaUpdate().then((res) => {
            if (active && res.status === 'update_ready' && res.readyUpdate) {
              setReadyOtaUpdate(res.readyUpdate);
              setOtaBannerDismissed(false);
            }
          });
        }
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerIfOnline();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (!active) return;
        if (!isActive) {
          if (isBiometricLockEnabled()) {
            setAppSwitcherShield(true);
            backgroundedAtRef.current = Date.now();
          }
        } else {
          setAppSwitcherShield(false);
          const bgAt = backgroundedAtRef.current;
          backgroundedAtRef.current = null;
          if (isBiometricLockEnabled() && bgAt && Date.now() - bgAt > 45_000) {
            setBiometricLocked(true);
          }
          triggerIfOnline();
        }
      })
        .then((handle) => {
          if (!active) {
            void handle.remove();
          } else {
            appListenerHandle = handle;
          }
        })
        .catch(() => undefined);
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (appListenerHandle) {
        void appListenerHandle.remove();
      }
    };
  }, [user, effectiveUid, urlShareToken, isReadOnlyViewer, roleResolvedUid]);

  // Android Hardware Back Button hierarchy
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let backHandle: { remove: () => Promise<void> } | null = null;

    void CapacitorApp.addListener('backButton', () => {
      if (!active) return;
      if (previewAttachment) {
        setPreviewAttachment(null);
        return;
      }
      if (tourOpen) {
        setTourOpen(false);
        return;
      }
      if (moreDrawerOpen) {
        setMoreDrawerOpen(false);
        return;
      }
      if (quickLogOpen) {
        setQuickLogOpen(false);
        return;
      }
      if (entryModalOpen) {
        setEntryModalOpen(false);
        return;
      }
      if (loanModalOpen) {
        setLoanModalOpen(false);
        return;
      }
      if (recurringModalOpen) {
        setRecurringModalOpen(false);
        return;
      }
      if (feeModalOpen) {
        setFeeModalOpen(false);
        return;
      }
      if (deletingEntry) {
        setDeletingEntry(null);
        return;
      }
      if (activeTab === 'accounts' && selectedAccountName) {
        setSelectedAccountName(null);
        return;
      }
      const homeTab = isReadOnlyViewer ? viewerAllowedTabs[0] || 'settings' : 'summary';
      if (activeTab !== homeTab) {
        setActiveTab(homeTab);
        return;
      }

      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        void CapacitorApp.exitApp();
      } else {
        lastBackPressRef.current = now;
        setExitToastVisible(true);
        setTimeout(() => {
          if (active) setExitToastVisible(false);
        }, 2000);
      }
    })
      .then((h) => {
        if (!active) void h.remove();
        else backHandle = h;
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (backHandle) void backHandle.remove();
    };
  }, [
    previewAttachment,
    tourOpen,
    moreDrawerOpen,
    quickLogOpen,
    entryModalOpen,
    loanModalOpen,
    recurringModalOpen,
    feeModalOpen,
    deletingEntry,
    activeTab,
    selectedAccountName,
    isReadOnlyViewer,
    viewerAllowedTabs,
  ]);

  // Automatically populate upcoming recurring occurrences across future months when online (Owner only)
  useEffect(() => {
    if (
      dataLoading ||
      !user ||
      !profile ||
      urlShareToken ||
      !isOnline ||
      isReadOnlyViewer ||
      roleResolvedUid !== user.uid
    ) {
      return;
    }
    const activeRules = recurringRules.filter((r) => r.active);
    if (activeRules.length === 0) return;

    const currentM = getCurrentMonthKey();
    const maxAllowed = shiftMonthKey(currentM, VALIDATION_LIMITS.MAX_FORECAST_MONTHS);
    const targetMonth =
      selectedMonth > currentM
        ? selectedMonth <= maxAllowed
          ? selectedMonth
          : maxAllowed
        : currentM;

    const sig = [
      targetMonth,
      profile.shareToken || '',
      profile.txShareToken || '',
      ...activeRules.map(
        (r) =>
          `${r.id}:${r.frequency}:${r.interval}:${r.startDate}:${r.endDate}:${r.forecastMonths}:${r.includeInShare}:${r.amount}:${r.category}:${r.subcategory}:${r.paymentMethod}:${r.description}:${r.title}:${(r.skippedDates || []).join(',')}`
      ),
    ].join('|');

    if (sig === lastSyncSigRef.current || syncInFlightRef.current) return;

    syncInFlightRef.current = true;
    lastSyncSigRef.current = sig;

    syncRecurringRulesHorizon(user.uid, profile, recurringRules, entries, targetMonth)
      .catch(() => {
        lastSyncSigRef.current = '';
      })
      .finally(() => {
        syncInFlightRef.current = false;
      });
  }, [
    dataLoading,
    user,
    profile,
    urlShareToken,
    isOnline,
    isReadOnlyViewer,
    roleResolvedUid,
    recurringRules,
    entries,
    selectedMonth,
  ]);

  // Viewer-scoped filtered views (in-memory enforcement for Read-Only Viewers)
  const visibleEntries = useMemo(() => {
    if (!isReadOnlyViewer) return entries;
    return entries.filter((e) => {
      if (viewerPermissions.sharedOnly && e.includeInShare === false) return false;
      if (!isMonthAllowedForViewer(e.monthKey, viewerPermissions)) return false;
      return true;
    });
  }, [isReadOnlyViewer, entries, viewerPermissions]);

  const visibleLoans = useMemo(() => {
    if (!isReadOnlyViewer) return loans;
    if (!viewerPermissions.canViewWaqasLoan) return [];
    return loans.filter((l) => isMonthAllowedForViewer(l.date.slice(0, 7), viewerPermissions));
  }, [isReadOnlyViewer, loans, viewerPermissions]);

  const visibleUniversityFees = useMemo(() => {
    if (!isReadOnlyViewer) return universityFees;
    if (!viewerPermissions.canViewUniFee) return [];
    if (viewerPermissions.monthScope === 'all') return universityFees;
    return universityFees.filter((f) => {
      const mKey = (f.date || f.dueDate || '').slice(0, 7);
      if (mKey && isMonthAllowedForViewer(mKey, viewerPermissions)) return true;
      return (f.installments || []).some((inst) =>
        isMonthAllowedForViewer((inst.date || '').slice(0, 7), viewerPermissions)
      );
    });
  }, [isReadOnlyViewer, universityFees, viewerPermissions]);

  const visibleRecurringRules = useMemo(() => {
    if (!isReadOnlyViewer) return recurringRules;
    if (!viewerPermissions.canViewRecurring) return [];
    if (viewerPermissions.sharedOnly) {
      return recurringRules.filter((r) => r.includeInShare !== false);
    }
    return recurringRules;
  }, [isReadOnlyViewer, recurringRules, viewerPermissions]);

  const visibleMonthlyConfigs = useMemo(() => {
    if (!isReadOnlyViewer || viewerPermissions.monthScope === 'all') {
      return monthlyConfigs;
    }
    const next: Record<string, MonthlyConfig> = {};
    for (const [mKey, cfg] of Object.entries(monthlyConfigs)) {
      if (isMonthAllowedForViewer(mKey, viewerPermissions)) {
        next[mKey] = cfg;
      }
    }
    return next;
  }, [isReadOnlyViewer, monthlyConfigs, viewerPermissions]);

  // Upcoming Dues & Native Local Notification Sync
  const upcomingDues = useMemo(
    () =>
      computeUpcomingDues(
        isReadOnlyViewer ? visibleUniversityFees : universityFees,
        isReadOnlyViewer ? visibleRecurringRules : recurringRules,
        3
      ),
    [isReadOnlyViewer, visibleUniversityFees, universityFees, visibleRecurringRules, recurringRules]
  );

  const visibleUpcomingDues = useMemo(() => {
    if (!isReadOnlyViewer) return upcomingDues;
    return upcomingDues.filter((due) => {
      if (due.source === 'universityFee' && !viewerPermissions.canViewUniFee) return false;
      if (due.source === 'recurring' && !viewerPermissions.canViewRecurring) return false;
      return isMonthAllowedForViewer(due.dueDate.slice(0, 7), viewerPermissions);
    });
  }, [isReadOnlyViewer, upcomingDues, viewerPermissions]);

  useEffect(() => {
    if (!effectiveUid || activeShareToken || isReadOnlyViewer) return;
    void syncLocalDueNotifications(upcomingDues);
  }, [upcomingDues, effectiveUid, activeShareToken, isReadOnlyViewer]);

  // Deduplicated native notifications for active 80% / 100% category budget alerts
  useEffect(() => {
    if (!effectiveUid || activeShareToken || isReadOnlyViewer || !budgetAlertsEnabled) return;
    const activeMonthKey = getCurrentMonthKey();
    const activeAlerts = computeCategoryBudgetAlerts(
      entries,
      monthlyConfigs[activeMonthKey],
      activeMonthKey
    );
    for (const alert of activeAlerts) {
      void triggerCategoryBudgetNotificationIfNeeded(alert);
    }
  }, [entries, monthlyConfigs, effectiveUid, activeShareToken, isReadOnlyViewer, budgetAlertsEnabled]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([getCurrentMonthKey(), selectedMonth]);
    for (const entry of entries) {
      set.add(entry.monthKey);
    }
    for (const m of Object.keys(monthlyConfigs)) {
      set.add(m);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [entries, monthlyConfigs, selectedMonth]);

  const visibleAvailableMonths = useMemo(() => {
    if (!isReadOnlyViewer || viewerPermissions.monthScope === 'all') {
      return availableMonths;
    }
    const set = new Set<string>();
    for (const m of availableMonths) {
      if (isMonthAllowedForViewer(m, viewerPermissions)) {
        set.add(m);
      }
    }
    if (viewerPermissions.monthScope === 'specific_months') {
      for (const m of viewerPermissions.allowedMonths) {
        if (isMonthAllowedForViewer(m, viewerPermissions)) {
          set.add(m);
        }
      }
    }
    const curr = getCurrentMonthKey();
    if (isMonthAllowedForViewer(curr, viewerPermissions)) {
      set.add(curr);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [isReadOnlyViewer, viewerPermissions, availableMonths]);

  useEffect(() => {
    if (
      isReadOnlyViewer &&
      visibleAvailableMonths.length > 0 &&
      !visibleAvailableMonths.includes(selectedMonth)
    ) {
      setSelectedMonth(visibleAvailableMonths[0]);
    }
  }, [isReadOnlyViewer, visibleAvailableMonths, selectedMonth]);

  const handleSelectMonthSafe = useCallback(
    (nextMonth: string) => {
      if (isReadOnlyViewer && !isMonthAllowedForViewer(nextMonth, viewerPermissions)) {
        return;
      }
      setSelectedMonth(nextMonth);
    },
    [isReadOnlyViewer, viewerPermissions]
  );

  const monthEntries = useMemo(
    () => visibleEntries.filter((e) => e.monthKey === selectedMonth),
    [visibleEntries, selectedMonth]
  );

  const previousMonthKey = useMemo(() => shiftMonthKey(selectedMonth, -1), [selectedMonth]);
  const previousMonthConfig = visibleMonthlyConfigs[previousMonthKey] || null;

  const previousMonthClosingBalance = useMemo(() => {
    if (isReadOnlyViewer && !isMonthAllowedForViewer(previousMonthKey, viewerPermissions)) {
      return null;
    }
    const prevEntries = visibleEntries.filter((e) => e.monthKey === previousMonthKey);
    const hasConfig = Boolean(visibleMonthlyConfigs[previousMonthKey]);
    if (!hasConfig && prevEntries.length === 0) return null;
    const prevOpening = visibleMonthlyConfigs[previousMonthKey]?.openingBalance || 0;
    const prevIncome = prevEntries
      .filter((e) => e.type === 'income' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    const prevExpense = prevEntries
      .filter((e) => e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer')
      .reduce((s, e) => s + e.amount, 0);
    return prevOpening + prevIncome - prevExpense;
  }, [
    isReadOnlyViewer,
    viewerPermissions,
    visibleEntries,
    visibleMonthlyConfigs,
    previousMonthKey,
  ]);

  const loanLedger = useMemo(() => computeWaqasLoanLedger(visibleLoans), [visibleLoans]);

  const loanStats = useMemo(
    () => ({
      totalLent: loanLedger.totalLent,
      totalRepaid: loanLedger.totalRepaid,
      outstandingBalance: loanLedger.outstandingBalance,
      count: visibleLoans.length,
    }),
    [loanLedger, visibleLoans.length]
  );

  const accountLedger = useMemo(() => {
    if (isReadOnlyViewer && !viewerPermissions.canViewAccounts) {
      return computeAccountSummaries([], visibleEntries, visibleLoans, flowTimeRange);
    }
    return computeAccountSummaries(accounts, visibleEntries, visibleLoans, flowTimeRange);
  }, [
    isReadOnlyViewer,
    viewerPermissions.canViewAccounts,
    accounts,
    visibleEntries,
    visibleLoans,
    flowTimeRange,
  ]);

  const visibleAccountSummaries = useMemo(
    () => (isReadOnlyViewer && !viewerPermissions.canViewAccounts ? [] : accountLedger.items),
    [isReadOnlyViewer, viewerPermissions.canViewAccounts, accountLedger.items]
  );

  const accountNames = useMemo(
    () => accountLedger.items.map((a) => a.name),
    [accountLedger.items]
  );

  const expenseCategoryNames = useMemo(() => {
    const names = new Set<string>();
    for (const c of categories) {
      if (c.type === 'expense' && c.name.trim().toLowerCase() !== 'transfer') {
        names.add(c.name);
      }
    }
    for (const e of entries) {
      if (e.type === 'expense' && e.category.trim().toLowerCase() !== 'transfer') {
        names.add(e.category);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [categories, entries]);

  const incomeCategoryNames = useMemo(() => {
    const names = new Set<string>();
    for (const c of categories) {
      if (c.type === 'income' && c.name.trim().toLowerCase() !== 'transfer') {
        names.add(c.name);
      }
    }
    for (const e of entries) {
      if (e.type === 'income' && e.category.trim().toLowerCase() !== 'transfer') {
        names.add(e.category);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [categories, entries]);

  const suggestedTxCode = useMemo(
    () => generateNextCode('TX', entries.map((e) => e.txCode)),
    [entries]
  );

  const suggestedLoanCode = useMemo(
    () => generateNextCode('WL', loans.map((l) => l.loanCode)),
    [loans]
  );

  const suggestedFeeCode = useMemo(
    () => generateNextCode('UF', universityFees.map((f) => f.challanCode)),
    [universityFees]
  );

  // Read-Only Share View
  if (activeShareToken) {
    return (
      <ReadOnlyShareView
        shareToken={activeShareToken}
        onExitPreview={
          previewToken
            ? () => setPreviewToken(null)
            : urlShareToken
              ? () => {
                  window.history.pushState({}, '', '/');
                  setUrlShareToken(null);
                }
              : undefined
        }
      />
    );
  }

  // Only show splash when no cached user exists yet and auth isn't resolved, or while resolving viewer role
  if ((!authReady && !cachedUser) || (user && roleResolving && !isRoleReadyForUser)) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-11 h-11 flex items-center justify-center mx-auto">
            <ExpTrackerLogo className="w-11 h-11" />
          </div>
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Loading ExpTracker...</p>
        </div>
      </div>
    );
  }

  if (!effectiveUid) {
    return <AuthGate />;
  }

  const currency = DEFAULT_CURRENCY;
  const ledgerTitle = profile?.ledgerTitle || 'Personal Ledger';
  const currentMonthConfig = visibleMonthlyConfigs[selectedMonth] || null;
  const showBackgroundAuthSync = Boolean(cachedUser && !user && isOnline);

  const handleOpenNewEntry = (defaultMethod?: string) => {
    if (isReadOnlyViewer) return;
    setEditingEntry(null);
    setDuplicateSource(null);
    setEntryDefaultMethod(defaultMethod);
    setEntryModalOpen(true);
  };

  const handleOpenEditEntry = (entry: LedgerEntry) => {
    if (isReadOnlyViewer) return;
    setEditingEntry(entry);
    setDuplicateSource(null);
    setEntryDefaultMethod(undefined);
    setEntryModalOpen(true);
  };

  const handleDuplicateEntry = (entry: LedgerEntry) => {
    if (isReadOnlyViewer) return;
    setEditingEntry(null);
    setDuplicateSource(entry);
    setEntryDefaultMethod(undefined);
    setEntryModalOpen(true);
  };

  const handleSelectCategoryAndOpen = (categoryName: string, type: CategoryType) => {
    setTxFilterIntent({
      category: categoryName,
      type,
      nonce: Date.now(),
    });
    setActiveTab('transactions');
  };

  const handleSaveEntry = async (
    input: EntryInput,
    existingId?: string,
    newPhoto?: CompressedImageResult | null,
    removeAttachmentId?: string
  ) => {
    if (!effectiveUid) return;
    let finalInput: EntryInput = { ...input };

    if (removeAttachmentId) {
      const attSnap = await offlineDeleteAttachment(effectiveUid, profile, removeAttachmentId);
      applySnapshotToState(attSnap);
      if (finalInput.attachmentId === removeAttachmentId) {
        finalInput.attachmentId = undefined;
      }
    }

    if (newPhoto) {
      const { attachmentId, snapshot } = await offlineSaveAttachment(effectiveUid, profile, {
        parentType: 'entry',
        parentId: existingId || 'entry_pending',
        dataUrl: newPhoto.dataUrl,
        width: newPhoto.width,
        height: newPhoto.height,
        sizeBytes: newPhoto.sizeBytes,
      });
      applySnapshotToState(snapshot);
      finalInput = { ...finalInput, attachmentId };
    }

    if (existingId) {
      const snap = await offlineUpdateEntry(effectiveUid, profile, existingId, finalInput);
      applySnapshotToState(snap);
    } else {
      const { snapshot } = await offlineCreateEntry(effectiveUid, profile, finalInput, entries);
      applySnapshotToState(snapshot);
      const nextMonth = finalInput.date.slice(0, 7);
      if (nextMonth && nextMonth !== selectedMonth) {
        setSelectedMonth(nextMonth);
      }
    }

    if (budgetAlertsEnabled && finalInput.type === 'expense') {
      const targetMonthKey = finalInput.date.slice(0, 7);
      const impact = evaluateEntryBudgetImpact({
        entries,
        monthlyConfig: monthlyConfigs[targetMonthKey],
        monthKey: targetMonthKey,
        category: finalInput.category,
        newAmount: finalInput.amount,
        excludeEntryId: existingId,
      });
      if (impact && impact.crossedThreshold) {
        const crossedAlert: CategoryBudgetAlert = {
          category: impact.category,
          monthKey: impact.monthKey,
          budget: impact.budget,
          spent: impact.projectedSpent,
          percentUsed: impact.projectedPct,
          threshold: impact.crossedThreshold,
          severity: impact.crossedThreshold === 100 ? 'exceeded' : 'warning',
          remaining: impact.remaining,
          overBy: impact.overBy,
          txCount: 1,
        };
        setActiveBudgetToast(crossedAlert);
        void triggerCategoryBudgetNotificationIfNeeded(crossedAlert);
      }
    }
  };

  const handleSaveQuickLog = async (
    input: EntryInput,
    newPhoto?: CompressedImageResult | null
  ) => {
    await handleSaveEntry(input, undefined, newPhoto);
  };

  const handleDeleteEntry = async (entry: LedgerEntry) => {
    if (!effectiveUid) return;
    if (entry.attachmentId) {
      const attSnap = await offlineDeleteAttachment(effectiveUid, profile, entry.attachmentId);
      applySnapshotToState(attSnap);
    }
    const snap = await offlineDeleteEntry(effectiveUid, profile, entry);
    applySnapshotToState(snap);
  };

  const handleOpenNewRecurring = () => {
    if (isReadOnlyViewer) return;
    setEditingRecurringRule(null);
    setRecurringModalOpen(true);
  };

  const handleOpenEditRecurring = (rule: RecurringRule) => {
    if (isReadOnlyViewer) return;
    setEditingRecurringRule(rule);
    setRecurringModalOpen(true);
  };

  const handleSaveRecurringRule = async (
    input: RecurringRuleInput,
    existingRule?: RecurringRule
  ) => {
    if (!effectiveUid) return;
    if (existingRule) {
      const snap = await offlineUpdateRecurringRule(
        effectiveUid,
        profile,
        existingRule.id,
        existingRule,
        input,
        entries,
        selectedMonth
      );
      applySnapshotToState(snap);
    } else {
      const { snapshot } = await offlineCreateRecurringRule(
        effectiveUid,
        profile,
        input,
        entries,
        selectedMonth
      );
      applySnapshotToState(snapshot);
    }
  };

  const handleToggleRecurringActive = async (rule: RecurringRule, active: boolean) => {
    if (!effectiveUid) return;
    const snap = await offlineToggleRecurringActive(
      effectiveUid,
      profile,
      rule,
      active,
      entries,
      selectedMonth
    );
    applySnapshotToState(snap);
  };

  const handleDeleteRecurringRule = async (
    rule: RecurringRule,
    deleteFutureEntries: boolean
  ) => {
    if (!effectiveUid) return;
    const snap = await offlineDeleteRecurringRule(
      effectiveUid,
      profile,
      rule.id,
      deleteFutureEntries
    );
    applySnapshotToState(snap);
  };

  const handleSyncRecurringNow = async () => {
    if (!effectiveUid || !isOnline) return 0;
    return syncRecurringRulesHorizon(effectiveUid, profile, recurringRules, entries, selectedMonth);
  };

  const handleCreateRecurringFromEntryModal = async (input: RecurringRuleInput) => {
    if (!effectiveUid) return;
    const { snapshot } = await offlineCreateRecurringRule(
      effectiveUid,
      profile,
      input,
      entries,
      selectedMonth
    );
    applySnapshotToState(snapshot);
    const nextMonth = input.startDate.slice(0, 7);
    if (nextMonth && nextMonth !== selectedMonth) {
      setSelectedMonth(nextMonth);
    }
  };

  const handleOpenNewLoan = () => {
    if (isReadOnlyViewer) return;
    setEditingLoan(null);
    setLoanModalOpen(true);
  };

  const handleOpenEditLoan = (loan: WaqasLoanEntry) => {
    if (isReadOnlyViewer) return;
    setEditingLoan(loan);
    setLoanModalOpen(true);
  };

  const handleSaveLoan = async (
    input: WaqasLoanInput,
    existingId?: string,
    companionExpense?: WaqasLoanCompanionExpense | null
  ) => {
    if (!effectiveUid) return;
    if (existingId) {
      const snap = await offlineUpdateLoan(effectiveUid, profile, existingId, input);
      applySnapshotToState(snap);
    } else {
      const { snapshot } = await offlineCreateLoan(effectiveUid, profile, input, loans);
      applySnapshotToState(snapshot);

      if (companionExpense) {
        const noteText = [input.loanCode || suggestedLoanCode, input.purpose, input.description]
          .map((part) => (part || '').trim())
          .filter(Boolean)
          .join(' · ')
          .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

        const { snapshot: entrySnap } = await offlineCreateEntry(
          effectiveUid,
          profile,
          {
            txCode: suggestedTxCode,
            includeInShare: true,
            type: 'expense',
            amount: input.amount,
            category: companionExpense.category,
            subcategory: companionExpense.subcategory,
            date: input.date,
            paymentMethod: DIRECT_THIRD_PARTY_METHOD,
            description: noteText,
          },
          entries
        );
        applySnapshotToState(entrySnap);

        const nextMonth = input.date.slice(0, 7);
        if (nextMonth && nextMonth !== selectedMonth) {
          setSelectedMonth(nextMonth);
        }

        if (budgetAlertsEnabled) {
          const targetMonthKey = input.date.slice(0, 7);
          const impact = evaluateEntryBudgetImpact({
            entries,
            monthlyConfig: monthlyConfigs[targetMonthKey],
            monthKey: targetMonthKey,
            category: companionExpense.category,
            newAmount: input.amount,
          });
          if (impact && impact.crossedThreshold) {
            const crossedAlert: CategoryBudgetAlert = {
              category: impact.category,
              monthKey: impact.monthKey,
              budget: impact.budget,
              spent: impact.projectedSpent,
              percentUsed: impact.projectedPct,
              threshold: impact.crossedThreshold,
              severity: impact.crossedThreshold === 100 ? 'exceeded' : 'warning',
              remaining: impact.remaining,
              overBy: impact.overBy,
              txCount: 1,
            };
            setActiveBudgetToast(crossedAlert);
            void triggerCategoryBudgetNotificationIfNeeded(crossedAlert);
          }
        }

        setActionToast(
          `Saved ${input.loanCode || suggestedLoanCode} and logged matching ${companionExpense.category} expense`
        );
      }
    }
  };

  const handleDeleteLoan = async (loan: WaqasLoanEntry) => {
    if (!effectiveUid) return;
    const snap = await offlineDeleteLoan(effectiveUid, profile, loan.id);
    applySnapshotToState(snap);
  };

  // University Fee Handlers
  const handleOpenNewFee = () => {
    if (isReadOnlyViewer) return;
    setEditingFee(null);
    setFeeModalOpen(true);
  };

  const handleOpenEditFee = (fee: UniversityFeeEntry) => {
    if (isReadOnlyViewer) return;
    setEditingFee(normalizeUniversityFeeRecord(fee));
    setFeeModalOpen(true);
  };

  const handleOpenAddInstallment = (fee: UniversityFeeEntry) => {
    if (isReadOnlyViewer) return;
    setInstallmentParentFee(normalizeUniversityFeeRecord(fee));
    setEditingInstallment(null);
    setInstallmentModalOpen(true);
  };

  const handleOpenEditInstallment = (
    fee: UniversityFeeEntry,
    installment: UniversityFeeInstallment
  ) => {
    if (isReadOnlyViewer) return;
    setInstallmentParentFee(normalizeUniversityFeeRecord(fee));
    setEditingInstallment(installment);
    setInstallmentModalOpen(true);
  };

  const handleSaveUniversityFee = async (
    input: UniversityFeeInput,
    existingId?: string,
    newPhoto?: CompressedImageResult | null,
    removeAttachmentId?: string
  ) => {
    if (!effectiveUid) return;
    let finalInput: UniversityFeeInput = { ...input };

    if (removeAttachmentId) {
      const attSnap = await offlineDeleteAttachment(effectiveUid, profile, removeAttachmentId);
      applySnapshotToState(attSnap);
      if (finalInput.attachmentId === removeAttachmentId) {
        finalInput.attachmentId = undefined;
      }
    }

    if (newPhoto) {
      const { attachmentId, snapshot } = await offlineSaveAttachment(effectiveUid, profile, {
        parentType: 'universityFee',
        parentId: existingId || 'ufee_pending',
        dataUrl: newPhoto.dataUrl,
        width: newPhoto.width,
        height: newPhoto.height,
        sizeBytes: newPhoto.sizeBytes,
      });
      applySnapshotToState(snapshot);
      finalInput = { ...finalInput, attachmentId };
      if (!existingId && finalInput.installments && finalInput.installments.length === 1) {
        finalInput = {
          ...finalInput,
          installments: [{ ...finalInput.installments[0], attachmentId }],
        };
      }
    }

    if (existingId) {
      const snap = await offlineUpdateUniversityFee(effectiveUid, profile, existingId, finalInput);
      applySnapshotToState(snap);
    } else {
      const { snapshot } = await offlineCreateUniversityFee(
        effectiveUid,
        profile,
        finalInput,
        universityFees
      );
      applySnapshotToState(snapshot);
    }
  };

  const handleSaveFeeInstallment = async (
    parentFee: UniversityFeeEntry,
    nextInstallment: UniversityFeeInstallment,
    newPhoto?: CompressedImageResult | null,
    removeAttachmentId?: string
  ) => {
    if (!effectiveUid) return;
    let finalInstallment: UniversityFeeInstallment = { ...nextInstallment };

    if (removeAttachmentId) {
      const attSnap = await offlineDeleteAttachment(effectiveUid, profile, removeAttachmentId);
      applySnapshotToState(attSnap);
      if (finalInstallment.attachmentId === removeAttachmentId) {
        delete finalInstallment.attachmentId;
      }
    }

    if (newPhoto) {
      const { attachmentId, snapshot } = await offlineSaveAttachment(effectiveUid, profile, {
        parentType: 'universityFee',
        parentId: parentFee.id,
        dataUrl: newPhoto.dataUrl,
        width: newPhoto.width,
        height: newPhoto.height,
        sizeBytes: newPhoto.sizeBytes,
      });
      applySnapshotToState(snapshot);
      finalInstallment = { ...finalInstallment, attachmentId };
    }

    const currentList = resolveUniversityFeeInstallments(parentFee);
    const existsIdx = currentList.findIndex((i) => i.id === finalInstallment.id);
    const nextList =
      existsIdx >= 0
        ? currentList.map((i, idx) => (idx === existsIdx ? finalInstallment : i))
        : [...currentList, finalInstallment];

    const snap = await offlineUpdateUniversityFee(effectiveUid, profile, parentFee.id, {
      challanCode: parentFee.challanCode,
      semester: parentFee.semester,
      feeHead: parentFee.feeHead,
      status: parentFee.status,
      amount: parentFee.amount,
      date: parentFee.date || finalInstallment.date,
      dueDate: parentFee.dueDate || '',
      paymentMethod: finalInstallment.paymentMethod || parentFee.paymentMethod,
      notes: parentFee.notes || '',
      attachmentId: parentFee.attachmentId,
      logAsExpense: parentFee.logAsExpense,
      linkedEntryId: parentFee.linkedEntryId,
      installments: nextList,
    });
    applySnapshotToState(snap);
  };

  const handleDeleteFeeInstallment = async (
    parentFee: UniversityFeeEntry,
    instToDelete: UniversityFeeInstallment
  ) => {
    if (!effectiveUid) return;
    if (instToDelete.attachmentId) {
      const attSnap = await offlineDeleteAttachment(
        effectiveUid,
        profile,
        instToDelete.attachmentId
      );
      applySnapshotToState(attSnap);
    }

    const currentList = resolveUniversityFeeInstallments(parentFee);
    const nextList = currentList.filter((i) => i.id !== instToDelete.id);
    const removeParentAtt =
      instToDelete.id === 'inst_legacy_1' ||
      (instToDelete.attachmentId && instToDelete.attachmentId === parentFee.attachmentId);

    const snap = await offlineUpdateUniversityFee(effectiveUid, profile, parentFee.id, {
      challanCode: parentFee.challanCode,
      semester: parentFee.semester,
      feeHead: parentFee.feeHead,
      status: parentFee.status,
      amount: parentFee.amount,
      date: parentFee.date,
      dueDate: parentFee.dueDate || '',
      paymentMethod: parentFee.paymentMethod,
      notes: parentFee.notes || '',
      attachmentId: removeParentAtt ? undefined : parentFee.attachmentId,
      logAsExpense: parentFee.logAsExpense,
      linkedEntryId: nextList.length === 0 ? undefined : parentFee.linkedEntryId,
      installments: nextList,
    });
    applySnapshotToState(snap);
  };

  const handleDeleteUniversityFee = async (fee: UniversityFeeEntry) => {
    if (!effectiveUid) return;
    const attIds = new Set<string>();
    if (fee.attachmentId) attIds.add(fee.attachmentId);
    for (const inst of resolveUniversityFeeInstallments(fee)) {
      if (inst.attachmentId) attIds.add(inst.attachmentId);
    }
    for (const attId of attIds) {
      const attSnap = await offlineDeleteAttachment(effectiveUid, profile, attId);
      applySnapshotToState(attSnap);
    }
    const snap = await offlineDeleteUniversityFee(effectiveUid, profile, fee);
    applySnapshotToState(snap);
  };

  const handleMarkFeePaid = async (fee: UniversityFeeEntry) => {
    if (!effectiveUid) return;
    const normalizedFee = normalizeUniversityFeeRecord(fee);
    const currentList = resolveUniversityFeeInstallments(normalizedFee);
    const remaining = Math.max(
      0,
      Math.round((normalizedFee.amount - normalizedFee.paidAmount) * 100) / 100
    );
    const nextList: UniversityFeeInstallment[] =
      remaining > 0
        ? [
            ...currentList,
            {
              id: `inst_${Date.now()}`,
              installmentLabel: `Installment ${currentList.length + 1}`,
              amount: remaining,
              date: getTodayISO(),
              paymentMethod: normalizedFee.paymentMethod || 'Bank Account',
              notes: 'Marked paid in full',
              logAsExpense: normalizedFee.logAsExpense !== false,
            },
          ]
        : currentList;

    const snap = await offlineUpdateUniversityFee(effectiveUid, profile, normalizedFee.id, {
      challanCode: normalizedFee.challanCode,
      semester: normalizedFee.semester,
      feeHead: normalizedFee.feeHead,
      amount: normalizedFee.amount,
      paidAmount: normalizedFee.amount,
      status: 'paid',
      date: normalizedFee.date,
      dueDate: normalizedFee.dueDate,
      paymentMethod: normalizedFee.paymentMethod,
      notes: normalizedFee.notes,
      attachmentId: normalizedFee.attachmentId,
      logAsExpense: normalizedFee.logAsExpense,
      linkedEntryId: normalizedFee.linkedEntryId,
      installments: nextList,
    });
    applySnapshotToState(snap);
  };

  const handleSaveUniversityFeeSettings = async (
    next: Omit<UniversityFeeSettings, 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!effectiveUid) return;
    const snap = await offlineSaveUniversityFeeSettings(effectiveUid, profile, next);
    applySnapshotToState(snap);
  };

  const handleSaveMonthlyConfig = async (
    openingBalance: number,
    categoryBudgets: Record<string, number>
  ) => {
    if (!effectiveUid) return;
    const snap = await offlineSaveMonthlyConfig(
      effectiveUid,
      profile,
      selectedMonth,
      openingBalance,
      categoryBudgets
    );
    applySnapshotToState(snap);
  };

  const handleExportExcel = async () => {
    await exportMonthlyExcel({
      entries: visibleEntries,
      loans: visibleLoans,
      accounts: visibleAccountSummaries,
      monthlyConfig: currentMonthConfig,
      expenseCategoryNames,
      incomeCategoryNames,
      monthKey: selectedMonth,
      ledgerTitle,
    });
  };

  const handleDownloadImportTemplate = async () => {
    await downloadImportTemplateExcel();
  };

  const handleConfirmExcelImport = async ({
    parsed,
    skipDuplicates,
    restoreMismatchedDates,
    remapToSelectedMonth,
    applyOpeningBalance,
    applyBudgets,
  }: {
    parsed: ParsedExcelWorkbook;
    skipDuplicates: boolean;
    restoreMismatchedDates: boolean;
    remapToSelectedMonth: boolean;
    applyOpeningBalance: boolean;
    applyBudgets: boolean;
  }) => {
    if (!user) {
      return {
        importedEntries: 0,
        importedLoans: 0,
        restoredEntryDates: 0,
        restoredLoanDates: 0,
        upsertedAccounts: 0,
        updatedCategories: 0,
      };
    }

    const shouldRestore = restoreMismatchedDates && !remapToSelectedMonth;

    const entryDateUpdates = shouldRestore
      ? parsed.entries
          .filter(
            (row): row is typeof row & { matchedExistingId: string } =>
              row.matchStatus === 'date_mismatch' && Boolean(row.matchedExistingId)
          )
          .map((row) => ({
            id: row.matchedExistingId,
            date: row.input.date,
          }))
      : [];

    const loanDateUpdates = shouldRestore
      ? parsed.loans
          .filter(
            (row): row is typeof row & { matchedExistingId: string } =>
              row.matchStatus === 'date_mismatch' && Boolean(row.matchedExistingId)
          )
          .map((row) => ({
            id: row.matchedExistingId,
            date: row.input.date,
          }))
      : [];

    const chosenEntries = parsed.entries
      .filter((row) => {
        if (shouldRestore && row.matchStatus === 'date_mismatch' && row.matchedExistingId) {
          return false;
        }
        return skipDuplicates ? row.matchStatus === 'new' : true;
      })
      .map((row) => ({
        ...row.input,
        date: remapToSelectedMonth ? remapDateToMonth(row.input.date, selectedMonth) : row.input.date,
      }));

    const chosenLoans = parsed.loans
      .filter((row) => {
        if (shouldRestore && row.matchStatus === 'date_mismatch' && row.matchedExistingId) {
          return false;
        }
        return skipDuplicates ? row.matchStatus === 'new' : true;
      })
      .map((row) => ({
        ...row.input,
        date: remapToSelectedMonth ? remapDateToMonth(row.input.date, selectedMonth) : row.input.date,
      }));

    const effectiveBudgetMonthKey = remapToSelectedMonth
      ? selectedMonth
      : parsed.dashboardMonthKey ||
        (parsed.detectedMonthKeys.includes(selectedMonth)
          ? selectedMonth
          : parsed.detectedMonthKeys[parsed.detectedMonthKeys.length - 1]) ||
        selectedMonth;

    const result = await importWorkbookBatch({
      uid: user.uid,
      profile,
      entriesToImport: chosenEntries,
      loansToImport: chosenLoans,
      entryDateUpdates,
      loanDateUpdates,
      accountsToUpsert: parsed.accounts.map((a) => a.input),
      additionalCategories: parsed.discoveredCategories.filter(
        (c): c is { type: CategoryType; category: string; subcategory: string } =>
          c.type === 'income' || c.type === 'expense'
      ),
      existingEntries: entries,
      existingLoans: loans,
      existingAccounts: accounts,
      existingCategories: categories,
      targetMonthKey: effectiveBudgetMonthKey,
      importedOpeningBalance: applyOpeningBalance ? parsed.detectedOpeningBalance : null,
      importedCategoryBudgets: applyBudgets ? parsed.detectedBudgets : null,
      updateExistingAccountBalances: applyOpeningBalance,
      existingMonthConfig: monthlyConfigs[effectiveBudgetMonthKey] || null,
    });

    if (
      !remapToSelectedMonth &&
      (chosenEntries.length > 0 || entryDateUpdates.length > 0) &&
      parsed.detectedMonthKeys.length > 0 &&
      !parsed.detectedMonthKeys.includes(selectedMonth)
    ) {
      const targetMonth =
        parsed.dashboardMonthKey ||
        parsed.detectedMonthKeys[parsed.detectedMonthKeys.length - 1];
      if (targetMonth) {
        setSelectedMonth(targetMonth);
      }
    }

    return result;
  };

  const handleToggleShare = async (scope: ShareScope, enable: boolean) => {
    if (!user || !profile) return;
    if (enable) {
      await enableScopedShareLink(
        user.uid,
        profile,
        scope,
        entries,
        loans,
        monthlyConfigs,
        false
      );
    } else {
      await disableScopedShareLink(user.uid, profile, scope);
    }
  };

  const handleRotateShare = async (scope: ShareScope) => {
    if (!user || !profile) return;
    await enableScopedShareLink(user.uid, profile, scope, entries, loans, monthlyConfigs, true);
  };

  const handleSavePreferences = async (updates: {
    displayName: string;
    ledgerTitle: string;
  }) => {
    if (!effectiveUid || !profile) return;
    const snap = await offlineUpdatePreferences(effectiveUid, profile, updates);
    applySnapshotToState(snap);
  };

  const handleAddCategory = async (input: {
    name: string;
    type: CategoryType;
    subcategories: string[];
    sortOrder: number;
  }) => {
    if (!effectiveUid) return;
    const snap = await offlineAddCategory(effectiveUid, profile, input);
    applySnapshotToState(snap);
  };

  const handleUpdateCategory = async (
    categoryId: string,
    input: {
      name: string;
      type: CategoryType;
      subcategories: string[];
      sortOrder: number;
    }
  ) => {
    if (!effectiveUid) return;
    const snap = await offlineUpdateCategory(effectiveUid, profile, categoryId, input);
    applySnapshotToState(snap);
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!effectiveUid) return;
    const snap = await offlineDeleteCategory(effectiveUid, profile, categoryId);
    applySnapshotToState(snap);
  };

  const handleRestoreDefaults = async () => {
    if (!user) return 0;
    return restoreDefaultCategories(user.uid, categories);
  };

  const handleAddAccount = async (input: UserAccountInput) => {
    if (!effectiveUid) return;
    const { snapshot } = await offlineCreateAccount(effectiveUid, profile, input);
    applySnapshotToState(snapshot);
  };

  const handleUpdateAccount = async (accountId: string, input: UserAccountInput) => {
    if (!effectiveUid) return;
    const snap = await offlineUpdateAccount(effectiveUid, profile, accountId, input);
    applySnapshotToState(snap);
  };

  const handleDeleteAccount = async (accountId: string) => {
    if (!effectiveUid) return;
    const snap = await offlineDeleteAccount(effectiveUid, profile, accountId);
    applySnapshotToState(snap);
  };

  const handleMergeAccounts = async (input: MergeAccountsInput) => {
    if (!effectiveUid) return;
    const snap = await offlineMergeAccounts(effectiveUid, profile, input);
    applySnapshotToState(snap);

    const sourceKey = input.sourceAccountName.trim().toLowerCase();
    const hasTemplateMatch = quickLogTemplates.some(
      (tpl) =>
        tpl.paymentMethod.trim().toLowerCase() === sourceKey ||
        (tpl.transferToAccount || '').trim().toLowerCase() === sourceKey
    );
    if (hasTemplateMatch) {
      const nextTemplates = quickLogTemplates.map((tpl) => ({
        ...tpl,
        paymentMethod:
          tpl.paymentMethod.trim().toLowerCase() === sourceKey
            ? input.targetName
            : tpl.paymentMethod,
        ...(tpl.transferToAccount
          ? {
              transferToAccount:
                tpl.transferToAccount.trim().toLowerCase() === sourceKey
                  ? input.targetName
                  : tpl.transferToAccount,
            }
          : {}),
      }));
      saveQuickLogTemplates(nextTemplates);
    }

    if (
      selectedAccountName &&
      selectedAccountName.trim().toLowerCase() === sourceKey
    ) {
      setSelectedAccountName(input.targetName);
    }

    setActionToast(`Merged "${input.sourceAccountName}" into "${input.targetName}"`);
  };

  const handleSelectAccountAndOpen = (accountName: string) => {
    setSelectedAccountName(accountName);
    setActiveTab('accounts');
  };

  const handleRestoreVaultToZero = async (includeCategories: boolean) => {
    if (!user) {
      return {
        deletedEntries: 0,
        deletedLoans: 0,
        deletedRecurringRules: 0,
        deletedMonthlyConfigs: 0,
        deletedAccounts: 0,
        deletedCategories: 0,
        deletedUniversityFees: 0,
        deletedAttachments: 0,
      };
    }
    const result = await restoreVaultToZero(user.uid, profile, includeCategories);
    await clearOfflineStorageAfterVaultWipe(user.uid);
    setSelectedAccountName(null);
    setTxFilterIntent(null);
    return result;
  };

  const handleManualSyncNow = async () => {
    if (!effectiveUid || isReadOnlyViewer) {
      return { synced: 0, remaining: 0, error: null };
    }
    return flushOfflineSyncQueue(effectiveUid, profile);
  };

  const handleApplyOtaUpdate = async () => {
    if (!readyOtaUpdate) return;
    setOtaApplying(true);
    try {
      await applyOtaBundleAndReload(readyOtaUpdate.bundle);
    } finally {
      setOtaApplying(false);
    }
  };

  const handleCheckOtaManual = async () => {
    const res = await checkAndDownloadOtaUpdate({ force: true });
    if (res.status === 'update_ready' && res.readyUpdate) {
      setReadyOtaUpdate(res.readyUpdate);
      setOtaBannerDismissed(false);
    }
    return { status: res.status, message: res.message };
  };

  const handleSignOut = async () => {
    explicitSignOutRef.current = true;
    clearCachedUserSnapshot();
    setCachedUser(null);
    setUserRole('owner');
    setActiveLedgerUid(null);
    setViewerAccessInfo(null);
    setAuthorizedViewers([]);
    setRoleResolvedUid(null);
    setRoleResolving(false);
    setViewerRevokedMessage(null);
    setWriteAccessState({ role: 'owner', actorUid: null, ledgerUid: null });
    setBiometricLocked(false);
    if (Capacitor.isNativePlatform()) {
      try {
        if (hasConfiguredGoogleWebClientId()) {
          await SocialLogin.initialize({
            google: {
              webClientId: GOOGLE_WEB_CLIENT_ID,
              mode: 'online',
            },
          });
        }
        await SocialLogin.logout({ provider: 'google' });
      } catch {
        // Best-effort native Google sign-out
      }
    }
    await signOut(auth);
  };

  const handlePrimaryFabClick = () => {
    if (isReadOnlyViewer) return;
    if (activeTab === 'loan') {
      handleOpenNewLoan();
    } else if (activeTab === 'recurring') {
      handleOpenNewRecurring();
    } else if (activeTab === 'unifee') {
      handleOpenNewFee();
    } else if (activeTab === 'accounts' && selectedAccountName) {
      handleOpenNewEntry(selectedAccountName);
    } else {
      setQuickLogInitialType('expense');
      setQuickLogOpen(true);
    }
  };

  // Pull-to-refresh touch handlers
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (
      window.scrollY <= 2 &&
      !quickLogOpen &&
      !entryModalOpen &&
      !loanModalOpen &&
      !recurringModalOpen &&
      !feeModalOpen &&
      !moreDrawerOpen
    ) {
      pullStartYRef.current = e.touches[0].clientY;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || pullRefreshing) return;
    if (window.scrollY > 2) {
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 0) {
      setPullDistance(Math.min(84, delta * 0.45));
    }
  };

  const handleTouchEnd = () => {
    if (pullDistance >= 60 && !pullRefreshing) {
      setPullRefreshing(true);
      void Promise.all([
        !isReadOnlyViewer ? handleManualSyncNow() : Promise.resolve(),
        Capacitor.isNativePlatform() ? handleCheckOtaManual() : Promise.resolve(),
      ]).finally(() => {
        setPullRefreshing(false);
        setPullDistance(0);
      });
    } else {
      setPullDistance(0);
    }
    pullStartYRef.current = null;
  };

  if (viewerRevokedMessage && user) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-slate-950 flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-lg text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Viewer Access Unavailable
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {viewerRevokedMessage}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Signed in as {user.email}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-xs font-bold text-white cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentMonthKey = getCurrentMonthKey();

  const monthSwitcherBar = (
    <div className="flex items-center justify-between gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
      <button
        type="button"
        onClick={() => handleSelectMonthSafe(shiftMonthKey(selectedMonth, -1))}
        disabled={
          isReadOnlyViewer &&
          !isMonthAllowedForViewer(shiftMonthKey(selectedMonth, -1), viewerPermissions)
        }
        aria-label="Previous month"
        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>

      <div className="flex items-center gap-2 min-w-0">
        <select
          aria-label="Select month"
          value={selectedMonth}
          onChange={(e) => handleSelectMonthSafe(e.target.value)}
          className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white bg-transparent border-0 focus:outline-none focus:ring-2 focus:ring-teal-600 rounded-lg px-2 py-1 cursor-pointer truncate"
        >
          {visibleAvailableMonths.map((m) => (
            <option key={m} value={m} className="dark:bg-slate-900 dark:text-white">
              {formatMonthLabel(m)}
            </option>
          ))}
        </select>

        {selectedMonth !== currentMonthKey &&
          (!isReadOnlyViewer || isMonthAllowedForViewer(currentMonthKey, viewerPermissions)) && (
            <button
              type="button"
              onClick={() => handleSelectMonthSafe(currentMonthKey)}
              className="hidden sm:inline-flex min-h-[30px] items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              This Month
            </button>
          )}
      </div>

      <button
        type="button"
        onClick={() => handleSelectMonthSafe(shiftMonthKey(selectedMonth, 1))}
        disabled={
          isReadOnlyViewer &&
          !isMonthAllowedForViewer(shiftMonthKey(selectedMonth, 1), viewerPermissions)
        }
        aria-label="Next month"
        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );

  const isMoreDestinationActive =
    activeTab === 'loan' ||
    activeTab === 'recurring' ||
    activeTab === 'breakdown' ||
    activeTab === 'backup' ||
    activeTab === 'settings';

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F4F7FA] dark:bg-slate-950 flex flex-col pb-24 lg:pb-10 transition-colors"
    >
      {/* Top Bar Contract with Edge-to-Edge Safe Area Padding */}
      <header className="sticky top-0 z-30 w-full pt-safe-header bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="h-14 w-full max-w-6xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() =>
              setActiveTab(isReadOnlyViewer ? viewerAllowedTabs[0] || 'settings' : 'summary')
            }
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExpTrackerLogo className="w-8 h-8 shrink-0" />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
              ExpTracker
            </span>
          </button>

          {/* Zone 2: Desktop Single-Line Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-3 xl:gap-4 text-xs xl:text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            {(
              [
                { id: 'summary', label: 'Summary' },
                { id: 'transactions', label: 'Transactions' },
                { id: 'recurring', label: 'Recurring' },
                { id: 'accounts', label: 'Accounts' },
                { id: 'unifee', label: 'Uni Fee' },
                { id: 'loan', label: 'Waqas Loan' },
                { id: 'breakdown', label: 'Breakdown' },
                { id: 'backup', label: 'Share Links' },
                { id: 'settings', label: 'Settings' },
              ] as const
            )
              .filter((item) => !isReadOnlyViewer || viewerAllowedTabs.includes(item.id))
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'accounts' && activeTab !== 'accounts') {
                      setSelectedAccountName(null);
                    }
                    setActiveTab(item.id);
                  }}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTab === item.id
                      ? 'text-teal-700 dark:text-teal-400 font-bold border-b-2 border-teal-700 dark:border-teal-400'
                      : 'hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
          </nav>

          {/* Zone 3: Theme Toggle, Balance Mask Toggle, Sync Status Pill & Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={toggleMaskBalances}
              aria-label={maskBalances ? 'Show rupee balances' : 'Hide rupee balances'}
              title={maskBalances ? 'Show rupee balances' : 'Hide rupee balances'}
              className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                maskBalances
                  ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {maskBalances ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (
                  !isReadOnlyViewer &&
                  isOnline &&
                  syncStatus.pendingCount > 0 &&
                  !syncStatus.isSyncing
                ) {
                  void handleManualSyncNow();
                } else {
                  setActiveTab('settings');
                }
              }}
              aria-label={
                !isOnline
                  ? `Offline mode, ${syncStatus.pendingCount} pending sync items`
                  : isReadOnlyViewer
                    ? 'Read-only live view'
                    : syncStatus.isSyncing || showBackgroundAuthSync
                      ? 'Syncing changes'
                      : syncStatus.pendingCount > 0
                        ? `${syncStatus.pendingCount} pending sync items`
                        : 'All changes synced'
              }
              className={`min-h-[30px] inline-flex items-center gap-1 rounded-full border px-2 sm:px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                !isOnline
                  ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : isReadOnlyViewer
                    ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300'
                    : syncStatus.isSyncing || showBackgroundAuthSync
                      ? 'border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                      : syncStatus.pendingCount > 0
                        ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {!isOnline ? (
                <CloudOff className="w-3 h-3 shrink-0" />
              ) : isReadOnlyViewer ? (
                <Lock className="w-3 h-3 shrink-0" />
              ) : syncStatus.isSyncing || showBackgroundAuthSync ? (
                <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
              ) : syncStatus.pendingCount > 0 ? (
                <RefreshCw className="w-3 h-3 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3 h-3 shrink-0" />
              )}
              <span>
                {!isOnline
                  ? syncStatus.pendingCount > 0 && !isReadOnlyViewer
                    ? `Offline · ${syncStatus.pendingCount}`
                    : 'Offline'
                  : isReadOnlyViewer
                    ? 'Read-Only'
                    : syncStatus.isSyncing || showBackgroundAuthSync
                      ? 'Syncing...'
                      : syncStatus.pendingCount > 0
                        ? `${syncStatus.pendingCount} pending`
                        : 'Synced'}
              </span>
            </button>

            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              aria-label="Open Settings"
              className={`lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'settings'
                  ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {!isReadOnlyViewer && (
              <button
                type="button"
                onClick={handlePrimaryFabClick}
                className="hidden lg:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {activeTab === 'loan'
                    ? 'Add Loan Entry'
                    : activeTab === 'recurring'
                      ? 'New Recurring'
                      : activeTab === 'unifee'
                        ? 'Add Fee Challan'
                        : 'Add Entry'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Prominent Read-Only Viewer Mode Banner */}
      {isReadOnlyViewer && (
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-3">
          <div
            role="status"
            className="rounded-2xl bg-indigo-950 border border-indigo-800 text-white px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-indigo-800/80 text-indigo-200 flex items-center justify-center shrink-0">
                <Lock className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  Viewing{' '}
                  {profile?.displayName ||
                    profile?.email ||
                    viewerAccessInfo?.ownerEmail ||
                    'Owner'}
                  &apos;s Ledger (Read-Only Mode)
                </p>
                <p className="text-[11px] text-indigo-200/90 truncate">
                  Signed in as {user?.email || cachedUser?.email || 'Viewer'}
                  {viewerAccessInfo?.label ? ` · ${viewerAccessInfo.label}` : ''} · Edits and
                  deletions are disabled
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white px-3 py-1 text-xs font-bold transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* Non-intrusive Over-The-Air Update Ready Banner */}
      {readyOtaUpdate && !otaBannerDismissed && (
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-3">
          <div
            role="status"
            className="rounded-2xl bg-teal-700 text-white px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-teal-200 shrink-0" />
              <span className="text-xs font-semibold truncate">
                Update Ready (v{readyOtaUpdate.version})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={otaApplying}
                onClick={handleApplyOtaUpdate}
                className="min-h-[32px] inline-flex items-center gap-1.5 rounded-xl bg-white text-teal-900 px-3 py-1 text-xs font-bold hover:bg-teal-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{otaApplying ? 'Reloading...' : 'Tap to Reload'}</span>
              </button>
              <button
                type="button"
                onClick={() => setOtaBannerDismissed(true)}
                aria-label="Dismiss update banner"
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proactive Post-Save Category Budget Alert Banner (80% & 100% Crossing) */}
      {activeBudgetToast && (
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-3">
          <div
            role="alert"
            className={`rounded-2xl px-4 py-2.5 shadow-sm border flex flex-wrap items-center justify-between gap-2 ${
              activeBudgetToast.severity === 'exceeded'
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-amber-500 text-slate-950 border-amber-600'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {activeBudgetToast.severity === 'exceeded' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span className="text-xs font-bold truncate tabular-nums">
                {activeBudgetToast.severity === 'exceeded'
                  ? `Budget Limit Exceeded: ${activeBudgetToast.category} reached ${activeBudgetToast.percentUsed.toFixed(0)}% (Rs. ${activeBudgetToast.spent.toLocaleString('en-PK')} / Rs. ${activeBudgetToast.budget.toLocaleString('en-PK')})`
                  : `80% Budget Alert: ${activeBudgetToast.category} reached ${activeBudgetToast.percentUsed.toFixed(0)}% of monthly limit`}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedMonth(activeBudgetToast.monthKey);
                  setActiveTab('summary');
                  setActiveBudgetToast(null);
                }}
                className="min-h-[30px] rounded-xl bg-white/95 text-slate-900 px-3 py-1 text-xs font-bold hover:bg-white cursor-pointer"
              >
                Review Budgets
              </button>
              <button
                type="button"
                onClick={() => setActiveBudgetToast(null)}
                aria-label="Dismiss budget alert banner"
                className="p-1 rounded-lg hover:bg-black/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pull-to-refresh Indicator */}
      {(pullDistance > 12 || pullRefreshing) && (
        <div
          className="flex items-center justify-center py-2 text-xs font-semibold text-teal-700 dark:text-teal-300"
          style={{ height: pullRefreshing ? 36 : Math.max(24, pullDistance * 0.5) }}
        >
          <RefreshCw className={`w-4 h-4 mr-1.5 ${pullRefreshing ? 'animate-spin' : ''}`} />
          <span>
            {pullRefreshing
              ? 'Refreshing & checking updates...'
              : pullDistance >= 60
                ? 'Release to sync & check updates'
                : 'Pull down to refresh'}
          </span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {syncNotice && (
          <div
            role="status"
            className="mb-4 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200"
          >
            {syncNotice}
          </div>
        )}
        {dataLoading && !profile ? (
          <div className="space-y-5" aria-busy="true" aria-label="Loading ledger">
            <div className="h-14 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800" />
            <div className="h-52 rounded-3xl bg-slate-900/90" />
            <div className="h-64 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800" />
          </div>
        ) : (
          <>
            {activeTab === 'summary' && (!isReadOnlyViewer || viewerPermissions.canViewSummary) && (
              <div className="space-y-5">
                <MonthlySummaryView
                  selectedMonth={selectedMonth}
                  onSelectMonth={handleSelectMonthSafe}
                  availableMonths={visibleAvailableMonths}
                  monthEntries={monthEntries}
                  monthlyConfig={currentMonthConfig}
                  previousMonthConfig={previousMonthConfig}
                  previousMonthClosingBalance={previousMonthClosingBalance}
                  categories={categories}
                  currency={currency}
                  readOnly={isReadOnlyViewer}
                  viewerMode={isReadOnlyViewer}
                  showLoanSummary={!isReadOnlyViewer || viewerPermissions.canViewWaqasLoan}
                  upcomingDuesNode={
                    !dueBannerDismissed && visibleUpcomingDues.length > 0 ? (
                      <UpcomingDuesCard
                        dues={visibleUpcomingDues}
                        readOnly={isReadOnlyViewer}
                        onDismiss={() => setDueBannerDismissed(true)}
                        onMarkFeePaid={handleMarkFeePaid}
                        onOpenUniversityFee={
                          !isReadOnlyViewer || viewerPermissions.canViewUniFee
                            ? () => setActiveTab('unifee')
                            : undefined
                        }
                        onOpenRecurring={
                          !isReadOnlyViewer || viewerPermissions.canViewRecurring
                            ? () => setActiveTab('recurring')
                            : undefined
                        }
                      />
                    ) : null
                  }
                  loanStats={
                    !isReadOnlyViewer || viewerPermissions.canViewWaqasLoan ? loanStats : undefined
                  }
                  accountSummaries={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? visibleAccountSummaries
                      : undefined
                  }
                  totalAccountsBalance={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? accountLedger.totalBalance
                      : undefined
                  }
                  allEntries={visibleEntries}
                  periodInflow={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? accountLedger.totalInflow
                      : undefined
                  }
                  periodOutflow={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? accountLedger.totalOutflow
                      : undefined
                  }
                  onSelectAccount={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? handleSelectAccountAndOpen
                      : undefined
                  }
                  onSelectCategory={
                    !isReadOnlyViewer || viewerPermissions.canViewTransactions
                      ? handleSelectCategoryAndOpen
                      : undefined
                  }
                  onAddEntry={isReadOnlyViewer ? undefined : () => setQuickLogOpen(true)}
                  onOpenAccountsTab={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? () => {
                          setSelectedAccountName(null);
                          setActiveTab('accounts');
                        }
                      : undefined
                  }
                  onOpenBreakdownTab={() => setActiveTab('breakdown')}
                  onSaveMonthlyConfig={isReadOnlyViewer ? undefined : handleSaveMonthlyConfig}
                  onOpenLoanTab={
                    !isReadOnlyViewer || viewerPermissions.canViewWaqasLoan
                      ? () => setActiveTab('loan')
                      : undefined
                  }
                  budgetAlertsEnabled={budgetAlertsEnabled}
                />

                {/* Quick Actions Strip */}
                <div className="w-full min-w-0 overflow-hidden flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4">
                  <div className="min-w-0 w-full sm:w-auto">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{ledgerTitle}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                      Currency: PKR (Rs.) ·{' '}
                      {isReadOnlyViewer
                        ? 'Read-only viewer access'
                        : profile?.txShareEnabled || profile?.loanShareEnabled || profile?.shareEnabled
                          ? 'Read-only share link(s) active'
                          : 'Private ledger'}
                    </p>
                  </div>
                  <div className="w-full sm:w-auto min-w-0 grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2">
                    {(!isReadOnlyViewer || viewerPermissions.canViewUniFee) && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('unifee')}
                        className="min-h-[42px] sm:min-h-[38px] w-full sm:w-auto min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <GraduationCap className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate">Uni Fee Ledger</span>
                      </button>
                    )}
                    {(!isReadOnlyViewer || viewerPermissions.canViewTransactions) && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('transactions')}
                        className="min-h-[42px] sm:min-h-[38px] w-full sm:w-auto min-w-0 inline-flex items-center justify-center px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <span className="truncate">View Transactions</span>
                      </button>
                    )}
                    {(!isReadOnlyViewer || viewerPermissions.canViewRecurring) && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('recurring')}
                        className="min-h-[42px] sm:min-h-[38px] w-full sm:w-auto min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <Repeat className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Recurring &amp; Forecast</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('settings')}
                      className="min-h-[42px] sm:min-h-[38px] w-full sm:w-auto min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span className="truncate">
                        {isReadOnlyViewer ? 'Export & Settings' : 'Excel & Settings'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'transactions' && (!isReadOnlyViewer || viewerPermissions.canViewTransactions) && (
              <div className="space-y-5">
                {monthSwitcherBar}
                <TransactionList
                  entries={monthEntries}
                  currency={currency}
                  readOnly={isReadOnlyViewer}
                  initialCategoryFilter={txFilterIntent}
                  attachments={attachments}
                  onPreviewAttachment={(att, title) =>
                    setPreviewAttachment({ attachment: att, title })
                  }
                  onEdit={handleOpenEditEntry}
                  onDuplicate={handleDuplicateEntry}
                  onDelete={setDeletingEntry}
                  onExportExcel={handleExportExcel}
                  onAddFirst={isReadOnlyViewer ? undefined : () => setQuickLogOpen(true)}
                />
              </div>
            )}

            {activeTab === 'recurring' && (!isReadOnlyViewer || viewerPermissions.canViewRecurring) && (
              <RecurringView
                rules={visibleRecurringRules}
                entries={visibleEntries}
                monthlyConfigs={visibleMonthlyConfigs}
                selectedMonth={selectedMonth}
                currency={currency}
                readOnly={isReadOnlyViewer}
                onAddNew={handleOpenNewRecurring}
                onEdit={handleOpenEditRecurring}
                onToggleActive={handleToggleRecurringActive}
                onDelete={handleDeleteRecurringRule}
                onSyncNow={handleSyncRecurringNow}
                onOpenMonthSummary={(mKey) => {
                  handleSelectMonthSafe(mKey);
                  if (!isReadOnlyViewer || viewerPermissions.canViewSummary) {
                    setActiveTab('summary');
                  }
                }}
                onOpenMonthTransactions={(mKey) => {
                  handleSelectMonthSafe(mKey);
                  if (!isReadOnlyViewer || viewerPermissions.canViewTransactions) {
                    setActiveTab('transactions');
                  }
                }}
              />
            )}

            {activeTab === 'accounts' && (!isReadOnlyViewer || viewerPermissions.canViewAccounts) && (
              <AccountsView
                accounts={accounts}
                accountSummaries={visibleAccountSummaries}
                totalBalance={accountLedger.totalBalance}
                totalOpeningBalance={accountLedger.totalOpeningBalance}
                totalInflow={accountLedger.totalInflow}
                totalOutflow={accountLedger.totalOutflow}
                entries={visibleEntries}
                loans={visibleLoans}
                selectedMonth={selectedMonth}
                currency={currency}
                selectedAccountName={selectedAccountName}
                readOnly={isReadOnlyViewer}
                onSelectAccount={setSelectedAccountName}
                onAddAccount={handleAddAccount}
                onUpdateAccount={handleUpdateAccount}
                onMergeAccount={handleMergeAccounts}
                onDeleteAccount={handleDeleteAccount}
                onAddEntryForAccount={(accountName) => handleOpenNewEntry(accountName)}
                onEditEntry={handleOpenEditEntry}
                onDeleteEntry={setDeletingEntry}
                onEditLoan={handleOpenEditLoan}
              />
            )}

            {activeTab === 'unifee' && (!isReadOnlyViewer || viewerPermissions.canViewUniFee) && (
              <UniversityFeeView
                fees={visibleUniversityFees}
                settings={universityFeeSettings}
                attachments={attachments}
                ledgerTitle={ledgerTitle}
                readOnly={isReadOnlyViewer}
                onAddFee={handleOpenNewFee}
                onEditFee={handleOpenEditFee}
                onAddInstallment={handleOpenAddInstallment}
                onEditInstallment={handleOpenEditInstallment}
                onSaveSettings={handleSaveUniversityFeeSettings}
                onPreviewAttachment={(att, title) =>
                  setPreviewAttachment({ attachment: att, title })
                }
              />
            )}

            {activeTab === 'loan' && (!isReadOnlyViewer || viewerPermissions.canViewWaqasLoan) && (
              <WaqasLoanView
                loans={visibleLoans}
                currency={currency}
                readOnly={isReadOnlyViewer}
                onAddNew={handleOpenNewLoan}
                onEdit={handleOpenEditLoan}
                onDelete={handleDeleteLoan}
                onExportExcel={handleExportExcel}
              />
            )}

            {activeTab === 'breakdown' && (!isReadOnlyViewer || viewerPermissions.canViewSummary) && (
              <div className="space-y-5">
                {monthSwitcherBar}
                <AnalyticsView
                  allEntries={visibleEntries}
                  monthEntries={monthEntries}
                  selectedMonth={selectedMonth}
                  monthlyConfig={currentMonthConfig}
                  currency={currency}
                  readOnly={isReadOnlyViewer}
                  viewerMode={isReadOnlyViewer}
                  recurringRules={visibleRecurringRules}
                  universityFees={visibleUniversityFees}
                  totalWalletBalance={
                    !isReadOnlyViewer || viewerPermissions.canViewAccounts
                      ? accountLedger.totalBalance
                      : null
                  }
                  onSelectMonth={handleSelectMonthSafe}
                  onSelectCategory={
                    !isReadOnlyViewer || viewerPermissions.canViewTransactions
                      ? handleSelectCategoryAndOpen
                      : undefined
                  }
                  onOpenUniversityFee={
                    !isReadOnlyViewer || viewerPermissions.canViewUniFee
                      ? () => setActiveTab('unifee')
                      : undefined
                  }
                  onOpenRecurring={
                    !isReadOnlyViewer || viewerPermissions.canViewRecurring
                      ? () => setActiveTab('recurring')
                      : undefined
                  }
                  budgetAlertsEnabled={budgetAlertsEnabled}
                />
              </div>
            )}

            {activeTab === 'backup' && !isReadOnlyViewer && profile && (
              <div className="max-w-3xl mx-auto">
                <ShareAndBackupView
                  profile={profile}
                  authorizedViewers={authorizedViewers}
                  availableMonths={availableMonths}
                  onToggleShare={handleToggleShare}
                  onRotateShare={handleRotateShare}
                  onOpenSharePreview={(token) => setPreviewToken(token)}
                  onOpenSettings={() => setActiveTab('settings')}
                  onGrantViewerByEmail={async (email, label) => {
                    if (!user) throw new Error('Please sign in first.');
                    await grantViewerAccessByEmail(user, email, label);
                  }}
                  onCreateViewerLogin={async (label, email, password) => {
                    if (!user) throw new Error('Please sign in first.');
                    await provisionViewerEmailPasswordAccount(user, label, email, password);
                  }}
                  onToggleViewerActive={async (viewerEmail, active) => {
                    if (!user) throw new Error('Please sign in first.');
                    await toggleViewerAccess(user.uid, viewerEmail, active);
                  }}
                  onUpdateViewerPermissions={async (viewerEmail, permissions) => {
                    if (!user) throw new Error('Please sign in first.');
                    await updateViewerPermissions(user.uid, viewerEmail, permissions);
                  }}
                  onRevokeViewerAccess={async (viewerEmail) => {
                    if (!user) throw new Error('Please sign in first.');
                    await revokeViewerAccess(user.uid, viewerEmail);
                  }}
                />
              </div>
            )}

            {activeTab === 'settings' && profile && (
              <div className="max-w-3xl mx-auto">
                <SettingsView
                  profile={profile}
                  categories={categories}
                  accounts={accounts}
                  accountSummaries={visibleAccountSummaries}
                  allEntries={visibleEntries}
                  loans={visibleLoans}
                  recurringRulesCount={visibleRecurringRules.length}
                  selectedMonth={selectedMonth}
                  monthEntriesCount={monthEntries.length}
                  currency={currency}
                  readOnly={isReadOnlyViewer}
                  viewerEmail={user?.email || cachedUser?.email || ''}
                  onAddCategory={handleAddCategory}
                  onUpdateCategory={handleUpdateCategory}
                  onDeleteCategory={handleDeleteCategory}
                  onRestoreDefaults={handleRestoreDefaults}
                  onAddAccount={handleAddAccount}
                  onUpdateAccount={handleUpdateAccount}
                  onDeleteAccount={handleDeleteAccount}
                  onOpenAccountTransactions={handleSelectAccountAndOpen}
                  onExportExcel={handleExportExcel}
                  onDownloadTemplate={handleDownloadImportTemplate}
                  onConfirmImport={handleConfirmExcelImport}
                  onJumpToTransactions={() => setActiveTab('transactions')}
                  onSavePreferences={handleSavePreferences}
                  onRestoreVaultToZero={handleRestoreVaultToZero}
                  onSignOut={handleSignOut}
                  isOnline={isOnline}
                  isSyncing={syncStatus.isSyncing}
                  pendingSyncCount={syncStatus.pendingCount}
                  lastSyncedAt={syncStatus.lastSyncedAt}
                  lastSyncError={syncStatus.lastSyncError}
                  onSyncNow={handleManualSyncNow}
                  onReplayTour={() => setTourOpen(true)}
                  onOpenUniversityFee={() => setActiveTab('unifee')}
                  pendingOtaUpdate={readyOtaUpdate}
                  onApplyOtaUpdate={handleApplyOtaUpdate}
                  onCheckOtaUpdate={handleCheckOtaManual}
                  onBudgetAlertsChange={setBudgetAlertsEnabledState}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* Quick + Floating Action Button (Mobile Thumb Zone, Owner Only) */}
      {!isReadOnlyViewer && (
        <button
          type="button"
          onClick={handlePrimaryFabClick}
          aria-label={
            activeTab === 'loan'
              ? 'Add Waqas Loan entry'
              : activeTab === 'recurring'
                ? 'Add recurring schedule'
                : activeTab === 'unifee'
                  ? 'Add University Fee challan'
                  : 'Quick Log entry'
          }
          className="lg:hidden fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-40 w-14 h-14 rounded-2xl bg-teal-700 text-white shadow-lg shadow-teal-900/25 flex items-center justify-center hover:bg-teal-800 active:scale-95 transition-transform cursor-pointer"
        >
          <Plus className="w-7 h-7" />
        </button>
      )}

      {/* Mobile Fixed Bottom Navigation Bar (dynamic permitted destinations + safe-area) */}
      <nav
        aria-label="Mobile bottom navigation"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[4rem] pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid items-center ${
          (['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5'][
            [
              { id: 'summary' as const },
              { id: 'transactions' as const },
              { id: 'accounts' as const },
              { id: 'unifee' as const },
            ].filter((t) => !isReadOnlyViewer || viewerAllowedTabs.includes(t.id)).length
          ] || 'grid-cols-5')
        }`}
      >
        {(
          [
            { id: 'summary' as const, label: 'Summary', icon: Home },
            { id: 'transactions' as const, label: 'Entries', icon: Receipt },
            { id: 'accounts' as const, label: 'Accounts', icon: Landmark },
            { id: 'unifee' as const, label: 'Uni Fee', icon: GraduationCap },
          ] as const
        )
          .filter((item) => !isReadOnlyViewer || viewerAllowedTabs.includes(item.id))
          .map((item) => {
            const Icon = item.icon;
            const isSelected = activeTab === item.id && !moreDrawerOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMoreDrawerOpen(false);
                  if (item.id === 'accounts') setSelectedAccountName(null);
                  setActiveTab(item.id);
                }}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  isSelected
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold">{item.label}</span>
              </button>
            );
          })}

        <button
          type="button"
          onClick={() => setMoreDrawerOpen((prev) => !prev)}
          aria-expanded={moreDrawerOpen}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            moreDrawerOpen || isMoreDestinationActive
              ? 'text-teal-700 dark:text-teal-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span className="text-[10px] font-semibold">More</span>
        </button>
      </nav>

      {/* Mobile "More" Bottom Drawer */}
      {moreDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end"
          onClick={() => setMoreDrawerOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                More Ledgers &amp; Tools
              </p>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { id: 'loan', label: 'Waqas Loan', icon: HandCoins },
                  { id: 'recurring', label: 'Recurring', icon: Repeat },
                  { id: 'breakdown', label: 'Breakdown', icon: PieChart },
                  { id: 'backup', label: 'Share Links', icon: Share2 },
                  { id: 'settings', label: 'Settings', icon: Settings },
                ] as const
              )
                .filter((item) => !isReadOnlyViewer || viewerAllowedTabs.includes(item.id))
                .map((item) => {
                  const Icon = item.icon;
                  const isSelected = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMoreDrawerOpen(false);
                      }}
                      className={`min-h-[48px] flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Double-tap Back Exit Toast */}
      {exitToastVisible && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[75] rounded-full bg-slate-900 dark:bg-slate-800 text-white px-4 py-2 text-xs font-semibold shadow-lg pointer-events-none"
        >
          Press back again to exit ExpTracker
        </div>
      )}

      {/* Action Success Toast */}
      {actionToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-[75] max-w-[calc(100vw-2rem)] rounded-2xl bg-emerald-700 text-white px-4 py-2.5 text-xs font-semibold shadow-lg flex items-center gap-2 border border-emerald-600"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-200" />
          <span className="truncate">{actionToast}</span>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Modals & Overlays (Write modals mounted for Owner only) */}
      {!isReadOnlyViewer && (
        <>
          <QuickLogSheet
            isOpen={quickLogOpen}
            initialType={quickLogInitialType}
            defaultMonthKey={selectedMonth}
            accountNames={accountNames}
            categories={categories}
            suggestedTxCode={suggestedTxCode}
            entries={entries}
            monthlyConfigs={monthlyConfigs}
            budgetAlertsEnabled={budgetAlertsEnabled}
            onClose={() => setQuickLogOpen(false)}
            onOpenFullForm={() => {
              setQuickLogOpen(false);
              handleOpenNewEntry();
            }}
            onSave={handleSaveQuickLog}
          />

          <EntrySheetModal
            isOpen={entryModalOpen}
            editingEntry={editingEntry}
            duplicateFrom={duplicateSource}
            suggestedTxCode={suggestedTxCode}
            defaultMonthKey={selectedMonth}
            defaultPaymentMethod={entryDefaultMethod}
            accountNames={accountNames}
            categories={categories}
            attachments={attachments}
            entries={entries}
            monthlyConfigs={monthlyConfigs}
            budgetAlertsEnabled={budgetAlertsEnabled}
            onClose={() => {
              setEntryModalOpen(false);
              setDuplicateSource(null);
              setEntryDefaultMethod(undefined);
            }}
            onOpenSettings={() => setActiveTab('settings')}
            onSave={handleSaveEntry}
            onCreateRecurring={handleCreateRecurringFromEntryModal}
            onDelete={handleDeleteEntry}
          />

          <RecurringRuleModal
            isOpen={recurringModalOpen}
            editingRule={editingRecurringRule}
            defaultMonthKey={selectedMonth}
            accountNames={accountNames}
            categories={categories}
            onClose={() => {
              setRecurringModalOpen(false);
              setEditingRecurringRule(null);
            }}
            onSave={handleSaveRecurringRule}
            onDelete={handleDeleteRecurringRule}
          />

          <WaqasLoanModal
            isOpen={loanModalOpen}
            editingLoan={editingLoan}
            suggestedCode={suggestedLoanCode}
            accountNames={accountNames}
            categories={categories}
            defaultPaymentMethod={
              activeTab === 'accounts' ? selectedAccountName || undefined : undefined
            }
            onClose={() => setLoanModalOpen(false)}
            onSave={handleSaveLoan}
            onDelete={handleDeleteLoan}
          />

          <UniversityFeeModal
            isOpen={feeModalOpen}
            editingFee={editingFee}
            suggestedCode={suggestedFeeCode}
            feeSettings={universityFeeSettings}
            accountNames={accountNames}
            attachments={attachments}
            onClose={() => setFeeModalOpen(false)}
            onSave={handleSaveUniversityFee}
            onDelete={handleDeleteUniversityFee}
            onOpenInstallmentModal={(fee, inst) => {
              if (inst) {
                handleOpenEditInstallment(fee, inst);
              } else {
                handleOpenAddInstallment(fee);
              }
            }}
          />

          <UniversityFeeInstallmentModal
            isOpen={installmentModalOpen}
            parentFee={installmentParentFee}
            editingInstallment={editingInstallment}
            accountNames={accountNames}
            attachments={attachments}
            defaultLogAsExpense={universityFeeSettings?.defaultLogAsExpense !== false}
            onClose={() => setInstallmentModalOpen(false)}
            onSave={handleSaveFeeInstallment}
            onDelete={handleDeleteFeeInstallment}
          />

          <DeleteConfirmModal
            entry={deletingEntry}
            currency={currency}
            onCancel={() => setDeletingEntry(null)}
            onConfirm={handleDeleteEntry}
          />
        </>
      )}

      <ReceiptLightboxModal
        attachment={previewAttachment?.attachment || null}
        title={previewAttachment?.title}
        onClose={() => setPreviewAttachment(null)}
      />

      <QuickTourModal
        isOpen={tourOpen}
        onComplete={() => {
          markTourCompleted(true);
          setTourOpen(false);
        }}
        onSkip={() => {
          markTourCompleted(true);
          setTourOpen(false);
        }}
      />

      <BiometricLockOverlay
        locked={biometricLocked}
        appSwitcherShield={appSwitcherShield}
        errorMsg={biometricError}
        verifying={biometricVerifying}
        onUnlock={triggerBiometricUnlock}
      />
    </div>
  );
}
