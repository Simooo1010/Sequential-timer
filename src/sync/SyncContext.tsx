import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAccount } from '../app/AccountContext';
import { useStorage } from '../app/StorageContext';
import { browserStore, type KeyValueStore } from '../app/preferences';
import { readConflicts, resolveConflict, runSync, type ResolveResult, type SyncSummary } from './engine';
import type { Conflict, Resolution } from './plan';
import { firestoreRemote, syncErrorCode, type RemoteStore, type SyncErrorCode } from './remote';
import { SyncGate } from './gate';

/**
 * Opt-in sync for the signed-in account (step 5d). Sync runs only when the
 * user turned it on for this account on this device and the email address is
 * verified. It runs when turned on, when the app starts or comes back to the
 * front, when the connection returns, every few minutes while visible, and on
 * "Sync now". Live session control is never synced.
 */
export const SYNC_ENABLED_KEY = 'sequential-timer.sync.v1';
export const SYNC_INTERVAL_MS = 5 * 60_000;

function readEnabled(store: KeyValueStore | null): string[] {
  try {
    const raw = store?.getItem(SYNC_ENABLED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function isSyncEnabled(store: KeyValueStore | null, uid: string): boolean {
  return readEnabled(store).includes(uid);
}

export function setSyncEnabled(store: KeyValueStore | null, uid: string, on: boolean): boolean {
  const list = readEnabled(store).filter((v) => v !== uid);
  try {
    store?.setItem(SYNC_ENABLED_KEY, JSON.stringify(on ? [...list, uid] : list));
    return true;
  } catch {
    return false;
  }
}

export type SyncStatus =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; at: number; summary: SyncSummary }
  | { kind: 'error'; at: number; code: SyncErrorCode };

export interface SyncState {
  /** Sync can run here: signed in with a verified email, storage ready. */
  available: boolean;
  enabled: boolean;
  status: SyncStatus;
  conflicts: Conflict[];
  setEnabled(on: boolean): void;
  syncNow(): Promise<void>;
  resolve(conflict: Conflict, choice: Resolution): Promise<ResolveResult | null>;
  /** For account deletion: the cloud store of the signed-in account, or null. */
  remote(): Promise<RemoteStore | null>;
  /** Stop sync and wait for a running pass. Call the returned function to allow sync again. */
  pause(): Promise<() => void>;
}

const noop = () => Promise.resolve();
const SyncContext = createContext<SyncState>({
  available: false,
  enabled: false,
  status: { kind: 'idle' },
  conflicts: [],
  setEnabled: () => undefined,
  syncNow: noop,
  resolve: () => Promise.resolve(null),
  remote: () => Promise.resolve(null),
  pause: () => Promise.resolve(() => undefined),
});

export function SyncProvider({ children }: { children: ReactNode }) {
  const account = useAccount();
  const storage = useStorage();
  const user = account.status === 'signed-in' ? account.user : null;
  const service = account.status === 'signed-in' ? account.service : null;
  const ready = storage.status === 'ready' ? storage : null;
  const uid = user?.uid ?? null;
  const verified = user?.emailVerified ?? false;
  // Each piece of state remembers the account it belongs to, so a change of account starts clean.
  const [enabledState, setEnabledState] = useState<{ uid: string; on: boolean } | null>(null);
  const [statusState, setStatusState] = useState<{ uid: string | null; status: SyncStatus }>({ uid: null, status: { kind: 'idle' } });
  const [conflictState, setConflicts] = useState<{ uid: string; list: Conflict[] } | null>(null);
  const enabled = uid !== null && (enabledState?.uid === uid ? enabledState.on : isSyncEnabled(browserStore(), uid));
  const status = useMemo<SyncStatus>(() => (statusState.uid === uid ? statusState.status : { kind: 'idle' }), [statusState, uid]);
  const conflicts = useMemo(() => (conflictState?.uid === uid ? conflictState.list : []), [conflictState, uid]);
  const setStatus = useCallback((next: SyncStatus) => {
    setStatusState({ uid, status: next });
  }, [uid]);
  const gate = useRef(new SyncGate()).current;
  const remoteRef = useRef<{ uid: string; remote: RemoteStore } | null>(null);

  const getRemote = useCallback(async (): Promise<RemoteStore | null> => {
    if (!service || !uid || !ready) return null;
    if (remoteRef.current?.uid === uid) return remoteRef.current.remote;
    const deviceId = await ready.storage.deviceId(() => crypto.randomUUID());
    const remote = await firestoreRemote(service.firestore(), uid, deviceId);
    remoteRef.current = { uid, remote };
    return remote;
  }, [service, uid, ready]);

  const refreshConflicts = useCallback(async () => {
    if (ready && uid) {
      const list = await readConflicts(ready.store);
      setConflicts({ uid, list });
    }
  }, [ready, uid]);

  useEffect(() => {
    if (!ready || !uid) return;
    let cancelled = false;
    readConflicts(ready.store).then(
      (list) => {
        if (!cancelled) setConflicts({ uid, list });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ready, uid]);

  const available = ready !== null && uid !== null && verified;

  const syncNow = useCallback(async () => {
    if (!available || gate.running) return;
    await gate.run(async () => {
      setStatus({ kind: 'running' });
      try {
        const remote = await getRemote();
        if (!remote) return;
        const summary = await runSync(ready.store, remote);
        setStatus({ kind: 'done', at: Date.now(), summary });
      } catch (error) {
        setStatus({ kind: 'error', at: Date.now(), code: syncErrorCode(error) });
      } finally {
        await refreshConflicts().catch(() => undefined);
      }
    });
  }, [available, gate, getRemote, ready, refreshConflicts, setStatus]);

  const pause = useCallback(() => gate.pause(), [gate]);

  // Automatic runs while enabled.
  useEffect(() => {
    if (!available || !enabled) return;
    const first = setTimeout(() => void syncNow(), 0);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncNow();
    };
    const onOnline = () => void syncNow();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow();
    }, SYNC_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [available, enabled, syncNow]);

  const setEnabled = useCallback(
    (on: boolean) => {
      if (!uid) return;
      setSyncEnabled(browserStore(), uid, on);
      setEnabledState({ uid, on });
      if (!on) setStatus({ kind: 'idle' });
    },
    [uid, setStatus],
  );

  const resolve = useCallback(
    async (conflict: Conflict, choice: Resolution): Promise<ResolveResult | null> => {
      const remote = await getRemote();
      if (!remote || !ready) return null;
      let result: ResolveResult | null = null;
      try {
        result = await resolveConflict(ready.store, remote, conflict, choice, () => crypto.randomUUID());
      } catch (error) {
        setStatus({ kind: 'error', at: Date.now(), code: syncErrorCode(error) });
      }
      await refreshConflicts();
      return result;
    },
    [getRemote, ready, refreshConflicts, setStatus],
  );

  const value = useMemo<SyncState>(
    () => ({ available, enabled, status, conflicts, setEnabled, syncNow, resolve, remote: getRemote, pause }),
    [available, enabled, status, conflicts, setEnabled, syncNow, resolve, getRemote, pause],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncState {
  return useContext(SyncContext);
}
