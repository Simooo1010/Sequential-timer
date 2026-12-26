import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAccount } from '../app/AccountContext';
import { useStorage } from '../app/StorageContext';
import { browserStore, type KeyValueStore } from '../app/preferences';
import { accountNamespace, onLocalChange } from '../storage';
import { runDraftSync } from './drafts';
import { bumpSyncedData } from './syncedData';
import { readConflicts, resolveConflict, runSync, type ResolveResult, type SyncSummary } from './engine';
import type { Conflict, Resolution } from './plan';
import { QuotaPause } from './quota';
import { firestoreRemote, syncErrorCode, type RemoteStore, type SyncErrorCode } from './remote';
import { SyncGate } from './gate';
import { hasStoredChoice, isSyncOn, readSyncChoice, writeSyncChoice, type SyncChoice } from './syncChoice';

/**
 * Sync for the signed-in account (step 5d). It is on by default for each
 * account on each device, unless the person switched it off (see syncChoice.ts).
 * It runs only when the email address is verified. It runs when turned on, when the app starts or comes back to the
 * front, when the connection returns, soon after a change made here, when another device
 * changed something (a listener, while visible), every 15 minutes while visible as a safety
 * net, and on "Sync now". The running session has its own channel (live/).
 */
export const SYNC_INTERVAL_MS = 15 * 60_000;

export function isSyncEnabled(store: KeyValueStore | null, uid: string): boolean {
  return isSyncOn(readSyncChoice(store, uid));
}

export function setSyncEnabled(store: KeyValueStore | null, uid: string, on: boolean): boolean {
  return writeSyncChoice(store, uid, on ? 'on' : 'off');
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
  /** Sync was turned on by the default and the person did not see the notice yet. */
  notice: boolean;
  dismissNotice(): void;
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
  notice: false,
  dismissNotice: () => undefined,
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
  const [choiceState, setChoiceState] = useState<{ uid: string; choice: SyncChoice } | null>(null);
  const [statusState, setStatusState] = useState<{ uid: string | null; status: SyncStatus }>({ uid: null, status: { kind: 'idle' } });
  const [conflictState, setConflicts] = useState<{ uid: string; list: Conflict[] } | null>(null);
  const choice: SyncChoice | null = uid === null ? null : choiceState?.uid === uid ? choiceState.choice : readSyncChoice(browserStore(), uid);
  const enabled = choice !== null && isSyncOn(choice);
  const status = useMemo<SyncStatus>(() => (statusState.uid === uid ? statusState.status : { kind: 'idle' }), [statusState, uid]);
  const conflicts = useMemo(() => (conflictState?.uid === uid ? conflictState.list : []), [conflictState, uid]);
  const setStatus = useCallback((next: SyncStatus) => {
    setStatusState({ uid, status: next });
  }, [uid]);
  const gate = useRef(new SyncGate()).current;
  // Drafts that were skipped because the person is typing in them: try again soon.
  const deferred = useRef(false);
  // A pass was asked for while another one ran: ask again soon.
  const skipped = useRef(false);
  // Daily free limit reached: automatic passes wait for the renewal. The button still works.
  const [quota] = useState(() => new QuotaPause());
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

  // The default: remember it once, so the notice shows once and the choice stays stable.
  useEffect(() => {
    if (!uid || hasStoredChoice(browserStore(), uid)) return;
    if (readSyncChoice(browserStore(), uid) === 'auto') writeSyncChoice(browserStore(), uid, 'auto');
  }, [uid]);
  const notice = enabled && choice === 'auto' && available;
  const dismissNotice = useCallback(() => {
    if (!uid) return;
    writeSyncChoice(browserStore(), uid, 'on');
    setChoiceState({ uid, choice: 'on' });
  }, [uid]);

  const syncNow = useCallback(async () => {
    if (!available) return;
    if (gate.running) {
      skipped.current = true;
      return;
    }
    skipped.current = false;
    await gate.run(async () => {
      setStatus({ kind: 'running' });
      try {
        const remote = await getRemote();
        if (!remote) return;
        const summary = await runSync(ready.store, remote);
        // The plan being written: after plans, so a plan saved from a draft is in the cloud first.
        const drafts = await runDraftSync(ready.store, remote);
        deferred.current = drafts.deferred > 0;
        if (summary.downloaded > 0 || summary.conflicts > 0) bumpSyncedData();
        quota.clear();
        setStatus({ kind: 'done', at: Date.now(), summary });
      } catch (error) {
        const code = syncErrorCode(error);
        if (code === 'quota') quota.hit(Date.now());
        setStatus({ kind: 'error', at: Date.now(), code });
      } finally {
        await refreshConflicts().catch(() => undefined);
      }
    });
  }, [available, gate, getRemote, quota, ready, refreshConflicts, setStatus]);

  // Used by every automatic trigger: no passes while the daily limit is reached.
  const autoSync = useCallback(async () => {
    if (quota.paused(Date.now())) return;
    await syncNow();
  }, [quota, syncNow]);

  const pause = useCallback(() => gate.pause(), [gate]);

  // Automatic runs while enabled.
  useEffect(() => {
    if (!available || !enabled) return;
    const first = setTimeout(() => void autoSync(), 0);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void autoSync();
    };
    const onOnline = () => void autoSync();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void autoSync();
    }, SYNC_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [available, enabled, autoSync]);

  // Soon after a change made here, and when another device changes something: no waiting for the 5 minute timer.
  useEffect(() => {
    if (!available || !enabled || !uid) return;
    const ns = accountNamespace(uid);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const later = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (stopped || document.visibilityState !== 'visible') return;
        void autoSync().then(() => {
          // A pass already running skipped this request: ask again. A draft being typed in waits for a pause.
          if (!stopped && (skipped.current || deferred.current)) later(3000);
        });
      }, ms);
    };
    const offLocal = onLocalChange((changed) => {
      if (changed === ns) later(3000);
    });
    let stopWatch: (() => void) | null = null;
    const attach = () => {
      if (stopWatch || document.visibilityState !== 'visible') return;
      void getRemote().then((remote) => {
        if (!remote || stopped || stopWatch || document.visibilityState !== 'visible') return;
        stopWatch = remote.watch(
          () => {
            later(300);
          },
          (error) => {
            if (syncErrorCode(error) === 'quota') quota.hit(Date.now());
          },
        );
      });
    };
    const detach = () => {
      stopWatch?.();
      stopWatch = null;
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') attach();
      else detach();
    };
    attach();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      offLocal();
      detach();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [available, enabled, uid, autoSync, quota, getRemote]);

  const setEnabled = useCallback(
    (on: boolean) => {
      if (!uid) return;
      writeSyncChoice(browserStore(), uid, on ? 'on' : 'off');
      setChoiceState({ uid, choice: on ? 'on' : 'off' });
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
    () => ({ available, enabled, notice, dismissNotice, status, conflicts, setEnabled, syncNow, resolve, remote: getRemote, pause }),
    [available, enabled, notice, dismissNotice, status, conflicts, setEnabled, syncNow, resolve, getRemote, pause],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncState {
  return useContext(SyncContext);
}
