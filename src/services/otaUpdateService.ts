import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater, type BundleInfo } from '@capgo/capacitor-updater';

export interface OtaRemoteManifest {
  version: string;
  url: string;
  notes?: string;
  publishedAt?: string;
}

export interface OtaReadyUpdate {
  version: string;
  notes?: string;
  bundle: BundleInfo;
}

const DEFAULT_BUILTIN_VERSION =
  (import.meta.env.VITE_APP_OTA_VERSION as string | undefined)?.trim() || '1.0.0-local';

const DEFAULT_MANIFEST_URL =
  (import.meta.env.VITE_OTA_VERSION_URL as string | undefined)?.trim() ||
  'https://github.com/waqarhaider177/ExpTracker/releases/latest/download/version.json';

const OTA_LAST_CHECK_KEY = 'exptracker_ota_last_check_v1';
const OTA_PENDING_BUNDLE_KEY = 'exptracker_ota_pending_bundle_v1';
const OTA_MANIFEST_URL_OVERRIDE_KEY = 'exptracker_ota_manifest_url_v1';

export function getBuiltInAppVersion(): string {
  return DEFAULT_BUILTIN_VERSION;
}

export function getOtaManifestUrl(): string {
  if (typeof localStorage !== 'undefined') {
    const custom = localStorage.getItem(OTA_MANIFEST_URL_OVERRIDE_KEY)?.trim();
    if (custom) return custom;
  }
  return DEFAULT_MANIFEST_URL;
}

export function setOtaManifestUrlOverride(url: string): void {
  if (typeof localStorage === 'undefined') return;
  const clean = url.trim();
  if (!clean) {
    localStorage.removeItem(OTA_MANIFEST_URL_OVERRIDE_KEY);
  } else {
    localStorage.setItem(OTA_MANIFEST_URL_OVERRIDE_KEY, clean);
  }
}

export async function notifyOtaAppReady(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Ignore when already notified or running builtin bundle
  }
}

export async function getCurrentRunningOtaVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    return DEFAULT_BUILTIN_VERSION;
  }
  try {
    const current = await CapacitorUpdater.current();
    const bundleVersion = current?.bundle?.version?.trim();
    if (bundleVersion && bundleVersion !== 'builtin') {
      return bundleVersion;
    }
  } catch {
    // Fallback to build version
  }
  return DEFAULT_BUILTIN_VERSION;
}

function normalizeVersionToken(v: string): string {
  return v.trim().replace(/^v/i, '');
}

function isRemoteNewer(remoteVersion: string, currentVersion: string): boolean {
  const remote = normalizeVersionToken(remoteVersion);
  const current = normalizeVersionToken(currentVersion);
  if (!remote || remote === current) return false;

  // Support YYYY.MM.DD-<runNumber> and semver-like comparisons
  const remoteParts = remote.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  const currentParts = current.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  const maxLen = Math.max(remoteParts.length, currentParts.length);

  for (let i = 0; i < maxLen; i++) {
    const r = remoteParts[i] ?? 0;
    const c = currentParts[i] ?? 0;
    if (typeof r === 'number' && typeof c === 'number') {
      if (r !== c) return r > c;
    } else {
      const rs = String(r);
      const cs = String(c);
      if (rs !== cs) return rs > cs;
    }
  }
  return false;
}

export function getCachedPendingOtaUpdate(): OtaReadyUpdate | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OTA_PENDING_BUNDLE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OtaReadyUpdate;
    if (!parsed?.version || !parsed?.bundle?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedPendingOtaUpdate(ready: OtaReadyUpdate | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!ready) {
      localStorage.removeItem(OTA_PENDING_BUNDLE_KEY);
    } else {
      localStorage.setItem(OTA_PENDING_BUNDLE_KEY, JSON.stringify(ready));
    }
  } catch {
    // ignore
  }
}

export function getLastOtaCheckTimestamp(): number | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(OTA_LAST_CHECK_KEY);
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

export async function checkAndDownloadOtaUpdate(options: { force?: boolean } = {}): Promise<{
  status: 'up_to_date' | 'update_ready' | 'web_skipped' | 'offline_or_unavailable';
  currentVersion: string;
  readyUpdate?: OtaReadyUpdate;
  message: string;
}> {
  const currentVersion = await getCurrentRunningOtaVersion();
  if (!Capacitor.isNativePlatform()) {
    return {
      status: 'web_skipped',
      currentVersion,
      message: 'Web builds update automatically when loaded.',
    };
  }

  // Throttle silent checks to max once every 30 minutes unless manually forced
  const lastCheck = getLastOtaCheckTimestamp();
  if (!options.force && lastCheck && Date.now() - lastCheck < 30 * 60 * 1000) {
    const pending = getCachedPendingOtaUpdate();
    if (pending && isRemoteNewer(pending.version, currentVersion)) {
      return {
        status: 'update_ready',
        currentVersion,
        readyUpdate: pending,
        message: `Update ${pending.version} is ready to install.`,
      };
    }
    return {
      status: 'up_to_date',
      currentVersion,
      message: `Up to date (${currentVersion}).`,
    };
  }

  const manifestUrl = getOtaManifestUrl();
  if (!manifestUrl) {
    return {
      status: 'offline_or_unavailable',
      currentVersion,
      message: 'OTA manifest URL is not configured.',
    };
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);
    const cacheBuster = `${manifestUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;
    const res = await fetch(`${manifestUrl}${cacheBuster}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return {
        status: 'offline_or_unavailable',
        currentVersion,
        message: `No OTA release manifest found (${res.status}).`,
      };
    }

    const manifest = (await res.json()) as Partial<OtaRemoteManifest>;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(OTA_LAST_CHECK_KEY, String(Date.now()));
    }

    if (!manifest.version || !manifest.url) {
      return {
        status: 'up_to_date',
        currentVersion,
        message: `Up to date (${currentVersion}).`,
      };
    }

    if (!isRemoteNewer(manifest.version, currentVersion)) {
      saveCachedPendingOtaUpdate(null);
      return {
        status: 'up_to_date',
        currentVersion,
        message: `You are on the latest version (${currentVersion}).`,
      };
    }

    const existingPending = getCachedPendingOtaUpdate();
    if (existingPending && existingPending.version === manifest.version) {
      return {
        status: 'update_ready',
        currentVersion,
        readyUpdate: existingPending,
        message: `Version ${manifest.version} is downloaded and ready.`,
      };
    }

    const bundle = await CapacitorUpdater.download({
      url: manifest.url,
      version: manifest.version,
    });

    const readyUpdate: OtaReadyUpdate = {
      version: manifest.version,
      notes: manifest.notes,
      bundle,
    };
    saveCachedPendingOtaUpdate(readyUpdate);

    return {
      status: 'update_ready',
      currentVersion,
      readyUpdate,
      message: `Version ${manifest.version} downloaded and ready to apply.`,
    };
  } catch {
    return {
      status: 'offline_or_unavailable',
      currentVersion,
      message: 'Could not reach update server. Existing app remains active offline.',
    };
  }
}

export async function applyOtaBundleAndReload(bundle: BundleInfo): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    window.location.reload();
    return;
  }
  saveCachedPendingOtaUpdate(null);
  await CapacitorUpdater.set({ id: bundle.id });
}
