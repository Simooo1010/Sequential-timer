import type { Firestore } from 'firebase/firestore';

/**
 * Delete every cloud record of an account (account deletion, step "cloud").
 * Batches of up to 400 deletes (Firestore allows 500 writes per batch).
 * Safe to run again: an empty collection ends the loop.
 */
export async function deleteCloudData(db: Firestore, uid: string): Promise<number> {
  const fs = await import('firebase/firestore');
  let count = 0;
  for (const c of ['sequences', 'sessions'] as const) {
    for (;;) {
      const snap = await fs.getDocs(fs.query(fs.collection(db, 'users', uid, c), fs.limit(400)));
      if (snap.empty) break;
      const batch = fs.writeBatch(db);
      for (const d of snap.docs) batch.delete(d.ref);
      await batch.commit();
      count += snap.size;
    }
  }
  return count;
}
