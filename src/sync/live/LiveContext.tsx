import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useAccount } from '../../app/AccountContext';
import { useStorage } from '../../app/StorageContext';
import { browserStore } from '../../app/preferences';
import { sessionOwnership } from '../../app/sessionOwnership';
import { GUEST } from '../../storage';
import { useSync } from '../SyncContext';
import { emitLiveApplied, registerLiveBridge } from './bridge';
import { deviceLabelFromAgent } from './liveDoc';
import { firestoreLiveRemote } from './liveRemote';
import { LiveSync, type LiveView } from './liveSync';

/**
 * The shared running session for the signed-in account (see
 * docs: docs/SHARED-SESSION.md). Runs only while sync is available and on.
 * Without it the timer behaves as before.
 */
interface LiveState {
  view: LiveView;
  claim(): Promise<'ok' | 'gone' | 'failed'>;
  dismissOffer(): void;
  dismissNotice(): void;
}

const IDLE: LiveView = { connected: false, offer: null, shared: false, alertsOn: null, notice: null };
const LiveContext = createContext<LiveState>({
  view: IDLE,
  claim: () => Promise.resolve('gone'),
  dismissOffer: () => undefined,
  dismissNotice: () => undefined,
});

export function LiveProvider({ children }: { children: ReactNode }) {
  const account = useAccount();
  const storage = useStorage();
  const sync = useSync();
  const user = account.status === 'signed-in' ? account.user : null;
  const service = account.status === 'signed-in' ? account.service : null;
  const ready = storage.status === 'ready' ? storage : null;
  const uid = user?.uid ?? null;
  const syncing = sync.available && sync.enabled;
  const [engine, setEngine] = useState<LiveSync | null>(null);

  useEffect(() => {
    if (!syncing || !service || !ready || !uid) return;
    const run = { cancelled: false };
    let created: LiveSync | null = null;
    void (async () => {
      const deviceId = await ready.storage.deviceId(() => crypto.randomUUID());
      const label = deviceLabelFromAgent(navigator.userAgent, navigator.maxTouchPoints > 1);
      const remote = await firestoreLiveRemote(service.firestore(), uid, deviceId, label);
      if (run.cancelled) return;
      const repo = ready.store.sessions;
      const live = new LiveSync({
        remote,
        kv: browserStore(),
        uid,
        deviceId,
        label,
        isOwner: () => sessionOwnership().isOwner(),
        store: {
          getActive: () => repo.getActive(),
          commit: (next, base) => repo.commit(next, base),
          adopt: (session) => repo.start(session),
          saveLastSeen: (id, at) => ready.storage.saveLastSeen(GUEST, id, at),
        },
        onApplied: () => {
          sessionOwnership().announceChange();
          emitLiveApplied();
        },
      });
      created = live;
      registerLiveBridge({
        sessionNow: (id) => live.sessionNow(id),
        afterCommit: (s) => {
          live.afterCommit(s);
        },
        mayStoreCrossing: (s, at) => live.mayStoreCrossing(s, at),
      });
      live.start();
      setEngine(live);
    })();
    const poke = () => {
      if (document.visibilityState === 'visible') created?.poke();
    };
    const online = () => created?.poke();
    document.addEventListener('visibilitychange', poke);
    window.addEventListener('online', online);
    return () => {
      run.cancelled = true;
      document.removeEventListener('visibilitychange', poke);
      window.removeEventListener('online', online);
      created?.close();
      registerLiveBridge(null);
      setEngine(null);
    };
  }, [syncing, service, ready, uid]);

  const view = useSyncExternalStore(
    (l) => (engine ? engine.subscribe(l) : () => undefined),
    () => (engine ? engine.getView() : IDLE),
  );
  const value = useMemo<LiveState>(
    () => ({
      view,
      claim: () => (engine ? engine.claim() : Promise.resolve('gone')),
      dismissOffer: () => engine?.dismissOffer(),
      dismissNotice: () => engine?.dismissNotice(),
    }),
    [view, engine],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveState {
  return useContext(LiveContext);
}
