import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT = 'sequential-timer-3e8b8';
const CODE = 'ABCD2345';
const PUB = 'A'.repeat(87);
const BOX = 'v1.a.b.c';

const apps: FirebaseApp[] = [];
const dbs: Firestore[] = [];

function client(uid: string | null, verified = true): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'fake-api-key' }, `tv-${String(apps.length)}`);
  apps.push(app);
  const db = initializeFirestore(app, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080, uid ? { mockUserToken: { user_id: uid, email_verified: verified } } : {});
  dbs.push(db);
  return db;
}

const tv = client(null);
const alice = client('alice');
const create = (code = CODE, data: object = { pub: PUB, createdAt: serverTimestamp() }) => setDoc(doc(tv, 'tvPairings', code), data);
const answer = (db: Firestore, extra: object = {}) =>
  updateDoc(doc(db, 'tvPairings', CODE), { box: BOX, uid: 'alice', answeredAt: serverTimestamp(), ...extra });

beforeEach(async () => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(dbs.map((d) => terminate(d)));
  await Promise.all(apps.map((a) => deleteApp(a)));
});

describe('tvPairings rules', () => {
  it('lets a signed-out TV create, read by exact code and delete; never list or overwrite', async () => {
    await expect(create()).resolves.toBeUndefined();
    await expect(getDoc(doc(tv, 'tvPairings', CODE))).resolves.toBeDefined();
    await expect(getDocs(collection(alice, 'tvPairings'))).rejects.toThrow();
    await expect(create()).rejects.toThrow();
    await expect(deleteDoc(doc(tv, 'tvPairings', CODE))).resolves.toBeUndefined();
  });

  it('refuses bad codes and extra or wrong fields', async () => {
    await expect(create('ABC')).rejects.toThrow();
    await expect(create('ABCD0000')).rejects.toThrow();
    await expect(create(CODE, { pub: 'x', createdAt: serverTimestamp() })).rejects.toThrow();
    await expect(create(CODE, { pub: PUB, createdAt: new Date() })).rejects.toThrow();
    await expect(create(CODE, { pub: PUB, createdAt: serverTimestamp(), box: BOX })).rejects.toThrow();
  });

  it('accepts one answer, only from a verified user under their own uid', async () => {
    await create();
    await expect(answer(tv)).rejects.toThrow();
    await expect(answer(client('alice', false))).rejects.toThrow();
    await expect(answer(client('bob'))).rejects.toThrow();
    await expect(answer(alice, { pub: 'B'.repeat(87) })).rejects.toThrow();
    await expect(answer(alice)).resolves.toBeUndefined();
    await expect(answer(alice)).rejects.toThrow();
  });
});
