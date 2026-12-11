import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Fingerprint,
  FolderPlus,
  GraduationCap,
  HelpCircle,
  Landmark,
  LogOut,
  Moon,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import {
  checkBiometricAvailability,
  isBiometricLockEnabled,
  setBiometricLockEnabled,
  verifyBiometricIdentity,
} from '../services/biometricService';
import {
  isBudgetAlertsEnabled,
  setBudgetAlertsEnabled,
} from '../services/budgetAlertService';
import type { RestoreVaultResult } from '../services/ledgerService';
import { isDueAlertsEnabled, setDueAlertsEnabled } from '../services/notificationService';
import {
  getBuiltInAppVersion,
  getCurrentRunningOtaVersion,
  getLastOtaCheckTimestamp,
  getOtaManifestUrl,
  setOtaManifestUrlOverride,
  type OtaReadyUpdate,
} from '../services/otaUpdateService';
import {
  VALIDATION_LIMITS,
  type AccountSummary,
  type AccountType,
  type CategoryType,
  type LedgerEntry,
  type QuickLogTemplate,
  type UserAccount,
  type UserAccountInput,
  type UserCategory,
  type UserProfile,
  type WaqasLoanEntry,
} from '../types';
import { formatCurrency } from '../utils/formatters';
import type { ParsedExcelWorkbook } from '../utils/importExcel';
import { ExcelBackupImportSection } from './ExcelBackupImportSection';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  profile: UserProfile;
  categories: UserCategory[];
  accounts: UserAccount[];
  accountSummaries: AccountSummary[];
  allEntries: LedgerEntry[];
  loans: WaqasLoanEntry[];
  recurringRulesCount: number;
  selectedMonth: string;
  monthEntriesCount: number;
  currency: string;
  onAddCategory: (input: {
    name: string;
    type: CategoryType;
    subcategories: string[];
    sortOrder: number;
  }) => Promise<void>;
  onUpdateCategory: (
    categoryId: string,
    input: {
      name: string;
      type: CategoryType;
      subcategories: string[];
      sortOrder: number;
    }
  ) => Promise<void>;
  onDeleteCategory: (categoryId: string) => Promise<void>;
  onRestoreDefaults: () => Promise<number>;
  onAddAccount: (input: UserAccountInput) => Promise<void>;
  onUpdateAccount: (accountId: string, input: UserAccountInput) => Promise<void>;
  onDeleteAccount: (accountId: string) => Promise<void>;
  onOpenAccountTransactions: (accountName: string) => void;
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
  onSavePreferences: (updates: { displayName: string; ledgerTitle: string }) => Promise<void>;
  onRestoreVaultToZero: (includeCategories: boolean) => Promise<RestoreVaultResult>;
  onSignOut: () => Promise<void>;
  isOnline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  onSyncNow: () => Promise<{ synced: number; remaining: number; error: string | null }>;
  onReplayTour?: () => void;
  onOpenUniversityFee?: () => void;
  pendingOtaUpdate?: OtaReadyUpdate | null;
  onApplyOtaUpdate?: () => Promise<void>;
  onCheckOtaUpdate?: () => Promise<{ status: string; message: string }>;
  onBudgetAlertsChange?: (enabled: boolean) => void;
  readOnly?: boolean;
  viewerEmail?: string;
}

type AccordionSectionId =
  | 'appearance'
  | 'account'
  | 'sync_ota'
  | 'ledgers_data'
  | 'backup_danger'
  | 'help';

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  categories,
  accounts,
  accountSummaries,
  allEntries,
  loans,
  recurringRulesCount,
  selectedMonth,
  monthEntriesCount,
  currency,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onRestoreDefaults,
  onAddAccount,
  onUpdateAccount,
  onDeleteAccount,
  onOpenAccountTransactions,
  onExportExcel,
  onDownloadTemplate,
  onConfirmImport,
  onJumpToTransactions,
  onSavePreferences,
  onRestoreVaultToZero,
  onSignOut,
  isOnline,
  isSyncing,
  pendingSyncCount,
  lastSyncedAt,
  lastSyncError,
  onSyncNow,
  onReplayTour,
  onOpenUniversityFee,
  pendingOtaUpdate,
  onApplyOtaUpdate,
  onCheckOtaUpdate,
  onBudgetAlertsChange,
  readOnly = false,
  viewerEmail = '',
}) => {
  const {
    theme,
    toggleTheme,
    maskBalances,
    setMaskBalances,
    quickLogTemplates,
    saveQuickLogTemplates,
    resetQuickLogTemplates,
  } = useAppPreferences();

  const [openSections, setOpenSections] = useState<Record<AccordionSectionId, boolean>>({
    appearance: true,
    account: false,
    sync_ota: false,
    ledgers_data: false,
    backup_danger: false,
    help: false,
  });

  const toggleSection = (id: AccordionSectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Biometric & Due Alerts
  const [biometricEnabled, setBiometricEnabledState] = useState<boolean>(() =>
    isBiometricLockEnabled()
  );
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricMsg, setBiometricMsg] = useState<string | null>(null);
  const [dueAlertsEnabled, setDueAlertsEnabledState] = useState<boolean>(() =>
    isDueAlertsEnabled()
  );
  const [budgetAlertsEnabled, setBudgetAlertsEnabledState] = useState<boolean>(() =>
    isBudgetAlertsEnabled()
  );

  // OTA & Sync
  const [runningOtaVersion, setRunningOtaVersion] = useState<string>(() => getBuiltInAppVersion());
  const [otaManifestUrl, setOtaManifestUrl] = useState<string>(() => getOtaManifestUrl());
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaApplying, setOtaApplying] = useState(false);
  const [otaStatusMsg, setOtaStatusMsg] = useState<string | null>(null);
  const [manualSyncMsg, setManualSyncMsg] = useState<string | null>(null);

  useEffect(() => {
    void getCurrentRunningOtaVersion().then(setRunningOtaVersion);
  }, []);

  // Quick-Log Templates Editor
  const [tplLabel, setTplLabel] = useState('');
  const [tplType, setTplType] = useState<'expense' | 'income'>('expense');
  const [tplCategory, setTplCategory] = useState('University Travel');
  const [tplSubcategory, setTplSubcategory] = useState('');
  const [tplMethod, setTplMethod] = useState('Cash');
  const [tplAmount, setTplAmount] = useState('');

  const allEntriesCount = allEntries.length;

  // Categories Manager State
  const [activeType, setActiveType] = useState<CategoryType>('expense');
  const [newCatName, setNewCatName] = useState('');
  const [newCatSubInput, setNewCatSubInput] = useState('');
  const [catBusy, setCatBusy] = useState(false);
  const [catFeedback, setCatFeedback] = useState<string | null>(null);
  const [catError, setCatError] = useState<string | null>(null);

  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [subInputs, setSubInputs] = useState<Record<string, string>>({});
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  // Accounts & Opening Balances State
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState<AccountType>('bank');
  const [newAccOpening, setNewAccOpening] = useState('');
  const [accBusy, setAccBusy] = useState(false);
  const [accFeedback, setAccFeedback] = useState<string | null>(null);
  const [accError, setAccError] = useState<string | null>(null);
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [editingAccName, setEditingAccName] = useState('');
  const [editingAccType, setEditingAccType] = useState<AccountType>('cash');
  const [editingAccOpening, setEditingAccOpening] = useState('0');
  const [confirmDeleteAccId, setConfirmDeleteAccId] = useState<string | null>(null);

  // Account Preferences State
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [ledgerTitle, setLedgerTitle] = useState(profile.ledgerTitle);
  const [prefSaving, setPrefSaving] = useState(false);
  const [prefSaved, setPrefSaved] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);

  // Restore Vault to Zero State
  const [vaultConfirmOpen, setVaultConfirmOpen] = useState(false);
  const [vaultConfirmText, setVaultConfirmText] = useState('');
  const [vaultIncludeCategories, setVaultIncludeCategories] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultResultMsg, setVaultResultMsg] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setLedgerTitle(profile.ledgerTitle);
  }, [profile]);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === activeType),
    [categories, activeType]
  );

  const handleToggleBiometric = async () => {
    setBiometricMsg(null);
    if (biometricEnabled) {
      setBiometricLockEnabled(false);
      setBiometricEnabledState(false);
      setBiometricMsg('Biometric lock disabled.');
      return;
    }

    setBiometricBusy(true);
    try {
      const avail = await checkBiometricAvailability();
      if (!avail.isAvailable) {
        setBiometricMsg(avail.reason || 'Biometric lock is not available on this device.');
        return;
      }
      const res = await verifyBiometricIdentity('Confirm your fingerprint or passcode to enable App Lock');
      if (res.verified) {
        setBiometricLockEnabled(true);
        setBiometricEnabledState(true);
        setBiometricMsg('Biometric lock enabled for Android app launch and resume.');
      } else {
        setBiometricMsg(res.error || 'Verification failed. Biometric lock was not enabled.');
      }
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleToggleDueAlerts = () => {
    const next = !dueAlertsEnabled;
    setDueAlertsEnabled(next);
    setDueAlertsEnabledState(next);
  };

  const handleToggleBudgetAlerts = () => {
    const next = !budgetAlertsEnabled;
    setBudgetAlertsEnabled(next);
    setBudgetAlertsEnabledState(next);
    onBudgetAlertsChange?.(next);
  };

  const handleCheckOtaClick = async () => {
    if (!onCheckOtaUpdate) return;
    setOtaChecking(true);
    setOtaStatusMsg(null);
    try {
      const res = await onCheckOtaUpdate();
      setOtaStatusMsg(res.message);
    } finally {
      setOtaChecking(false);
    }
  };

  const handleApplyOtaClick = async () => {
    if (!onApplyOtaUpdate) return;
    setOtaApplying(true);
    try {
      await onApplyOtaUpdate();
    } finally {
      setOtaApplying(false);
    }
  };

  const handleSaveOtaUrl = () => {
    setOtaManifestUrlOverride(otaManifestUrl);
    setOtaManifestUrl(getOtaManifestUrl());
    setOtaStatusMsg('OTA Manifest URL saved.');
    setTimeout(() => setOtaStatusMsg(null), 2500);
  };

  const handleAddTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const label = tplLabel.trim();
    const cat = tplCategory.trim();
    const method = tplMethod.trim() || accountSummaries[0]?.name || 'Cash';
    if (!label || !cat) return;
    const amt = tplAmount.trim() ? Number(tplAmount) : undefined;
    const newTpl: QuickLogTemplate = {
      id: `tpl_${Date.now()}`,
      label,
      type: tplType,
      category: cat,
      subcategory: tplSubcategory.trim(),
      paymentMethod: method,
      defaultAmount: amt && Number.isFinite(amt) && amt > 0 ? amt : undefined,
    };
    saveQuickLogTemplates([...quickLogTemplates, newTpl]);
    setTplLabel('');
    setTplSubcategory('');
    setTplAmount('');
  };

  const handleRemoveTemplate = (id: string) => {
    saveQuickLogTemplates(quickLogTemplates.filter((t) => t.id !== id));
  };

  const showSuccess = (msg: string) => {
    setCatFeedback(msg);
    setCatError(null);
    setTimeout(() => setCatFeedback(null), 2500);
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
    if (!trimmed) {
      setCatError('Please enter a category name.');
      return;
    }
    const duplicate = filteredCategories.some(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setCatError(`"${trimmed}" already exists in ${activeType} categories.`);
      return;
    }

    const initialSubs = newCatSubInput
      .split(',')
      .map((s) => s.trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX))
      .filter(Boolean);

    setCatBusy(true);
    setCatError(null);
    try {
      const maxOrder = categories.reduce((m, c) => Math.max(m, c.sortOrder || 0), 0);
      await onAddCategory({
        name: trimmed,
        type: activeType,
        subcategories: initialSubs,
        sortOrder: maxOrder + 1,
      });
      setNewCatName('');
      setNewCatSubInput('');
      showSuccess(`Added "${trimmed}" category.`);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Could not add category.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleRenameCategory = async (cat: UserCategory) => {
    const trimmed = editingCatName.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
    if (!trimmed) return;
    setCatBusy(true);
    setCatError(null);
    try {
      await onUpdateCategory(cat.id, {
        name: trimmed,
        type: cat.type,
        subcategories: cat.subcategories || [],
        sortOrder: cat.sortOrder ?? 0,
      });
      setEditingCatId(null);
      showSuccess(`Renamed category to "${trimmed}".`);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Could not rename category.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleDeleteCategory = async (cat: UserCategory) => {
    setCatBusy(true);
    setCatError(null);
    try {
      await onDeleteCategory(cat.id);
      setConfirmDeleteCatId(null);
      showSuccess(`Removed "${cat.name}".`);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Could not remove category.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleAddSubcategory = async (cat: UserCategory) => {
    const raw = (subInputs[cat.id] || '').trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);
    if (!raw) return;
    const currentSubs = cat.subcategories || [];
    if (currentSubs.some((s) => s.toLowerCase() === raw.toLowerCase())) {
      setCatError(`"${raw}" already exists inside ${cat.name}.`);
      return;
    }
    if (currentSubs.length >= VALIDATION_LIMITS.MAX_SUBCATEGORIES) {
      setCatError(`Maximum ${VALIDATION_LIMITS.MAX_SUBCATEGORIES} subcategories per category.`);
      return;
    }

    setCatBusy(true);
    setCatError(null);
    try {
      await onUpdateCategory(cat.id, {
        name: cat.name,
        type: cat.type,
        subcategories: [...currentSubs, raw],
        sortOrder: cat.sortOrder ?? 0,
      });
      setSubInputs((prev) => ({ ...prev, [cat.id]: '' }));
      showSuccess(`Added "${raw}" to ${cat.name}.`);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Could not add subcategory.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleRemoveSubcategory = async (cat: UserCategory, subToRemove: string) => {
    const nextSubs = (cat.subcategories || []).filter((s) => s !== subToRemove);
    setCatBusy(true);
    setCatError(null);
    try {
      await onUpdateCategory(cat.id, {
        name: cat.name,
        type: cat.type,
        subcategories: nextSubs,
        sortOrder: cat.sortOrder ?? 0,
      });
      showSuccess(`Removed "${subToRemove}" from ${cat.name}.`);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Could not remove subcategory.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleRestoreDefaults = async () => {
    setCatBusy(true);
    setCatError(null);
    try {
      const added = await onRestoreDefaults();
      showSuccess(
        added > 0
          ? `Restored ${added} default ${added === 1 ? 'category' : 'categories'}.`
          : 'All default categories are already present.'
      );
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Could not restore defaults.');
    } finally {
      setCatBusy(false);
    }
  };

  const showAccSuccess = (msg: string) => {
    setAccFeedback(msg);
    setAccError(null);
    setTimeout(() => setAccFeedback(null), 2500);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newAccName.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
    if (!cleanName) {
      setAccError('Please enter an account name.');
      return;
    }
    if (accounts.some((a) => a.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      setAccError(`Account "${cleanName}" already exists.`);
      return;
    }
    const parsedOpening = newAccOpening.trim() ? Number(newAccOpening) : 0;
    if (!Number.isFinite(parsedOpening)) {
      setAccError('Please enter a valid opening balance in PKR.');
      return;
    }
    setAccBusy(true);
    setAccError(null);
    try {
      const maxOrder = accounts.reduce((m, a) => Math.max(m, a.sortOrder || 0), 0);
      await onAddAccount({
        name: cleanName,
        accountType: newAccType,
        openingBalance: parsedOpening,
        sortOrder: maxOrder + 1,
      });
      setNewAccName('');
      setNewAccOpening('');
      showAccSuccess(`Added "${cleanName}" account.`);
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Unable to add account.');
    } finally {
      setAccBusy(false);
    }
  };

  const handleSaveEditAccount = async (acc: UserAccount) => {
    const cleanName = editingAccName.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
    const parsedOpening = Number(editingAccOpening);
    if (!cleanName) {
      setAccError('Account name cannot be empty.');
      return;
    }
    if (!Number.isFinite(parsedOpening)) {
      setAccError('Please enter a valid opening balance.');
      return;
    }
    setAccBusy(true);
    setAccError(null);
    try {
      await onUpdateAccount(acc.id, {
        name: cleanName,
        accountType: editingAccType,
        openingBalance: parsedOpening,
        sortOrder: acc.sortOrder ?? 0,
      });
      setEditingAccId(null);
      showAccSuccess(`Updated "${cleanName}".`);
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Unable to update account.');
    } finally {
      setAccBusy(false);
    }
  };

  const handleDeleteAcc = async (acc: UserAccount) => {
    setAccBusy(true);
    setAccError(null);
    try {
      await onDeleteAccount(acc.id);
      setConfirmDeleteAccId(null);
      showAccSuccess(`Removed "${acc.name}".`);
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setAccBusy(false);
    }
  };

  const handlePrefsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefError(null);
    setPrefSaving(true);
    setPrefSaved(false);
    try {
      await onSavePreferences({ displayName, ledgerTitle });
      setPrefSaved(true);
      setTimeout(() => setPrefSaved(false), 2500);
    } catch (err) {
      setPrefError(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setPrefSaving(false);
    }
  };

  const handleRestoreVaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (vaultConfirmText.trim().toUpperCase() !== 'ZERO') {
      setVaultError('Please type ZERO in all caps to confirm permanent vault reset.');
      return;
    }
    setVaultBusy(true);
    setVaultError(null);
    setVaultResultMsg(null);
    try {
      const res = await onRestoreVaultToZero(vaultIncludeCategories);
      setVaultConfirmOpen(false);
      setVaultConfirmText('');
      setVaultIncludeCategories(false);
      const extras = [
        res.deletedUniversityFees > 0 ? `${res.deletedUniversityFees} university fees` : '',
        res.deletedAttachments > 0 ? `${res.deletedAttachments} photos` : '',
        res.deletedCategories > 0 ? `${res.deletedCategories} categories` : '',
      ].filter(Boolean);
      setVaultResultMsg(
        `Vault restored to zero: deleted ${res.deletedEntries} transactions, ${res.deletedLoans} Waqas Loan entries, ${res.deletedAccounts} accounts, ${res.deletedRecurringRules} recurring schedules, and ${res.deletedMonthlyConfigs} monthly configs${extras.length > 0 ? ` (+ ${extras.join(', ')})` : ''}.`
      );
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Unable to restore vault to zero.');
    } finally {
      setVaultBusy(false);
    }
  };

  const formattedLastSynced = useMemo(() => {
    if (!lastSyncedAt) return 'Not synced yet';
    const d = new Date(lastSyncedAt);
    if (Number.isNaN(d.getTime())) return 'Recently synced';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }, [lastSyncedAt]);

  const formattedLastOtaCheck = useMemo(() => {
    const ts = getLastOtaCheckTimestamp();
    if (!ts) return 'Never checked';
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }, [otaStatusMsg, pendingOtaUpdate, otaChecking]);

  const handleManualSyncClick = async () => {
    setManualSyncMsg(null);
    const res = await onSyncNow();
    if (!isOnline) {
      setManualSyncMsg('Currently offline. Queued changes will sync automatically when connected.');
    } else if (res.error) {
      setManualSyncMsg(res.error);
    } else if (res.synced > 0) {
      setManualSyncMsg(`Synced ${res.synced} queued change${res.synced === 1 ? '' : 's'} to cloud.`);
    } else {
      setManualSyncMsg('Everything is already up to date.');
    }
  };

  const AccordionHeader = ({
    id,
    icon: Icon,
    title,
    subtitle,
    badge,
    iconClass = 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300',
  }: {
    id: AccordionSectionId;
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    subtitle: string;
    badge?: string;
    iconClass?: string;
  }) => {
    const isOpen = openSections[id];
    return (
      <button
        type="button"
        onClick={() => toggleSection(id)}
        aria-expanded={isOpen}
        className="w-full px-4 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${iconClass}`}>
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                {title}
              </h2>
              {badge && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 text-[11px] font-bold text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  {badge}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{subtitle}</p>
          </div>
        </div>
        <ChevronDown
          className={`w-5 h-5 text-slate-400 shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-teal-700 dark:text-teal-400' : ''
          }`}
        />
      </button>
    );
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Quick-Access Dark Theme Toggle */}
      <section
        aria-label="Quick Theme Switch"
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm px-4 sm:px-6 py-4 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
              theme === 'dark'
                ? 'bg-amber-500/15 text-amber-300'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {theme === 'dark' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Dark Theme
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {theme === 'dark' ? 'Dark mode active · Tap to switch to light' : 'Light mode active · Tap to switch to dark'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={theme === 'dark'}
          aria-label="Toggle dark theme"
          onClick={toggleTheme}
          className="inline-flex items-center gap-2.5 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-full p-1"
        >
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {theme === 'dark' ? 'Dark' : 'Light'}
          </span>
          <span
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
              theme === 'dark' ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-flex h-5 w-5 transform items-center justify-center rounded-full bg-white shadow-sm transition-transform ${
                theme === 'dark' ? 'translate-x-6' : 'translate-x-1'
              }`}
            >
              {theme === 'dark' ? (
                <Moon className="w-3 h-3 text-teal-700" />
              ) : (
                <Sun className="w-3 h-3 text-amber-500" />
              )}
            </span>
          </span>
        </button>
      </section>

      {/* 1. Privacy, App Lock & Alerts */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <AccordionHeader
          id="appearance"
          icon={Palette}
          title="Privacy, Security & Alerts"
          subtitle={`${maskBalances ? 'Balances Hidden' : 'Balances Visible'}${biometricEnabled ? ' · App Lock On' : ''} · ${dueAlertsEnabled || budgetAlertsEnabled ? 'Alerts Active' : 'Alerts Off'}`}
        />
        {openSections.appearance && (
          <div className="px-4 sm:px-6 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-4">

            {/* Privacy Balance Masking */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5">
              <div className="flex items-start gap-2.5 min-w-0">
                {maskBalances ? (
                  <EyeOff className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                ) : (
                  <Eye className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Hide / Mask Rupee Balances
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Replaces live amounts with Rs. ••••• in public places
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={maskBalances}
                onClick={() => setMaskBalances(!maskBalances)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                  maskBalances
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {maskBalances ? 'Hidden' : 'Visible'}
              </button>
            </div>

            {/* Biometric Lock */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Fingerprint className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Biometric / Fingerprint App Lock
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Requires device fingerprint or passcode on launch &amp; shields app-switcher preview
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={biometricBusy}
                  role="switch"
                  aria-checked={biometricEnabled}
                  onClick={handleToggleBiometric}
                  className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60 transition-colors ${
                    biometricEnabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {biometricBusy ? 'Checking...' : biometricEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              {biometricMsg && (
                <p className="text-xs font-medium text-teal-700 dark:text-teal-300">{biometricMsg}</p>
              )}
            </div>

            {/* Smart Due Alerts */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Smart Fee &amp; Bill Due Reminders
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Shows due alerts 3 days ahead on Summary &amp; schedules Android local reminders
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={dueAlertsEnabled}
                onClick={handleToggleDueAlerts}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                  dueAlertsEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {dueAlertsEnabled ? 'On' : 'Off'}
              </button>
            </div>

            {/* Category Budget Alerts (80% & 100%) */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Category Budget Alerts (80% &amp; 100%)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Warns in-app and via Android notifications when spending exceeds 80% or 100% of a monthly limit
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={budgetAlertsEnabled}
                onClick={handleToggleBudgetAlerts}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                  budgetAlertsEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {budgetAlertsEnabled ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 2. Account & Profile */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <AccordionHeader
          id="account"
          icon={User}
          title={readOnly ? 'Viewer Session & Ledger Info' : 'Account & Ledger Profile'}
          subtitle={
            readOnly
              ? `Read-Only Viewer · ${viewerEmail || 'Signed in'}`
              : `${profile.displayName} · ${profile.email || 'Signed in'}`
          }
        />
        {openSections.account && (
          <div className="px-4 sm:px-6 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
            {readOnly ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-2 text-xs">
                  <p className="text-slate-600 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-white">Viewing Ledger:</strong>{' '}
                    {profile.ledgerTitle} ({profile.displayName} · {profile.email})
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-white">Signed-In Account:</strong>{' '}
                    {viewerEmail || 'Authorized Viewer'}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Access level: Strict Read-Only Mode · {allEntriesCount} entries visible · Currency: PKR (Rs.)
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {profile.email} · {allEntriesCount} total synced entries · Currency: PKR (Rs.)
                </p>
                <form onSubmit={handlePrefsSubmit} className="space-y-4">
                  {prefError && (
                    <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-3 text-xs font-medium text-rose-800 dark:text-rose-200">
                      {prefError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="pref-title" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        Ledger Title
                      </label>
                      <input
                        id="pref-title"
                        type="text"
                        required
                        maxLength={VALIDATION_LIMITS.LEDGER_TITLE_MAX}
                        value={ledgerTitle}
                        onChange={(e) => setLedgerTitle(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="pref-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        Display Name
                      </label>
                      <input
                        id="pref-name"
                        type="text"
                        required
                        maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="submit"
                      disabled={prefSaving}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-teal-700 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-600 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {prefSaving ? 'Saving...' : prefSaved ? 'Preferences Saved' : 'Save Preferences'}
                    </button>

                    <button
                      type="button"
                      onClick={onSignOut}
                      className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        )}
      </section>

      {/* 3. App Updates (OTA) & Offline Sync */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <AccordionHeader
          id="sync_ota"
          icon={!isOnline ? CloudOff : isSyncing ? RefreshCw : CheckCircle2}
          title={readOnly ? 'App Updates & Live Status' : 'App Updates & Offline Sync'}
          subtitle={
            readOnly
              ? `Version ${runningOtaVersion} · ${!isOnline ? 'Offline Cache' : 'Live Read-Only Sync'}`
              : `Version ${runningOtaVersion} · ${!isOnline ? 'Offline Mode' : pendingSyncCount > 0 ? `${pendingSyncCount} pending` : 'Synced'}`
          }
          badge={pendingOtaUpdate ? `v${pendingOtaUpdate.version} Ready` : undefined}
          iconClass={
            !isOnline
              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
              : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
          }
        />
        {openSections.sync_ota && (
          <div className="px-4 sm:px-6 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-5">
            {!readOnly && (
              /* Offline Sync Control */
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Offline IndexedDB &amp; Cloud Sync
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Entries, Waqas Loan, Uni Fees, Accounts, and compressed photos queue offline and auto-sync online.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={handleManualSyncClick}
                    className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
                  </button>
                </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Connection &amp; Status
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {!isOnline ? 'Offline Mode' : isSyncing ? 'Syncing...' : pendingSyncCount > 0 ? 'Pending Upload' : 'Synced'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Pending Sync Queue
                  </p>
                  <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {pendingSyncCount} {pendingSyncCount === 1 ? 'change' : 'changes'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Last Synced
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white truncate">{formattedLastSynced}</p>
                </div>
              </div>

              {(manualSyncMsg || lastSyncError) && (
                <div
                  role="status"
                  className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border ${
                    lastSyncError && !manualSyncMsg
                      ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                      : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  {manualSyncMsg || lastSyncError}
                </div>
              )}
            </div>
            )}

            {/* Over-The-Air (OTA) Live Updates */}
            <div className={`${!readOnly ? 'pt-4 border-t border-slate-100 dark:border-slate-800' : ''} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Over-The-Air (OTA) Live Updates
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Running: <strong className="font-mono text-slate-800 dark:text-slate-200">{runningOtaVersion}</strong> · Last checked: {formattedLastOtaCheck}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pendingOtaUpdate && onApplyOtaUpdate && (
                    <button
                      type="button"
                      disabled={otaApplying}
                      onClick={handleApplyOtaClick}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{otaApplying ? 'Reloading...' : `Apply v${pendingOtaUpdate.version} & Restart`}</span>
                    </button>
                  )}
                  {onCheckOtaUpdate && (
                    <button
                      type="button"
                      disabled={otaChecking}
                      onClick={handleCheckOtaClick}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${otaChecking ? 'animate-spin' : ''}`} />
                      <span>{otaChecking ? 'Checking...' : 'Check for Updates'}</span>
                    </button>
                  )}
                </div>
              </div>

              {otaStatusMsg && (
                <div className="rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-3.5 py-2 text-xs font-medium text-teal-900 dark:text-teal-200">
                  {otaStatusMsg}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={otaManifestUrl}
                  onChange={(e) => setOtaManifestUrl(e.target.value)}
                  placeholder="https://github.com/Dreamer2211/exptracker-ai-studio/releases/latest/download/version.json"
                  aria-label="OTA version manifest URL"
                  className="flex-1 min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 font-mono text-xs text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveOtaUrl}
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  Save Manifest URL
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4. Quick-Log Templates, Uni Fee, Accounts & Categories (Owner Only) */}
      {!readOnly && (
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <AccordionHeader
            id="ledgers_data"
            icon={Landmark}
            title="Quick-Log, Uni Fee, Accounts & Categories"
            subtitle={`${quickLogTemplates.length} templates · ${accounts.length} accounts · ${categories.length} categories`}
          />
          {openSections.ledgers_data && (
          <div className="px-4 sm:px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-6">
            {/* University Fee Ledger shortcut */}
            {onOpenUniversityFee && (
              <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <GraduationCap className="w-5 h-5 text-indigo-700 dark:text-indigo-400 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      University Fee &amp; Challan Ledger
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Manage semester target, challans, and tuition fee heads
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenUniversityFee}
                  className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
                >
                  Open University Fee Ledger
                </button>
              </div>
            )}

            {/* Quick-Log Templates */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    1-Tap Quick-Log Templates
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={resetQuickLogTemplates}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  Reset Defaults
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {quickLogTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-3 pr-1.5 py-1.5 text-xs"
                  >
                    <span className="font-bold text-slate-900 dark:text-white">{tpl.label}</span>
                    {tpl.defaultAmount ? (
                      <span className="font-mono text-teal-700 dark:text-teal-300">
                        Rs. {tpl.defaultAmount}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleRemoveTemplate(tpl.id)}
                      aria-label={`Remove template ${tpl.label}`}
                      className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddTemplate}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 rounded-2xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200/80 dark:border-slate-800 p-3"
              >
                <input
                  type="text"
                  value={tplLabel}
                  onChange={(e) => setTplLabel(e.target.value)}
                  placeholder="Label (e.g., Feeder Bus)"
                  className="sm:col-span-3 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
                <select
                  value={tplType}
                  onChange={(e) => setTplType(e.target.value as 'expense' | 'income')}
                  className="sm:col-span-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
                <input
                  type="text"
                  value={tplCategory}
                  onChange={(e) => setTplCategory(e.target.value)}
                  placeholder="Category"
                  className="sm:col-span-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
                <input
                  type="text"
                  value={tplSubcategory}
                  onChange={(e) => setTplSubcategory(e.target.value)}
                  placeholder="Subcategory"
                  className="sm:col-span-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
                <input
                  type="number"
                  min="0"
                  value={tplAmount}
                  onChange={(e) => setTplAmount(e.target.value)}
                  placeholder="Rs. (opt)"
                  className="sm:col-span-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-mono text-xs text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!tplLabel.trim() || !tplCategory.trim()}
                  className="sm:col-span-2 min-h-[38px] rounded-xl bg-teal-700 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  + Template
                </button>
              </form>
            </div>

            {/* Accounts & Opening Balances Manager */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Accounts &amp; Opening Balances (PKR)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Manage Cash, JazzCash / EasyPaisa, and Bank accounts. Click any account to view its ledger.
                </p>
              </div>

              {accError && (
                <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200">
                  {accError}
                </div>
              )}

              {accFeedback && (
                <div role="status" className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  {accFeedback}
                </div>
              )}

              <form
                onSubmit={handleCreateAccount}
                className="rounded-2xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2.5"
              >
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Add Account</p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.PAYMENT_METHOD_MAX}
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    placeholder="Account name (e.g., Meezan Bank)"
                    aria-label="New account name"
                    className="sm:col-span-5 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                  />
                  <select
                    value={newAccType}
                    onChange={(e) => setNewAccType(e.target.value as AccountType)}
                    aria-label="Account type"
                    className="sm:col-span-3 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                  >
                    <option value="cash">Cash</option>
                    <option value="mobile_wallet">Mobile Wallet</option>
                    <option value="bank">Bank Account</option>
                    <option value="card">Card</option>
                    <option value="other">Other</option>
                  </select>
                  <input
                    type="number"
                    step="1"
                    value={newAccOpening}
                    onChange={(e) => setNewAccOpening(e.target.value)}
                    placeholder="Opening PKR"
                    aria-label="Opening balance PKR"
                    className="sm:col-span-2 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={accBusy || !newAccName.trim()}
                    className="sm:col-span-2 min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add</span>
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {accountSummaries.length === 0 ? (
                  <p className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No accounts added yet. Add your first account above.
                  </p>
                ) : (
                  accountSummaries.map((summary) => {
                    const savedAcc = accounts.find((a) => a.id === summary.id) || null;
                    const isEditing = savedAcc !== null && editingAccId === savedAcc.id;
                    const isConfirming = savedAcc !== null && confirmDeleteAccId === savedAcc.id;

                    return (
                      <div key={summary.id || summary.name} className="p-3.5 sm:px-4 bg-white dark:bg-slate-900">
                        {isEditing && savedAcc ? (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.PAYMENT_METHOD_MAX}
                              value={editingAccName}
                              onChange={(e) => setEditingAccName(e.target.value)}
                              aria-label="Edit account name"
                              className="sm:col-span-4 min-h-[38px] rounded-lg border border-teal-600 bg-white dark:bg-slate-950 px-3 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none"
                            />
                            <select
                              value={editingAccType}
                              onChange={(e) => setEditingAccType(e.target.value as AccountType)}
                              aria-label="Edit account type"
                              className="sm:col-span-3 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-medium text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                            >
                              <option value="cash">Cash</option>
                              <option value="mobile_wallet">Mobile Wallet</option>
                              <option value="bank">Bank Account</option>
                              <option value="card">Card</option>
                              <option value="other">Other</option>
                            </select>
                            <input
                              type="number"
                              step="1"
                              value={editingAccOpening}
                              onChange={(e) => setEditingAccOpening(e.target.value)}
                              aria-label="Edit opening balance PKR"
                              className="sm:col-span-3 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 font-mono text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none"
                            />
                            <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={accBusy}
                                onClick={() => handleSaveEditAccount(savedAcc)}
                                aria-label="Save account"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingAccId(null)}
                                aria-label="Cancel account edit"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenAccountTransactions(summary.name)}
                              className="min-w-0 text-left flex-1 group cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-400 truncate">
                                  {summary.name}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                Opening:{' '}
                                {maskBalances ? 'Rs. •••••' : formatCurrency(summary.openingBalance, currency)}{' '}
                                · Live:{' '}
                                <strong
                                  className={`font-mono ${
                                    summary.currentBalance < 0
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : 'text-slate-900 dark:text-white'
                                  }`}
                                >
                                  {maskBalances
                                    ? 'Rs. •••••'
                                    : `${summary.currentBalance < 0 ? '-' : ''}${formatCurrency(Math.abs(summary.currentBalance), currency)}`}
                                </strong>
                              </p>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {savedAcc ? (
                                isConfirming ? (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteAccId(null)}
                                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={accBusy}
                                      onClick={() => handleDeleteAcc(savedAcc)}
                                      className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingAccId(savedAcc.id);
                                        setEditingAccName(savedAcc.name);
                                        setEditingAccType(savedAcc.accountType);
                                        setEditingAccOpening(String(savedAcc.openingBalance));
                                      }}
                                      aria-label={`Edit ${savedAcc.name}`}
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteAccId(savedAcc.id)}
                                      aria-label={`Delete ${savedAcc.name}`}
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                )
                              ) : (
                                <button
                                  type="button"
                                  disabled={accBusy}
                                  onClick={async () => {
                                    setAccBusy(true);
                                    try {
                                      await onAddAccount({
                                        name: summary.name,
                                        accountType: summary.accountType,
                                        openingBalance: 0,
                                        sortOrder: accounts.length + 1,
                                      });
                                      showAccSuccess(`Saved "${summary.name}" account.`);
                                    } finally {
                                      setAccBusy(false);
                                    }
                                  }}
                                  className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                >
                                  Save Account
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Categories & Subcategories Manager */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Tag className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-1" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Categories &amp; Subcategories
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Customize Expense and Income categories and manage subcategories
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={catBusy}
                  onClick={handleRestoreDefaults}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore Defaults</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 max-w-full sm:max-w-xs">
                <button
                  type="button"
                  onClick={() => setActiveType('expense')}
                  className={`min-h-[38px] rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeType === 'expense'
                      ? 'bg-white dark:bg-slate-700 text-rose-700 dark:text-rose-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Expense Categories
                </button>
                <button
                  type="button"
                  onClick={() => setActiveType('income')}
                  className={`min-h-[38px] rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeType === 'income'
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Income Categories
                </button>
              </div>

              {catError && (
                <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200">
                  {catError}
                </div>
              )}

              {catFeedback && (
                <div role="status" className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  {catFeedback}
                </div>
              )}

              <form
                onSubmit={handleCreateCategory}
                className="rounded-2xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <FolderPlus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Add New {activeType === 'expense' ? 'Expense' : 'Income'} Category</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.CATEGORY_MAX}
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Category name"
                    aria-label="New category name"
                    className="sm:col-span-5 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newCatSubInput}
                    onChange={(e) => setNewCatSubInput(e.target.value)}
                    placeholder="Subcategories (comma-separated, opt)"
                    aria-label="Initial subcategories"
                    className="sm:col-span-5 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={catBusy || !newCatName.trim()}
                    className="sm:col-span-2 min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add</span>
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {filteredCategories.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-4">
                    No {activeType} categories yet. Add one above or restore defaults.
                  </p>
                ) : (
                  filteredCategories.map((cat) => {
                    const isEditing = editingCatId === cat.id;
                    const isConfirmingDelete = confirmDeleteCatId === cat.id;
                    const subs = cat.subcategories || [];

                    return (
                      <div
                        key={cat.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/30 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          {isEditing ? (
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <input
                                type="text"
                                maxLength={VALIDATION_LIMITS.CATEGORY_MAX}
                                value={editingCatName}
                                onChange={(e) => setEditingCatName(e.target.value)}
                                aria-label="Edit category name"
                                className="flex-1 min-w-0 min-h-[38px] rounded-xl border border-teal-600 bg-white dark:bg-slate-900 px-3 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={catBusy}
                                onClick={() => handleRenameCategory(cat)}
                                aria-label="Save category name"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCatId(null)}
                                aria-label="Cancel rename"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {cat.name}
                                </h4>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {subs.length} {subs.length === 1 ? 'subcategory' : 'subcategories'}
                                </p>
                              </div>

                              {isConfirmingDelete ? (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCatId(null)}
                                    className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={catBusy}
                                    onClick={() => handleDeleteCategory(cat)}
                                    className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 text-xs font-semibold text-white cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCatId(cat.id);
                                      setEditingCatName(cat.name);
                                    }}
                                    aria-label={`Rename ${cat.name}`}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCatId(cat.id)}
                                    aria-label={`Delete ${cat.name}`}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {subs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {subs.map((sub) => (
                              <div
                                key={sub}
                                className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 pl-2.5 pr-1 py-1 text-xs font-medium text-slate-800 dark:text-slate-200"
                              >
                                <span>{sub}</span>
                                <button
                                  type="button"
                                  disabled={catBusy}
                                  onClick={() => handleRemoveSubcategory(cat, sub)}
                                  aria-label={`Remove ${sub} from ${cat.name}`}
                                  className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-col min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2 pt-1">
                          <input
                            type="text"
                            maxLength={VALIDATION_LIMITS.SUBCATEGORY_MAX}
                            value={subInputs[cat.id] || ''}
                            onChange={(e) =>
                              setSubInputs((prev) => ({ ...prev, [cat.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddSubcategory(cat);
                              }
                            }}
                            placeholder={`Add subcategory inside ${cat.name}...`}
                            aria-label={`Add subcategory inside ${cat.name}`}
                            className="flex-1 min-w-0 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-950 focus:border-teal-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={catBusy || !(subInputs[cat.id] || '').trim()}
                            onClick={() => handleAddSubcategory(cat)}
                            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            + Subcategory
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </section>
      )}

      {/* 5. Excel Backup, Import & Danger Zone */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <AccordionHeader
          id="backup_danger"
          icon={FileSpreadsheet}
          title={readOnly ? 'Excel Export (.xlsx)' : 'Excel Backup, Import & Danger Zone'}
          subtitle={
            readOnly
              ? 'Export a read-only .xlsx workbook of transactions, accounts & loans'
              : 'Import/export .xlsx workbooks, download import format, or reset vault'
          }
          iconClass="bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
        />
        {openSections.backup_danger && (
          <div className="px-4 sm:px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-6">
            {readOnly ? (
              <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Export Monthly Excel Workbook
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Includes {monthEntriesCount} entries for {selectedMonth}, all accounts, and Waqas Loan records.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onExportExcel()}
                  className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Export .xlsx</span>
                </button>
              </div>
            ) : (
              <>
                <ExcelBackupImportSection
                  selectedMonth={selectedMonth}
                  monthEntriesCount={monthEntriesCount}
                  loansCount={loans.length}
                  existingEntries={allEntries}
                  existingLoans={loans}
                  existingAccounts={accounts}
                  currency={currency}
                  onExportExcel={onExportExcel}
                  onDownloadTemplate={onDownloadTemplate}
                  onConfirmImport={onConfirmImport}
                  onJumpToTransactions={onJumpToTransactions}
                />

                {/* Danger Zone: Restore Vault to Zero */}
                <div className="rounded-2xl bg-rose-50/40 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 p-4 sm:p-5 space-y-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-base font-bold text-rose-950 dark:text-rose-200">
                    Danger Zone · Restore Vault to Zero
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Permanently deletes all data across your entire vault — including{' '}
                    <strong className="text-slate-900 dark:text-white">{allEntriesCount}</strong> transactions,{' '}
                    <strong className="text-slate-900 dark:text-white">{loans.length}</strong> Waqas Loan entries,{' '}
                    <strong className="text-slate-900 dark:text-white">{accounts.length}</strong> accounts,{' '}
                    <strong className="text-slate-900 dark:text-white">{recurringRulesCount}</strong> recurring
                    schedules, university fee ledgers, attachments, and share snapshots.
                  </p>
                </div>
              </div>

              {vaultError && (
                <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200">
                  {vaultError}
                </div>
              )}

              {vaultResultMsg && (
                <div role="status" className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  {vaultResultMsg}
                </div>
              )}

              {!vaultConfirmOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    setVaultConfirmOpen(true);
                    setVaultConfirmText('');
                    setVaultError(null);
                  }}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-2.5 text-xs sm:text-sm font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Restore Vault to Zero</span>
                </button>
              ) : (
                <form
                  onSubmit={handleRestoreVaultSubmit}
                  className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 p-4 space-y-3.5"
                >
                  <p className="text-xs font-semibold text-rose-900 dark:text-rose-200 leading-relaxed">
                    This action cannot be undone. Every transaction, Waqas Loan entry, university fee, photo attachment, account, and recurring schedule will be wiped to zero.
                  </p>

                  <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vaultIncludeCategories}
                      onChange={(e) => setVaultIncludeCategories(e.target.checked)}
                      className="w-4 h-4 accent-rose-600 rounded cursor-pointer shrink-0"
                    />
                    <span>Also delete all custom categories ({categories.length})</span>
                  </label>

                  <div>
                    <label htmlFor="vault-zero-confirm" className="block text-xs font-semibold text-rose-900 dark:text-rose-200 mb-1.5">
                      Type <code className="font-mono font-bold">ZERO</code> to confirm:
                    </label>
                    <input
                      id="vault-zero-confirm"
                      type="text"
                      autoComplete="off"
                      value={vaultConfirmText}
                      onChange={(e) => setVaultConfirmText(e.target.value)}
                      placeholder="ZERO"
                      className="w-full sm:max-w-xs min-h-[42px] rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-3.5 font-mono text-sm font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-rose-600 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={vaultBusy}
                      onClick={() => {
                        setVaultConfirmOpen(false);
                        setVaultConfirmText('');
                        setVaultError(null);
                      }}
                      className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={vaultBusy || vaultConfirmText.trim().toUpperCase() !== 'ZERO'}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>
                        {vaultBusy ? 'Restoring Vault to Zero...' : 'Permanently Wipe Everything'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>
              </>
            )}
          </div>
        )}
      </section>

      {/* 6. Help, Install & Quick Tour */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <AccordionHeader
          id="help"
          icon={HelpCircle}
          title="Help, App Install & Quick Tour"
          subtitle="Replay the interactive walkthrough or install ExpTracker"
        />
        {openSections.help && (
          <div className="px-4 sm:px-6 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {onReplayTour && (
              <button
                type="button"
                onClick={onReplayTour}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 px-4 py-2.5 text-sm font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950/80 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Replay Quick Tour</span>
              </button>
            )}
            <PWAInstallButton />
          </div>
        )}
      </section>
    </div>
  );
};
