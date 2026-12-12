import { useEffect, useRef, useState } from 'react';

export interface NetworkStatus {
  isOnline: boolean;
  reconnecting: boolean;
}

/**
 * Tracks browser online/offline state immediately and notifies callers when
 * connectivity returns or the tab wakes back up after being backgrounded.
 */
export function useNetworkStatus(options?: {
  realtimeDegraded?: boolean;
  onReconnect?: () => void;
}): NetworkStatus {
  const realtimeDegraded = Boolean(options?.realtimeDegraded);
  const onReconnectRef = useRef(options?.onReconnect);
  onReconnectRef.current = options?.onReconnect;

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const [catchingUp, setCatchingUp] = useState(false);
  const wasOfflineRef = useRef(!isOnline);
  const hiddenAtRef = useRef<number | null>(null);
  const catchupTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const triggerCatchup = () => {
      setCatchingUp(true);
      onReconnectRef.current?.();
      if (catchupTimerRef.current !== null) window.clearTimeout(catchupTimerRef.current);
      catchupTimerRef.current = window.setTimeout(() => {
        setCatchingUp(false);
        catchupTimerRef.current = null;
      }, 1400);
    };

    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsOnline(false);
      setCatchingUp(false);
    };

    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        triggerCatchup();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      // If the tab slept or sat in the background for >= 12s, quietly catch up
      // missed realtime messages without flashing a banner unless degraded.
      const hiddenFor = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      hiddenAtRef.current = null;
      if (hiddenFor >= 12_000 && navigator.onLine !== false) {
        onReconnectRef.current?.();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (catchupTimerRef.current !== null) window.clearTimeout(catchupTimerRef.current);
    };
  }, []);

  return {
    isOnline,
    reconnecting: isOnline && (catchingUp || realtimeDegraded),
  };
}
