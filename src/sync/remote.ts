import type { Firestore } from 'firebase/firestore';
import type { Draft } from '../domain/schema';
import type { Collection, RemoteDoc, SyncRecord } from './plan';

/** The collections of the cloud. Drafts (the plan being written) are synced by `drafts.ts`, outside the conflict list. */
export type RemoteCollection = Collection | 'drafts';

/** The cloud side of sync. The Firestore version is below; tests can use a fake. */
export interface RemoteStore {
  /** Documents written after `since` (server time, epoch ms), or all documents when `since` is null. */
  list(collection: RemoteCollection, since: number | null): Promise<RemoteDoc[]>;
  /**
   * Write a record (or a tombstone when `record` is null) only if the cloud
   * revision is still `expectedRev` (0: the document must not exist). Returns
   * the current document instead when it changed meanwhile.
   */
  write(
    collection: RemoteCollection,
    id: string,
    record: SyncRecord | Draft | null,
    expectedRev: number,
  ): Promise<{ ok: true; revision: number } | { ok: false; current: RemoteDoc | null }>;
  /**
   * Call `onChange` (once per burst) when another device of this account wrote a record or a draft. It only says "look again": the data comes from the normal sync pass. Returns the stop function.
   */
  watch(onChange: () => void, onError: (error: unknown) => void): () => void;
  /** Delete every document of the account (account deletion). */
  deleteAll(): Promise<number>;
}

export type SyncErrorCode = 'offline' | 'not-verified' | 'quota' | 'other';

/** Map a Firestore error to a short code for the user message. */
export function syncErrorCode(error: unknown): SyncErrorCode {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  if (code === 'unavailable' || code === 'deadline-exceeded') return 'offline';
  if (code === 'permission-denied' || code === 'unauthenticated') return 'not-verified';
  if (code === 'resource-exhausted') return 'quota';
  return 'other';
}

/** Seconds of overlap when reading changes, so a write committed just before the last read is not missed. */
export const CURSOR_OVERLAP_MS = 60_000;
/** The change listeners look at documents written in the last 2 minutes when they start. */
const WATCH_WINDOW_MS = 2 * 60_000;

export async function firestoreRemote(db: Firestore, uid: string, deviceId: string): Promise<RemoteStore> {
  const fs = await import('firebase/firestore');
  const col = (c: RemoteCollection | 'devices' | 'settings') => fs.collection(db, 'users', uid, c);
  const toDoc = (snap: { id: string; data: () => Record<string, unknown> | undefined }): RemoteDoc | null => {
    const d = snap.data();
    if (!d) return null;
    const updatedAt = d['updatedAt'] instanceof fs.Timestamp ? d['updatedAt'].toMillis() : 0;
    if (typeof d['revision'] !== 'number' || typeof d['deleted'] !== 'boolean' || typeof d['payload'] !== 'string') return null;
    return { id: snap.id, revision: d['revision'], deleted: d['deleted'], payload: d['payload'], updatedAt };
  };
  return {
    async list(collection, since) {
      const q =
        since === null
          ? col(collection)
          : fs.query(col(collection), fs.where('updatedAt', '>', fs.Timestamp.fromMillis(Math.max(0, since - CURSOR_OVERLAP_MS))));
      const snap = await fs.getDocs(q);
      return snap.docs.map(toDoc).filter((d): d is RemoteDoc => d !== null);
    },
    async write(collection, id, record, expectedRev) {
      const ref = fs.doc(col(collection), id);
      return fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists() ? toDoc(snap) : null;
        const currentRev = current?.revision ?? (snap.exists() ? -1 : 0);
        if (currentRev !== expectedRev) return { ok: false as const, current };
        const revision = expectedRev + 1;
        tx.set(ref, {
          payload: record ? JSON.stringify(record) : '',
          revision,
          deleted: record === null,
          deviceId,
          updatedAt: fs.serverTimestamp(),
        });
        return { ok: true as const, revision };
      });
    },
    watch(onChange, onError) {
      // Only recent documents: the listener says "something changed", the sync pass reads the data.
      const since = fs.Timestamp.fromMillis(Date.now() - WATCH_WINDOW_MS);
      let timer: ReturnType<typeof setTimeout> | null = null;
      const bump = () => {
        timer ??= setTimeout(() => {
          timer = null;
          onChange();
        }, 500);
      };
      const stops = (['sequences', 'sessions', 'drafts'] as const).map((c) =>
        fs.onSnapshot(
          fs.query(col(c), fs.where('updatedAt', '>', since)),
          (snap) => {
            // Skip this device's own writes and writes that are still on their way to the server.
            const other = snap.docChanges().some((ch) => !ch.doc.metadata.hasPendingWrites && ch.doc.data()['deviceId'] !== deviceId);
            if (other) bump();
          },
          onError,
        ),
      );
      return () => {
        if (timer) clearTimeout(timer);
        for (const stop of stops) stop();
      };
    },
    async deleteAll() {
      let count = 0;
      for (const c of ['sequences', 'sessions', 'drafts'] as const) {
        // Batches of up to 400 deletes (Firestore allows 500 writes per batch).
        for (;;) {
          const snap = await fs.getDocs(fs.query(col(c), fs.limit(400)));
          if (snap.empty) break;
          const batch = fs.writeBatch(db);
          for (const d of snap.docs) batch.delete(d.ref);
          await batch.commit();
          count += snap.size;
        }
      }
      // The sealed AI key is account data too.
      await fs.deleteDoc(fs.doc(db, 'users', uid, 'private', 'aiKey'));
      // So are the running session shared between devices and the device records.
      await fs.deleteDoc(fs.doc(db, 'users', uid, 'live', 'current'));
      const devices = await fs.getDocs(col('devices'));
      for (const d of devices.docs) await fs.deleteDoc(d.ref);
      // The synced preferences are account data too.
      await fs.deleteDoc(fs.doc(db, 'users', uid, 'settings', 'prefs'));
      return count;
    },
  };
}
