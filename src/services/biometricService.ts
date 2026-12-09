import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';

const BIOMETRIC_LOCK_ENABLED_KEY = 'exptracker_biometric_lock_v1';

export function isBiometricLockEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(BIOMETRIC_LOCK_ENABLED_KEY) === 'true';
}

export function setBiometricLockEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(BIOMETRIC_LOCK_ENABLED_KEY, enabled ? 'true' : 'false');
}

export async function checkBiometricAvailability(): Promise<{
  isAvailable: boolean;
  reason?: string;
}> {
  if (!Capacitor.isNativePlatform()) {
    return {
      isAvailable: false,
      reason: 'Biometric lock is available on the Android mobile app.',
    };
  }
  try {
    const result = await NativeBiometric.isAvailable({ useFallback: true });
    if (result.isAvailable) {
      return { isAvailable: true };
    }
    return {
      isAvailable: false,
      reason: 'No fingerprint or screen lock credential is enrolled on this device.',
    };
  } catch {
    return {
      isAvailable: false,
      reason: 'Device biometric hardware is unavailable right now.',
    };
  }
}

export async function verifyBiometricIdentity(
  reason = 'Unlock ExpTracker to view your financial ledger'
): Promise<{ verified: boolean; error?: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { verified: true };
  }
  try {
    await NativeBiometric.verifyIdentity({
      reason,
      title: 'Unlock ExpTracker',
      subtitle: 'Biometric & Device Passcode Security',
      description: reason,
      useFallback: true,
      maxAttempts: 4,
    });
    return { verified: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Authentication cancelled or failed.';
    return { verified: false, error: message };
  }
}
