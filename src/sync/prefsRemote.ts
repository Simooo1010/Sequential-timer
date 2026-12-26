import type { Firestore } from 'firebase/firestore';
import { mergeIntoCloud, parseCloudPrefs, type CloudPrefs } from './prefsMerge';

/** Cloud side of the synced preferences: one small document, `users/{uid}/settings/prefs`. */
export interface PrefsRemote {
  get(): Promise<CloudPrefs | null>;
  /** Merge fields into the cloud document (newest `at` per field wins) and return the result. */
  merge(upload: CloudPrefs): Promise<CloudPrefs>;
  /** Call `onChange` when another device changed the document. Returns the stop function. */
  watch(onChange: () => void, onError: (error: unknown) => void): () => void;
}

export function firestorePrefsRemote(db: Firestore, uid: string, deviceId: string): Promise<PrefsRemote> {
  return import('firebase/firestore').then((fs) => {
    const ref = fs.doc(db, 'users', uid, 'settings', 'prefs');
    const read = (data: Record<string, unknown> | undefined): CloudPrefs | null => (data && typeof data['payload'] === 'string' ? parseCloudPrefs(data['payload']) : null);
    return {
      async get() {
        const snap = await fs.getDoc(ref);
        return snap.exists() ? read(snap.data()) : null;
      },
      merge(upload) {
        return fs.runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const current = snap.exists() ? read(snap.data()) : null;
          const next = mergeIntoCloud(current, upload);
          if (JSON.stringify(next) !== JSON.stringify(current ?? {})) {
            tx.set(ref, { payload: JSON.stringify(next), deviceId, updatedAt: fs.serverTimestamp() });
          }
          return next;
        });
      },
      watch(onChange, onError) {
        return fs.onSnapshot(
          ref,
          (snap) => {
            if (!snap.metadata.hasPendingWrites && snap.exists() && snap.data()['deviceId'] !== deviceId) onChange();
          },
          onError,
        );
      },
    };
  });
}
