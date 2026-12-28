/** The pairing document `tvPairings/{code}`. Firestore loads only when this is used. */
import type { Firestore } from 'firebase/firestore';

const load = () => import('firebase/firestore');

export async function createPairing(db: Firestore, code: string, publicKey: string): Promise<void> {
  const { doc, serverTimestamp, setDoc } = await load();
  await setDoc(doc(db, 'tvPairings', code), { pub: publicKey, createdAt: serverTimestamp() });
}

/** Calls `onBox` when the phone has answered. Returns the function that stops listening. */
export async function watchPairing(db: Firestore, code: string, onBox: (box: string) => void, onError: () => void): Promise<() => void> {
  const { doc, onSnapshot } = await load();
  return onSnapshot(
    doc(db, 'tvPairings', code),
    (snap) => {
      const box: unknown = snap.data()?.['box'];
      if (typeof box === 'string') onBox(box);
    },
    onError,
  );
}

export async function deletePairing(db: Firestore, code: string): Promise<void> {
  const { deleteDoc, doc } = await load();
  await deleteDoc(doc(db, 'tvPairings', code));
}

/** The TV's public key, or null when the code is unknown, used or too old. */
export async function readPairing(db: Firestore, code: string, ttlMs: number): Promise<string | null> {
  const { doc, getDocFromServer } = await load();
  const data = (await getDocFromServer(doc(db, 'tvPairings', code))).data();
  if (!data || typeof data['pub'] !== 'string' || 'box' in data) return null;
  const created = data['createdAt'] as { toMillis(): number };
  // A phone clock can be wrong; the rules apply the real limit with server time.
  return Math.abs(Date.now() - created.toMillis()) > ttlMs * 3 ? null : data['pub'];
}

export async function answerPairing(db: Firestore, code: string, uid: string, box: string): Promise<void> {
  const { doc, serverTimestamp, updateDoc } = await load();
  await updateDoc(doc(db, 'tvPairings', code), { box, uid, answeredAt: serverTimestamp() });
}
