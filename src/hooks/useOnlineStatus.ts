import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';

export async function getNetworkOnlineStatus(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    if (Capacitor.isNativePlatform()) {
      const status = await Network.getStatus();
      return Boolean(status.connected);
    }
  } catch {
    // Fallback to navigator.onLine on web/unsupported environments
  }
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    let active = true;
    let capHandle: { remove: () => Promise<void> } | null = null;

    const handleOnline = () => {
      if (active) setIsOnline(true);
    };
    const handleOffline = () => {
      if (active) setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void getNetworkOnlineStatus().then((connected) => {
      if (active) setIsOnline(connected);
    });

    if (Capacitor.isNativePlatform()) {
      void Network.addListener('networkStatusChange', (status) => {
        if (active) setIsOnline(Boolean(status.connected));
      })
        .then((handle) => {
          if (!active) {
            void handle.remove();
          } else {
            capHandle = handle;
          }
        })
        .catch(() => undefined);
    }

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (capHandle) {
        void capHandle.remove();
      }
    };
  }, []);

  return isOnline;
}
