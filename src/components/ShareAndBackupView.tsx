import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  HandCoins,
  Layers,
  Link2,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { ShareScope, UserProfile } from '../types';

interface ShareAndBackupViewProps {
  profile: UserProfile;
  onToggleShare: (scope: ShareScope, enable: boolean) => Promise<void>;
  onRotateShare: (scope: ShareScope) => Promise<void>;
  onOpenSharePreview: (token: string) => void;
  onOpenSettings: () => void;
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

export const ShareAndBackupView: React.FC<ShareAndBackupViewProps> = ({
  profile,
  onToggleShare,
  onRotateShare,
  onOpenSharePreview,
  onOpenSettings,
}) => {
  const [busyScope, setBusyScope] = useState<ShareScope | null>(null);
  const [scopeErrors, setScopeErrors] = useState<Partial<Record<ShareScope, string>>>({});
  const [copiedScope, setCopiedScope] = useState<ShareScope | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [showRules, setShowRules] = useState(false);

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
