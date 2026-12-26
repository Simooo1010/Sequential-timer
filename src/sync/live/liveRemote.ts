import type { Firestore } from 'firebase/firestore';
import type { Session } from '../../domain/schema';
import { isActive } from '../../domain/schema';
import { parseLiveDoc, type DeviceLabel, type LiveDoc } from './liveDoc';

/** A device record older than this does not count as "another device" (it saves live writes when you use one device only). */
export const OTHER_DEVICE_DAYS = 14;

export interface PublishInput {
  session: Session;
  /** The seq this device last saw for this session (0: not shared yet). */
  expectedSeq: number;
  domainAtSend: number;
  expiresAt: number;
}

export type PublishResult =
  | { ok: true; doc: LiveDoc }
  /** The cloud moved on (or has no such session any more): load this version. */
  | { ok: false; reason: 'changed'; current: LiveDoc | null }
  /** Another active session holds the slot. */
  | { ok: false; reason: 'occupied'; current: LiveDoc };

/** Cloud side of the shared session. The Firestore version is below; tests use a fake. */
export interface LiveRemote {
  /** Listen to the slot. `fromCache` is true while the data may be out of date (offline). Returns the stop function. */
  subscribe(onDoc: (doc: LiveDoc | null, info: { fromCache: boolean; pending: boolean }) => void, onError: (error: unknown) => void): () => void;
  publish(input: PublishInput, serverNow: number): Promise<PublishResult>;
  /** Write this device's presence; returns this clock's offset to server time (server minus local), or null. */
  presence(label: DeviceLabel): Promise<number | null>;
  /**
   * Listen to the device records of this account. The callback gets the number of OTHER devices
   * seen in the last 14 days, and is called again when it changes. Returns the stop function.
   */
  watchOthers(onCount: (count: number) => void, onError: (error: unknown) => void, now: () => number): () => void;
  /** Delete the live session of this account (no one is told). */
  clear(): Promise<void>;
}

export function firestoreLiveRemote(db: Firestore, uid: string, deviceId: string, label: DeviceLabel): Promise<LiveRemote> {
  return import('firebase/firestore').then((fs) => {
    const liveRef = fs.doc(db, 'users', uid, 'live', 'current');
    const devRef = fs.doc(db, 'users', uid, 'devices', deviceId);
    const toMs = (v: unknown) => (v instanceof fs.Timestamp ? v.toMillis() : 0);
    const read = (data: Record<string, unknown> | undefined) => (data ? parseLiveDoc(data, toMs) : null);
    return {
      subscribe(onDoc, onError) {
        return fs.onSnapshot(
          liveRef,
          { includeMetadataChanges: true },
          (snap) => {
            // An undecodable document is treated like "no session": it is never applied.
            const doc = snap.exists() ? read(snap.data({ serverTimestamps: 'estimate' })) : null;
            // updatedAt is an estimate while the write is pending; mark it 0 so no clock offset is taken from it.
            onDoc(doc && snap.metadata.hasPendingWrites ? { ...doc, updatedAt: 0 } : doc, {
              fromCache: snap.metadata.fromCache,
              pending: snap.metadata.hasPendingWrites,
            });
          },
          onError,
        );
      },
      async publish(input, serverNow) {
        const { session } = input;
        return fs.runTransaction(db, async (tx) => {
          const snap = await tx.get(liveRef);
          const current = snap.exists() ? read(snap.data()) : null;
          const sameSession = current?.session.id === session.id;
          if (current && !sameSession && !current.ended && isActive(current.session.state) && current.expiresAt > serverNow) {
            return { ok: false as const, reason: 'occupied' as const, current };
          }
          if (current && sameSession && current.seq !== input.expectedSeq) {
            return { ok: false as const, reason: 'changed' as const, current };
          }
          const seq = snap.exists() ? (typeof snap.data().seq === 'number' ? (snap.data().seq as number) + 1 : 1) : 1;
          tx.set(liveRef, {
            sessionId: session.id,
            payload: JSON.stringify(session),
            seq,
            deviceId,
            deviceLabel: label,
            domainAtSend: input.domainAtSend,
            ended: !isActive(session.state),
            expiresAt: fs.Timestamp.fromMillis(input.expiresAt),
            updatedAt: fs.serverTimestamp(),
          });
          return { ok: true as const, seq };
        }).then((r) => {
          if (!r.ok) return r;
          return {
            ok: true as const,
            doc: {
              session,
              seq: r.seq,
              deviceId,
              deviceLabel: label,
              domainAtSend: input.domainAtSend,
              ended: !isActive(session.state),
              expiresAt: input.expiresAt,
              updatedAt: 0,
            },
          };
        });
      },
      async presence(l) {
        const before = Date.now();
        await fs.setDoc(devRef, { label: l, lastSeen: fs.serverTimestamp() });
        const after = Date.now();
        // The acknowledged write is in the local cache with the server time.
        const snap = await fs.getDocFromCache(devRef).catch(() => null);
        const seen: unknown = snap?.data()?.['lastSeen'];
        if (!(seen instanceof fs.Timestamp)) return null;
        return seen.toMillis() - Math.round((before + after) / 2);
      },
      watchOthers(onCount, onError, now) {
        const col = fs.collection(db, 'users', uid, 'devices');
        let last = -1;
        return fs.onSnapshot(
          col,
          (snap) => {
            // Records of other devices only: this device's own record never counts.
            const cutoff = now() - OTHER_DEVICE_DAYS * 86_400_000;
            const count = snap.docs.filter((d) => d.id !== deviceId && toMs(d.data()['lastSeen']) > cutoff).length;
            if (count !== last) {
              last = count;
              onCount(count);
            }
          },
          onError,
        );
      },
      async clear() {
        await fs.deleteDoc(liveRef);
      },
    } satisfies LiveRemote;
  });
}
