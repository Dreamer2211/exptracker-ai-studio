import React from 'react';
import { Fingerprint, Lock, ShieldCheck } from 'lucide-react';

interface BiometricLockOverlayProps {
  locked: boolean;
  appSwitcherShield: boolean;
  errorMsg: string | null;
  verifying: boolean;
  onUnlock: () => void;
}

export const BiometricLockOverlay: React.FC<BiometricLockOverlayProps> = ({
  locked,
  appSwitcherShield,
  errorMsg,
  verifying,
  onUnlock,
}) => {
  if (!locked && !appSwitcherShield) return null;

  if (!locked && appSwitcherShield) {
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-[95] bg-slate-950/92 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-white select-none"
      >
        <div className="w-14 h-14 rounded-2xl bg-teal-600/20 border border-teal-500/40 flex items-center justify-center mb-4">
          <ShieldCheck className="w-7 h-7 text-teal-400" />
        </div>
        <p className="font-display text-lg font-bold tracking-tight">ExpTracker Privacy Shield</p>
        <p className="text-xs text-slate-400 mt-1">Balances hidden in app switcher</p>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Biometric Lock Screen"
      className="fixed inset-0 z-[100] bg-slate-950/96 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-white pt-safe-header pb-safe"
    >
      <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-800 p-6 text-center shadow-2xl space-y-5">
        <div className="w-16 h-16 rounded-3xl bg-teal-500/15 border border-teal-500/30 text-teal-400 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold text-white">ExpTracker Locked</h2>
          <p className="text-xs text-slate-400 mt-1.5">
            Verify your fingerprint or device screen lock to view your financial ledger.
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-950/70 border border-rose-800/70 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          disabled={verifying}
          onClick={onUnlock}
          className="w-full min-h-[48px] rounded-2xl bg-teal-600 hover:bg-teal-500 text-sm font-bold text-white inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <Fingerprint className="w-5 h-5" />
          <span>{verifying ? 'Verifying...' : 'Unlock with Biometrics'}</span>
        </button>
      </div>
    </div>
  );
};
