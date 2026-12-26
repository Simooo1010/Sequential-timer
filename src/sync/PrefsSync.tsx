import { useEffect, useRef } from 'react';
import { useAccount } from '../app/AccountContext';
import { usePreferences } from '../app/PreferencesContext';
import { useStorage } from '../app/StorageContext';
import { browserStore, type Preferences } from '../app/preferences';
import { mergePrefs, stampChange, SYNCED_KEYS, type CloudPrefs, type Stamps, type SyncedKey } from './prefsMerge';
import { firestorePrefsRemote, type PrefsRemote } from './prefsRemote';
import { useSync } from './SyncContext';

/**
 * Keeps the preferences that follow the person in step across devices
 * (see prefsMerge.ts for which ones and the rules). Runs while sync is on.
 * It renders nothing. The local copy stays the truth on this device: a failed
 * or slow cloud never changes what the screen shows.
 */
const stampsKey = (uid: string) => `step-clock.prefs-sync.v1.${uid}`;

function readStamps(uid: string): Stamps {
  try {
    const raw = browserStore()?.getItem(stampsKey(uid));
    const v: unknown = raw ? JSON.parse(raw) : null;
    const out: Stamps = {};
    if (v && typeof v === 'object') {
      for (const k of SYNCED_KEYS) {
        const n = (v as Record<string, unknown>)[k];
        if (typeof n === 'number' && Number.isFinite(n)) out[k] = n;
      }
    }
    return out;
  } catch {
    return {};
  }
}
function writeStamps(uid: string, stamps: Stamps): void {
  try {
    browserStore()?.setItem(stampsKey(uid), JSON.stringify(stamps));
  } catch {
    /* kept in memory only */
  }
}

const syncedOf = (p: Preferences): Pick<Preferences, SyncedKey> => ({ language: p.language, focusInfo: p.focusInfo });

export function PrefsSync() {
  const account = useAccount();
  const storage = useStorage();
  const sync = useSync();
  const { preferences, update } = usePreferences();
  const uid = account.status === 'signed-in' ? account.user.uid : null;
  const service = account.status === 'signed-in' ? account.service : null;
  const ready = storage.status === 'ready' ? storage : null;
  const active = sync.available && sync.enabled && uid !== null && service !== null && ready !== null;

  const remoteRef = useRef<PrefsRemote | null>(null);
  const stamps = useRef<Stamps>({});
  // The values the cloud logic last saw, to tell a choice of the person from a value that came from the cloud.
  const known = useRef<Pick<Preferences, SyncedKey> | null>(null);
  const latest = useRef(preferences);
  const updateRef = useRef(update);
  useEffect(() => {
    latest.current = preferences;
    updateRef.current = update;
  });
  const cloudSeen = useRef<CloudPrefs | null>(null);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(Promise.resolve());

  // Start: read the cloud once, merge, listen.
  useEffect(() => {
    if (!active) return;
    const run = { cancelled: false };
    let stopWatch: (() => void) | null = null;
    const enqueue = (work: () => Promise<void>) => {
      busy.current = busy.current.then(work, work).catch(() => undefined);
    };
    const pull = async () => {
      const remote = remoteRef.current;
      if (!remote || run.cancelled) return;
      const cloud = await remote.get();
      cloudSeen.current = cloud;
      const local = syncedOf(latest.current);
      const result = mergePrefs(local, stamps.current, cloud, Date.now());
      stamps.current = result.stamps;
      writeStamps(uid, stamps.current);
      if (Object.keys(result.apply).length > 0) {
        known.current = { ...local, ...result.apply };
        updateRef.current(result.apply);
      } else known.current = local;
      if (result.upload) {
        const merged = await remote.merge(result.upload);
        cloudSeen.current = merged;
      }
    };
    let cleanup: (() => void) | null = null;
    void (async () => {
      const deviceId = await ready.storage.deviceId(() => crypto.randomUUID());
      const remote = await firestorePrefsRemote(service.firestore(), uid, deviceId);
      if (run.cancelled) return;
      remoteRef.current = remote;
      stamps.current = readStamps(uid);
      known.current = null;
      enqueue(pull);
      const attach = () => {
        if (stopWatch || document.visibilityState !== 'visible') return;
        stopWatch = remote.watch(() => {
          enqueue(pull);
        }, () => undefined);
      };
      const onVis = () => {
        if (document.visibilityState === 'visible') {
          attach();
          enqueue(pull);
        } else {
          stopWatch?.();
          stopWatch = null;
        }
      };
      attach();
      document.addEventListener('visibilitychange', onVis);
      cleanup = () => {
        document.removeEventListener('visibilitychange', onVis);
      };
    })().catch(() => undefined);
    return () => {
      run.cancelled = true;
      cleanup?.();
      stopWatch?.();
      remoteRef.current = null;
      if (pushTimer.current) clearTimeout(pushTimer.current);
    };
  }, [active, uid, service, ready]);

  // A choice made on this device: stamp it, and send it after a short pause.
  useEffect(() => {
    const before = known.current;
    if (!active || before === null) return;
    const now = syncedOf(preferences);
    const changed = SYNCED_KEYS.filter((k) => JSON.stringify(now[k]) !== JSON.stringify(before[k]));
    if (changed.length === 0) return;
    known.current = now;
    stamps.current = stampChange(stamps.current, changed, cloudSeen.current, Date.now());
    writeStamps(uid, stamps.current);
    if (pushTimer.current) clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(() => {
      const remote = remoteRef.current;
      if (!remote) return;
      const send: CloudPrefs = {};
      for (const k of SYNCED_KEYS) {
        const at = stamps.current[k];
        if (at !== undefined) Object.assign(send, { [k]: { v: syncedOf(latest.current)[k], at } });
      }
      busy.current = busy.current
        .then(async () => {
          cloudSeen.current = await remote.merge(send);
        })
        .catch(() => undefined);
    }, 1500);
  }, [active, uid, preferences]);

  return null;
}
