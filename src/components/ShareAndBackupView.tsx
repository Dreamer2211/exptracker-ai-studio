import React, { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  HandCoins,
  KeyRound,
  Layers,
  Link2,
  Mail,
  Pause,
  Play,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  VALIDATION_LIMITS,
  normalizeViewerPermissions,
  type ShareScope,
  type UserProfile,
  type ViewerAccessRecord,
  type ViewerMonthScope,
  type ViewerPermissions,
} from '../types';
import { formatMonthLabel, getCurrentMonthKey } from '../utils/formatters';

interface ShareAndBackupViewProps {
  profile: UserProfile;
  authorizedViewers: ViewerAccessRecord[];
  availableMonths?: string[];
  onToggleShare: (scope: ShareScope, enable: boolean) => Promise<void>;
  onRotateShare: (scope: ShareScope) => Promise<void>;
  onOpenSharePreview: (token: string) => void;
  onOpenSettings: () => void;
  onGrantViewerByEmail: (viewerEmail: string, label: string) => Promise<void>;
  onCreateViewerLogin: (label: string, viewerEmail: string, password: string) => Promise<void>;
  onToggleViewerActive: (viewerEmail: string, active: boolean) => Promise<void>;
  onUpdateViewerPermissions: (viewerEmail: string, permissions: ViewerPermissions) => Promise<void>;
  onRevokeViewerAccess: (viewerEmail: string) => Promise<void>;
}

const READ_ONLY_RULES_EXCERPT = `// Excerpt from firestore.rules enforcing scoped Read-Only Share Links:
match /sharedLedgers/{shareToken} {
  allow get: if isValidShareToken(shareToken)
    && (resource == null || existing().enabled == true || (isVerified() && existing().ownerId == request.auth.uid));
  allow list: if false; // Prevents token enumeration
  allow create: if isVerified() && request.resource.data.ownerId == request.auth.uid;
  allow update, delete: if isVerified() && existing().ownerId == request.auth.uid;

  match /entries/{entryId} {
    allow get, list: if isValidShareToken(shareToken)
      && existing().shareToken == shareToken
      && existing().get('shareScope', 'combined') in ['transactions', 'combined'];
    allow create: if isVerified() && request.resource.data.ownerId == request.auth.uid;
    allow update, delete: if isVerified() && existing().ownerId == request.auth.uid;
  }

  match /loans/{loanId} {
    allow get, list: if isValidShareToken(shareToken)
      && existing().shareToken == shareToken
      && existing().shareScope in ['loan', 'combined'];
    allow create: if isVerified() && request.resource.data.ownerId == request.auth.uid;
    allow update, delete: if isVerified() && existing().ownerId == request.auth.uid;
  }
}`;

function formatActionError(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Unable to complete request. Please try again.';
  }
  const raw = err.message;
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      const location = parsed.path ? ` (${parsed.operationType || 'write'} on ${parsed.path})` : '';
      return `${parsed.error}${location}`;
    }
  } catch {
    // Plain error message
  }
  return raw || 'Unable to complete request. Please try again.';
}

interface ScopeCardConfig {
  scope: ShareScope;
  title: string;
  subtitle: string;
  enabled: boolean;
  token: string;
  icon: React.ComponentType<{ className?: string }>;
}

const VIEWER_SECTION_OPTIONS: Array<{
  key: keyof Pick<
    ViewerPermissions,
    | 'canViewSummary'
    | 'canViewTransactions'
    | 'canViewAccounts'
    | 'canViewWaqasLoan'
    | 'canViewUniFee'
    | 'canViewRecurring'
  >;
  label: string;
}> = [
  { key: 'canViewSummary', label: 'Summary & Analytics' },
  { key: 'canViewTransactions', label: 'Transactions / Entries' },
  { key: 'canViewAccounts', label: 'Accounts & Balances' },
  { key: 'canViewWaqasLoan', label: 'Waqas Loan Ledger' },
  { key: 'canViewUniFee', label: 'University Fee' },
  { key: 'canViewRecurring', label: 'Recurring Bills' },
];

const VIEWER_MONTH_SCOPE_OPTIONS: Array<{
  id: ViewerMonthScope;
  label: string;
}> = [
  { id: 'all', label: 'All Months' },
  { id: 'current_month', label: 'Current Month Only' },
  { id: 'last_3_months', label: 'Last 3 Months' },
  { id: 'specific_months', label: 'Specific Month(s)' },
];

export const ShareAndBackupView: React.FC<ShareAndBackupViewProps> = ({
  profile,
  authorizedViewers,
  availableMonths = [],
  onToggleShare,
  onRotateShare,
  onOpenSharePreview,
  onOpenSettings,
  onGrantViewerByEmail,
  onCreateViewerLogin,
  onToggleViewerActive,
  onUpdateViewerPermissions,
  onRevokeViewerAccess,
}) => {
  const [busyScope, setBusyScope] = useState<ShareScope | null>(null);
  const [scopeErrors, setScopeErrors] = useState<Partial<Record<ShareScope, string>>>({});
  const [copiedScope, setCopiedScope] = useState<ShareScope | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [showRules, setShowRules] = useState(false);

  // Authorized Viewers state
  const [viewerFormTab, setViewerFormTab] = useState<'email' | 'create'>('email');
  const [emailInput, setEmailInput] = useState('');
  const [emailLabelInput, setEmailLabelInput] = useState('');
  const [createLabelInput, setCreateLabelInput] = useState('');
  const [createEmailInput, setCreateEmailInput] = useState('');
  const [createPasswordInput, setCreatePasswordInput] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [viewerSubmitting, setViewerSubmitting] = useState(false);
  const [viewerRowBusy, setViewerRowBusy] = useState<string | null>(null);
  const [confirmRevokeEmail, setConfirmRevokeEmail] = useState<string | null>(null);
  const [expandedPermissionsEmail, setExpandedPermissionsEmail] = useState<string | null>(null);
  const [permissionDrafts, setPermissionDrafts] = useState<Record<string, ViewerPermissions>>({});
  const [customMonthInputs, setCustomMonthInputs] = useState<Record<string, string>>({});
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [viewerSuccess, setViewerSuccess] = useState<string | null>(null);

  const handleGrantByEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setViewerError(null);
    setViewerSuccess(null);
    setViewerSubmitting(true);
    try {
      await onGrantViewerByEmail(emailInput, emailLabelInput);
      const cleanEmail = emailInput.trim().toLowerCase();
      setEmailInput('');
      setEmailLabelInput('');
      setViewerSuccess(
        `${cleanEmail} can now sign in with Google or Email to view your ledger in Read-Only Mode.`
      );
    } catch (err) {
      setViewerError(formatActionError(err));
    } finally {
      setViewerSubmitting(false);
    }
  };

  const handleCreateViewerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setViewerError(null);
    setViewerSuccess(null);
    setViewerSubmitting(true);
    try {
      await onCreateViewerLogin(createLabelInput, createEmailInput, createPasswordInput);
      const cleanEmail = createEmailInput.trim().toLowerCase();
      setCreateLabelInput('');
      setCreateEmailInput('');
      setCreatePasswordInput('');
      setViewerSuccess(
        `Viewer account created for ${cleanEmail}. Share their email and temporary password so they can sign in as Read-Only.`
      );
    } catch (err) {
      setViewerError(formatActionError(err));
    } finally {
      setViewerSubmitting(false);
    }
  };

  const handleViewerToggle = async (viewer: ViewerAccessRecord) => {
    setViewerError(null);
    setViewerSuccess(null);
    setViewerRowBusy(viewer.viewerEmail);
    try {
      await onToggleViewerActive(viewer.viewerEmail, !viewer.active);
    } catch (err) {
      setViewerError(formatActionError(err));
    } finally {
      setViewerRowBusy(null);
    }
  };

  const handleViewerRevoke = async (viewerEmail: string) => {
    setViewerError(null);
    setViewerSuccess(null);
    setViewerRowBusy(viewerEmail);
    try {
      await onRevokeViewerAccess(viewerEmail);
      setConfirmRevokeEmail(null);
      if (expandedPermissionsEmail === viewerEmail) {
        setExpandedPermissionsEmail(null);
      }
      setViewerSuccess(`Revoked read-only access for ${viewerEmail}.`);
    } catch (err) {
      setViewerError(formatActionError(err));
    } finally {
      setViewerRowBusy(null);
    }
  };

  const handleTogglePermissionsPanel = (viewer: ViewerAccessRecord) => {
    setViewerError(null);
    if (expandedPermissionsEmail === viewer.viewerEmail) {
      setExpandedPermissionsEmail(null);
      return;
    }
    setPermissionDrafts((prev) => ({
      ...prev,
      [viewer.viewerEmail]: normalizeViewerPermissions(viewer.permissions),
    }));
    setExpandedPermissionsEmail(viewer.viewerEmail);
  };

  const handleUpdateDraft = (
    viewerEmail: string,
    updater: (prev: ViewerPermissions) => ViewerPermissions
  ) => {
    setPermissionDrafts((prev) => {
      const current = prev[viewerEmail] || normalizeViewerPermissions();
      return {
        ...prev,
        [viewerEmail]: updater(current),
      };
    });
  };

  const handleSavePermissions = async (viewer: ViewerAccessRecord) => {
    const draft = normalizeViewerPermissions(
      permissionDrafts[viewer.viewerEmail] || viewer.permissions
    );
    setViewerError(null);
    setViewerSuccess(null);
    setViewerRowBusy(viewer.viewerEmail);
    try {
      await onUpdateViewerPermissions(viewer.viewerEmail, draft);
      setExpandedPermissionsEmail(null);
      setViewerSuccess(
        `Updated viewing permissions for ${viewer.label || viewer.viewerEmail}.`
      );
    } catch (err) {
      setViewerError(formatActionError(err));
    } finally {
      setViewerRowBusy(null);
    }
  };

  const handleToggle = async (scope: ShareScope, currentlyEnabled: boolean) => {
    setScopeErrors((prev) => ({ ...prev, [scope]: undefined }));
    setBusyScope(scope);
    try {
      await onToggleShare(scope, !currentlyEnabled);
    } catch (err) {
      setScopeErrors((prev) => ({ ...prev, [scope]: formatActionError(err) }));
    } finally {
      setBusyScope(null);
    }
  };

  const handleRotate = async (scope: ShareScope) => {
    setScopeErrors((prev) => ({ ...prev, [scope]: undefined }));
    setBusyScope(scope);
    try {
      await onRotateShare(scope);
    } catch (err) {
      setScopeErrors((prev) => ({ ...prev, [scope]: formatActionError(err) }));
    } finally {
      setBusyScope(null);
    }
  };

  const handleCopyLink = async (scope: ShareScope, url: string) => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopiedScope(scope);
    setTimeout(() => setCopiedScope(null), 2000);
  };

  const handleCopyRules = async () => {
    await navigator.clipboard.writeText(READ_ONLY_RULES_EXCERPT);
    setCopiedRules(true);
    setTimeout(() => setCopiedRules(false), 2000);
  };

  const scopeCards: ScopeCardConfig[] = [
    {
      scope: 'transactions',
      title: 'Transactions Only (Read-Only)',
      subtitle:
        'Shares Monthly Summary, Budget vs. Actual, Transactions (marked Shared), and Category Breakdown — without exposing Waqas Loan entries.',
      enabled: Boolean(profile.txShareEnabled),
      token: profile.txShareToken || '',
      icon: Receipt,
    },
    {
      scope: 'loan',
      title: 'Waqas Loan Only (Read-Only)',
      subtitle:
        'Shares only the Waqas Loan ledger (Received/Income, Repaid/Outflow, and Running Balance) — without exposing personal transactions.',
      enabled: Boolean(profile.loanShareEnabled),
      token: profile.loanShareToken || '',
      icon: HandCoins,
    },
    {
      scope: 'combined',
      title: 'Combined Workbook (Read-Only)',
      subtitle:
        'Shares Monthly Summary, Transactions, Waqas Loan, and Category Breakdown together in a single read-only link.',
      enabled: Boolean(profile.shareEnabled),
      token: profile.shareToken || '',
      icon: Layers,
    },
  ];

  return (
    <div className="space-y-5 min-w-0">
      {/* Authorized Read-Only Viewers (Account Sign-In) */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm space-y-4 min-w-0 overflow-hidden">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Authorized Viewers (Read-Only Login)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              Let trusted family members or partners sign into the same web app or Android APK
              with Google Sign-In or Email &amp; Password to browse your live ledger in strict
              Read-Only Mode without any edit, add, or delete rights.
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => {
              setViewerFormTab('email');
              setViewerError(null);
            }}
            className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              viewerFormTab === 'email'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span>Add Viewer by Email (Google / Existing)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewerFormTab('create');
              setViewerError(null);
            }}
            className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              viewerFormTab === 'create'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Create Email &amp; Password Login</span>
          </button>
        </div>

        {viewerFormTab === 'email' ? (
          <form
            onSubmit={handleGrantByEmailSubmit}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3.5 sm:p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Viewer Email (Google or Firebase Account)
                </label>
                <input
                  type="email"
                  required
                  maxLength={VALIDATION_LIMITS.EMAIL_MAX}
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="mamu@gmail.com"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Label / Name (Optional)
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.VIEWER_LABEL_MAX}
                  value={emailLabelInput}
                  onChange={(e) => setEmailLabelInput(e.target.value)}
                  placeholder="e.g., Mamu, Waqas"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                When they sign in with this email, ExpTracker opens your ledger in Read-Only Mode.
              </p>
              <button
                type="submit"
                disabled={viewerSubmitting || !emailInput.trim()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{viewerSubmitting ? 'Saving...' : 'Grant Read-Only Access'}</span>
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleCreateViewerSubmit}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3.5 sm:p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Viewer Name / Label
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.VIEWER_LABEL_MAX}
                  value={createLabelInput}
                  onChange={(e) => setCreateLabelInput(e.target.value)}
                  placeholder="e.g., Mamu"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Viewer Email
                </label>
                <input
                  type="email"
                  required
                  maxLength={VALIDATION_LIMITS.EMAIL_MAX}
                  value={createEmailInput}
                  onChange={(e) => setCreateEmailInput(e.target.value)}
                  placeholder="viewer@example.com"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Temporary Password (6+ chars)
                </label>
                <div className="relative">
                  <input
                    type={showCreatePassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={createPasswordInput}
                    onChange={(e) => setCreatePasswordInput(e.target.value)}
                    placeholder="••••••"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-3 pr-10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword((v) => !v)}
                    aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showCreatePassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Provisions their login cleanly without signing you out of your own session.
              </p>
              <button
                type="submit"
                disabled={
                  viewerSubmitting ||
                  !createEmailInput.trim() ||
                  createPasswordInput.length < 6
                }
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{viewerSubmitting ? 'Creating...' : 'Create Viewer Login'}</span>
              </button>
            </div>
          </form>
        )}

        {viewerError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span className="break-words">{viewerError}</span>
          </div>
        )}

        {viewerSuccess && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span className="break-words">{viewerSuccess}</span>
          </div>
        )}

        {/* Configured Authorized Viewers List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Configured Viewers ({authorizedViewers.length})
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Changes take effect immediately
            </span>
          </div>

          {authorizedViewers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
              No authorized viewers added yet. Add a viewer email or create a read-only login
              above.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/40 dark:bg-slate-950/30">
              {authorizedViewers.map((viewer) => {
                const isRowBusy = viewerRowBusy === viewer.viewerEmail;
                const confirmingRevoke = confirmRevokeEmail === viewer.viewerEmail;
                const isEditingPermissions = expandedPermissionsEmail === viewer.viewerEmail;
                const perms = normalizeViewerPermissions(viewer.permissions);
                const draft = permissionDrafts[viewer.viewerEmail] || perms;
                const enabledSectionsCount = VIEWER_SECTION_OPTIONS.filter(
                  (opt) => perms[opt.key]
                ).length;
                const monthSummaryLabel =
                  perms.monthScope === 'current_month'
                    ? 'Current Month Only'
                    : perms.monthScope === 'last_3_months'
                      ? 'Last 3 Months'
                      : perms.monthScope === 'specific_months'
                        ? perms.allowedMonths.length > 0
                          ? `${perms.allowedMonths.length} month${perms.allowedMonths.length === 1 ? '' : 's'}`
                          : 'No months selected'
                        : 'All Months';

                const selectableMonths = Array.from(
                  new Set<string>([
                    getCurrentMonthKey(),
                    ...availableMonths,
                    ...draft.allowedMonths,
                  ])
                )
                  .filter((m) => /^[0-9]{4}-[0-9]{2}$/.test(m))
                  .sort((a, b) => b.localeCompare(a));

                const customMonthVal = customMonthInputs[viewer.viewerEmail] || '';

                return (
                  <div key={viewer.viewerEmail} className="p-3.5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {viewer.label || viewer.viewerEmail}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              viewer.active
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {viewer.active ? 'Active · Read-Only' : 'Paused'}
                          </span>
                        </div>
                        <p className="font-mono text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {viewer.viewerEmail}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          <span className="inline-flex items-center rounded-md bg-slate-200/70 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                            {enabledSectionsCount}/{VIEWER_SECTION_OPTIONS.length} sections
                          </span>
                          <span className="inline-flex items-center rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/60 dark:border-indigo-900/50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                            {perms.sharedOnly ? 'Shared Entries Only' : 'All Entries'}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200/60 dark:border-teal-900/50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 dark:text-teal-300">
                            <Calendar className="w-3 h-3" />
                            <span>{monthSummaryLabel}</span>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        {confirmingRevoke ? (
                          <>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleViewerRevoke(viewer.viewerEmail)}
                              className="min-h-[34px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                            >
                              {isRowBusy ? 'Revoking...' : 'Confirm Revoke'}
                            </button>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => setConfirmRevokeEmail(null)}
                              className="min-h-[34px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              aria-expanded={isEditingPermissions}
                              onClick={() => handleTogglePermissionsPanel(viewer)}
                              className={`min-h-[34px] inline-flex items-center gap-1 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                isEditingPermissions
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              <span>Permissions</span>
                              {isEditingPermissions ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleViewerToggle(viewer)}
                              className={`min-h-[34px] inline-flex items-center gap-1 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                viewer.active
                                  ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70'
                                  : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                              }`}
                            >
                              {viewer.active ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                              <span>{viewer.active ? 'Pause' : 'Resume'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => setConfirmRevokeEmail(viewer.viewerEmail)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Revoke</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Inline Granular Permissions Editor */}
                    {isEditingPermissions && (
                      <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/70 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900 dark:text-white">
                              Allowed Sections
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                const allEnabled = VIEWER_SECTION_OPTIONS.every((o) => draft[o.key]);
                                handleUpdateDraft(viewer.viewerEmail, (prev) => ({
                                  ...prev,
                                  canViewSummary: !allEnabled,
                                  canViewTransactions: !allEnabled,
                                  canViewAccounts: !allEnabled,
                                  canViewWaqasLoan: !allEnabled,
                                  canViewUniFee: !allEnabled,
                                  canViewRecurring: !allEnabled,
                                }));
                              }}
                              className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              {VIEWER_SECTION_OPTIONS.every((o) => draft[o.key])
                                ? 'Uncheck all'
                                : 'Enable all'}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {VIEWER_SECTION_OPTIONS.map((opt) => {
                              const checked = draft[opt.key];
                              return (
                                <label
                                  key={opt.key}
                                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                                    checked
                                      ? 'border-teal-500/70 bg-teal-50/70 dark:bg-teal-950/40 text-slate-900 dark:text-white'
                                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      handleUpdateDraft(viewer.viewerEmail, (prev) => ({
                                        ...prev,
                                        [opt.key]: e.target.checked,
                                      }))
                                    }
                                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                                  />
                                  <span className="truncate">{opt.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Transaction Scope Filter
                          </p>
                          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-3 py-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.sharedOnly}
                              onChange={(e) =>
                                handleUpdateDraft(viewer.viewerEmail, (prev) => ({
                                  ...prev,
                                  sharedOnly: e.target.checked,
                                }))
                              }
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                            />
                            <div className="min-w-0">
                              <span className="block text-xs font-semibold text-slate-900 dark:text-white">
                                Only entries marked &ldquo;Shared&rdquo;
                              </span>
                              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                When enabled, private entries and recurring rules with sharing unchecked are hidden from this viewer.
                              </span>
                            </div>
                          </label>
                        </div>

                        <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Month / Date Visibility Limit
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {VIEWER_MONTH_SCOPE_OPTIONS.map((opt) => {
                              const selected = draft.monthScope === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() =>
                                    handleUpdateDraft(viewer.viewerEmail, (prev) => ({
                                      ...prev,
                                      monthScope: opt.id,
                                      allowedMonths:
                                        opt.id === 'specific_months' && prev.allowedMonths.length === 0
                                          ? [getCurrentMonthKey()]
                                          : prev.allowedMonths,
                                    }))
                                  }
                                  className={`min-h-[34px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                                    selected
                                      ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>

                          {draft.monthScope === 'specific_months' && (
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3 space-y-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {selectableMonths.map((mKey) => {
                                  const active = draft.allowedMonths.includes(mKey);
                                  return (
                                    <button
                                      key={mKey}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() =>
                                        handleUpdateDraft(viewer.viewerEmail, (prev) => {
                                          const exists = prev.allowedMonths.includes(mKey);
                                          const nextMonths = exists
                                            ? prev.allowedMonths.filter((m) => m !== mKey)
                                            : [...prev.allowedMonths, mKey]
                                                .sort((a, b) => b.localeCompare(a))
                                                .slice(0, 36);
                                          return {
                                            ...prev,
                                            allowedMonths: nextMonths,
                                          };
                                        })
                                      }
                                      className={`min-h-[30px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                                        active
                                          ? 'border-teal-600 bg-teal-700 text-white'
                                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                      }`}
                                    >
                                      {formatMonthLabel(mKey)}
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <input
                                  type="month"
                                  value={customMonthVal}
                                  onChange={(e) =>
                                    setCustomMonthInputs((prev) => ({
                                      ...prev,
                                      [viewer.viewerEmail]: e.target.value,
                                    }))
                                  }
                                  aria-label="Add custom month"
                                  className="min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-white"
                                />
                                <button
                                  type="button"
                                  disabled={!/^[0-9]{4}-[0-9]{2}$/.test(customMonthVal)}
                                  onClick={() => {
                                    if (!/^[0-9]{4}-[0-9]{2}$/.test(customMonthVal)) return;
                                    handleUpdateDraft(viewer.viewerEmail, (prev) => ({
                                      ...prev,
                                      allowedMonths: Array.from(
                                        new Set([...prev.allowedMonths, customMonthVal])
                                      )
                                        .sort((a, b) => b.localeCompare(a))
                                        .slice(0, 36),
                                    }));
                                    setCustomMonthInputs((prev) => ({
                                      ...prev,
                                      [viewer.viewerEmail]: '',
                                    }));
                                  }}
                                  className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                                >
                                  Add Month
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => setExpandedPermissionsEmail(null)}
                            className="min-h-[36px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => void handleSavePermissions(viewer)}
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isRowBusy ? 'Saving...' : 'Save Permissions'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Separate Read-Only Share Links */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm space-y-4 min-w-0 overflow-hidden">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <Link2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Separate Read-Only Share Links
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              Generate independent read-only links for Transactions Only, Waqas Loan Only, or the
              Combined Workbook. Viewers never see edit/delete controls or unauthorized sections.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {scopeCards.map((card) => {
            const Icon = card.icon;
            const isBusy = busyScope === card.scope;
            const err = scopeErrors[card.scope];
            const shareUrl =
              card.enabled && card.token
                ? `${window.location.origin}/?share=${card.token}`
                : '';

            return (
              <div
                key={card.scope}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3.5 sm:p-4 space-y-3 min-w-0 overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 min-w-0">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{card.title}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {card.subtitle}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyScope !== null}
                    onClick={() => handleToggle(card.scope, card.enabled)}
                    aria-pressed={card.enabled}
                    className={`min-h-[38px] self-start sm:self-auto px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                      card.enabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isBusy ? 'Updating...' : card.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {err && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <span className="break-words">{err}</span>
                  </div>
                )}

                {card.enabled && shareUrl && (
                  <div className="space-y-2.5 pt-1 min-w-0">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
                      <span className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate select-all min-w-0 flex-1">
                        {shareUrl}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyLink(card.scope, shareUrl)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {copiedScope === card.scope ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedScope === card.scope ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenSharePreview(card.token)}
                        className="min-h-[38px] sm:flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Preview Read-Only View</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyScope !== null}
                        onClick={() => handleRotate(card.scope)}
                        className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        <span>Rotate Link</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
            <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Scope-isolated via Firestore Security Rules</span>
          </div>
          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            className="min-h-[36px] flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showRules ? 'Hide Rules' : 'View Rules'}</span>
          </button>
        </div>

        {showRules && (
          <div className="rounded-2xl bg-slate-900 dark:bg-slate-950 border border-slate-800 p-4 text-slate-100 space-y-2 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-teal-300 truncate">
                firestore.rules (Scoped Read-Only Access)
              </span>
              <button
                type="button"
                onClick={handleCopyRules}
                className="text-xs font-semibold text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedRules ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedRules ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="font-mono text-[11px] leading-relaxed overflow-x-auto text-slate-200">
              {READ_ONLY_RULES_EXCERPT}
            </pre>
          </div>
        )}
      </section>

      {/* Excel Import, Export, Template & Categories in Settings */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0 overflow-hidden">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Excel Import, Export &amp; Format Template
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
              Import <code className="font-mono">.xlsx</code> backups, download{' '}
              <code className="font-mono">excel_import_format.xlsx</code>, export PKR workbooks, or
              manage accounts and categories in Settings.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          <span>Open Settings</span>
        </button>
      </div>
    </div>
  );
};
