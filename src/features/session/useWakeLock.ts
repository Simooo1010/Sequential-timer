import { useEffect } from 'react';

interface Sentinel {
  release(): Promise<void>;
}
interface WakeLockApi {
  request(type: 'screen'): Promise<Sentinel>;
}

/**
 * Keep the screen awake while `active` (a session is running). Requested again when the
 * page becomes visible (browsers drop the lock when it is hidden), released when `active`
 * ends. Silent where the API is missing or refused.
 */
export function useWakeLock(active: boolean): void {
  // The TV app's WebView may lack the Wake Lock API: ask the app itself.
  useEffect(() => {
    if (!active) return;
    window.StepClockTv?.keepScreenOn(true);
    return () => {
      window.StepClockTv?.keepScreenOn(false);
    };
  }, [active]);
  useEffect(() => {
    const api = (navigator as { wakeLock?: WakeLockApi }).wakeLock;
    if (!active || !api) return;
    let sentinel: Sentinel | null = null;
    let stopped = false;
    const acquire = () => {
      if (stopped || document.visibilityState !== 'visible') return;
      api.request('screen').then(
        (s) => {
          if (stopped) void s.release().catch(() => undefined);
          else sentinel = s;
        },
        () => undefined,
      );
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', acquire);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}
