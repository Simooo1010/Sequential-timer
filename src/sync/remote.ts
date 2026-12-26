import type { Firestore } from 'firebase/firestore';
import type { Collection, RemoteDoc, SyncRecord } from './plan';

/** The cloud side of sync. The Firestore version is below; tests can use a fake. */
export interface RemoteStore {
  /** Documents written after `since` (server time, epoch ms), or all documents when `since` is null. */
  list(collection: Collection, since: number | null): Promise<RemoteDoc[]>;
  /**
   * Write a record (or a tombstone when `record` is null) only if the cloud
   * revision is still `expectedRev` (0: the document must not exist). Returns
   * the current document instead when it changed meanwhile.
   */
  write(
    collection: Collection,
    id: string,
    record: SyncRecord | null,
    expectedRev: number,
  ): Promise<{ ok: true; revision: number } | { ok: false; current: RemoteDoc | null }>;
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

export async function firestoreRemote(db: Firestore, uid: string, deviceId: string): Promise<RemoteStore> {
  const fs = await import('firebase/firestore');
  const col = (c: Collection) => fs.collection(db, 'users', uid, c);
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
    async deleteAll() {
      let count = 0;
      for (const c of ['sequences', 'sessions'] as const) {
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
      const devices = await fs.getDocs(col('devices' as Collection));
      for (const d of devices.docs) await fs.deleteDoc(d.ref);
      return count;
    },
  };
}
