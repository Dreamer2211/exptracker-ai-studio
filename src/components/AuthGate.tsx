import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Share2,
  Sun,
} from 'lucide-react';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import { auth, GOOGLE_WEB_CLIENT_ID, hasConfiguredGoogleWebClientId } from '../firebase';
import { saveCachedUserSnapshot } from '../services/offlineDb';
import { ExpTrackerLogo } from './ExpTrackerLogo';
import { PWAInstallButton } from './PWAInstallButton';

let socialLoginInitializedForClientId: string | null = null;

async function ensureNativeGoogleLoginInitialized(): Promise<void> {
  if (!hasConfiguredGoogleWebClientId()) {
    throw new Error(
      'Google Web Client ID is not configured. Set VITE_GOOGLE_WEB_CLIENT_ID or update GOOGLE_WEB_CLIENT_ID_FALLBACK in src/firebase.ts.'
    );
  }
  if (socialLoginInitializedForClientId === GOOGLE_WEB_CLIENT_ID) {
    return;
  }
  await SocialLogin.initialize({
    google: {
      webClientId: GOOGLE_WEB_CLIENT_ID,
      mode: 'online',
    },
  });
  socialLoginInitializedForClientId = GOOGLE_WEB_CLIENT_ID;
}

function formatAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In to continue.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console -> Authentication -> Sign-in method.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few moments and try again.';
    case 'auth/network-request-failed':
      return 'Network connection required to sign in. Please check your internet and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled before completion.';
    default: {
      const lowered = rawMessage.toLowerCase();
      if (lowered.includes('cancel') || lowered.includes('dismissed')) {
        return 'Google sign-in was cancelled.';
      }
      if (lowered.includes('account reauth failed') || lowered.includes('[16]')) {
        return 'Google Sign-In could not verify this device/account ([16] Account reauth failed). Ensure the APK SHA-1 fingerprint from the GitHub Actions build log is added in Firebase Console → Project Settings and your Web Client ID matches, or sign in with Email & Password below.';
      }
      if (lowered.includes('no credentials available')) {
        return 'No Google account credential was available on this device. You can also sign in with Email & Password below.';
      }
      return rawMessage || 'Unable to complete sign-in. Please try again.';
    }
  }
}

export const AuthGate: React.FC = () => {
  const { theme, toggleTheme } = useAppPreferences();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isSubmitting = googleLoading || emailLoading;

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setErrorMsg(null);
    try {
      if (Capacitor.isNativePlatform()) {
        await ensureNativeGoogleLoginInitialized();

        const loginNative = async (style: 'bottom' | 'standard') =>
          SocialLogin.login({
            provider: 'google',
            options:
              style === 'bottom'
                ? {
                    style: 'bottom',
                    filterByAuthorizedAccounts: false,
                    autoSelectEnabled: false,
                    forcePrompt: true,
                  }
                : {
                    style: 'standard',
                  },
          });

        let response;
        try {
          response = await loginNative('bottom');
        } catch (firstErr) {
          const msg = (
            firstErr instanceof Error ? firstErr.message : String(firstErr || '')
          ).toLowerCase();
          if (msg.includes('cancel') || msg.includes('dismissed')) {
            throw firstErr;
          }
          // Clear stale Android Credential Manager state before retrying standard UI
          await SocialLogin.logout({ provider: 'google' }).catch(() => undefined);
          response = await loginNative('standard');
        }

        const idToken =
          response.result.responseType === 'online' ? response.result.idToken : null;
        if (!idToken) {
          throw new Error(
            'Google Sign-In did not return an ID token. Check VITE_GOOGLE_WEB_CLIENT_ID and your Android SHA-1 fingerprint in Firebase Console.'
          );
        }
        const credential = GoogleAuthProvider.credential(idToken);
        const res = await signInWithCredential(auth, credential);
        saveCachedUserSnapshot({
          uid: res.user.uid,
          email: res.user.email || '',
          displayName: res.user.displayName || 'ExpTracker User',
          photoURL: res.user.photoURL || '',
          lastLoginAt: Date.now(),
        });
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const res = await signInWithPopup(auth, provider);
        saveCachedUserSnapshot({
          uid: res.user.uid,
          email: res.user.email || '',
          displayName: res.user.displayName || 'ExpTracker User',
          photoURL: res.user.photoURL || '',
          lastLoginAt: Date.now(),
        });
      }
    } catch (err) {
      setErrorMsg(formatAuthErrorMessage(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters long.');
      return;
    }

    setEmailLoading(true);
    setErrorMsg(null);
    try {
      const res =
        authMode === 'signup'
          ? await createUserWithEmailAndPassword(auth, trimmedEmail, password)
          : await signInWithEmailAndPassword(auth, trimmedEmail, password);
      saveCachedUserSnapshot({
        uid: res.user.uid,
        email: res.user.email || trimmedEmail,
        displayName: res.user.displayName || trimmedEmail.split('@')[0] || 'ExpTracker User',
        photoURL: res.user.photoURL || '',
        lastLoginAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(formatAuthErrorMessage(err));
    } finally {
      setEmailLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F4F7FA] dark:bg-slate-950 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-safe-header pb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <ExpTrackerLogo className="w-9 h-9 shrink-0" />
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            ExpTracker
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={theme === 'dark'}
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <PWAInstallButton compact />
        </div>
      </header>

      <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-3 sm:px-6 py-6 sm:py-8 lg:py-16 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.15] text-balance">
              Every rupee accounted for, across every device.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              A personal income and expense ledger built for fast daily logging, instant monthly
              summaries, read-only family or advisor sharing, and clean Excel backups.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-start gap-3">
                <RefreshCw className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Real-Time Cloud Sync</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Add entries on your phone and review totals immediately on desktop.
                  </p>
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-start gap-3">
                <Share2 className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Read-Only Share Link</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Share a revocable view-only link with zero edit controls or write access.
                  </p>
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-start gap-3">
                <FileSpreadsheet className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Monthly Excel Backup</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Export any month to a structured .xlsx workbook with category totals.
                  </p>
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-start gap-3">
                <Lock className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Private By Default</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Protected by verified Firebase authentication and strict security rules.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-100 dark:border-teal-900 flex items-center justify-center mb-5">
                <ExpTrackerLogo className="w-8 h-8" />
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Sign in to your ledger
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                Sign in with Google or your email to securely store, sync, and use your ledger offline.
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 p-3 text-xs font-medium text-rose-800 dark:text-rose-200 break-words"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleGoogleSignIn}
                className="mt-5 w-full min-h-[48px] flex items-center justify-center gap-3 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
              >
                <span>{googleLoading ? 'Signing in with Google...' : 'Continue with Google'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              <div className="relative my-5 flex items-center justify-center">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                <span className="bg-white dark:bg-slate-900 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 whitespace-nowrap">
                  or continue with email
                </span>
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 mb-4">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setAuthMode('signin');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-all cursor-pointer ${
                    authMode === 'signin'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setAuthMode('signup');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-all cursor-pointer ${
                    authMode === 'signup'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleEmailAuth} className="space-y-3">
                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={isSubmitting}
                      placeholder="you@example.com"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={isSubmitting}
                      placeholder={authMode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 pl-10 pr-11 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-slate-700 active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
                >
                  <span>
                    {emailLoading
                      ? authMode === 'signup'
                        ? 'Creating account...'
                        : 'Signing in...'
                      : authMode === 'signup'
                        ? 'Create Account with Email'
                        : 'Sign In with Email'}
                  </span>
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Works offline after sign-in as a mobile app or home-screen PWA</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Only your signed-in account can add, edit, or delete entries</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
