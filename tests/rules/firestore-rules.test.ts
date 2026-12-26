import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  collection,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

// Rule tests run against the local Firestore emulator only
// (started by `npm run test:rules`). Identities are emulator mock tokens.
const PROJECT = 'sequential-timer-3e8b8';
const HOST = '127.0.0.1';
const PORT = 8080;
const ID = '00000000-0000-4000-8000-000000000001';

type Token = { sub: string; email?: string; email_verified?: boolean } | null;

const apps: FirebaseApp[] = [];
const dbs: Firestore[] = [];
let n = 0;

function client(token: Token): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'fake-api-key' }, `rules-${String(++n)}`);
  apps.push(app);
  const db = initializeFirestore(app, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(db, HOST, PORT, token ? { mockUserToken: { ...token, user_id: token.sub } } : {});
  dbs.push(db);
  return db;
}

const alice = () => client({ sub: 'alice', email: 'alice@example.test', email_verified: true });
const bob = () => client({ sub: 'bob', email: 'bob@example.test', email_verified: true });
const unverified = () => client({ sub: 'alice', email: 'alice@example.test', email_verified: false });
const anonymous = () => client(null);

function record(revision = 1, extra: Record<string, unknown> = {}) {
  return { payload: '{"id":"x"}', revision, deleted: false, deviceId: 'dev-1', updatedAt: serverTimestamp(), ...extra };
}

async function clearEmulator(): Promise<void> {
  const res = await fetch(`http://${HOST}:${String(PORT)}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Could not clear the emulator: ${String(res.status)}`);
}

beforeEach(clearEmulator);

afterAll(async () => {
  await Promise.all(dbs.map((d) => terminate(d)));
  await Promise.all(apps.map((a) => deleteApp(a)));
});

/** The write or read must fail with a rules denial. */
async function denied(p: Promise<unknown>): Promise<void> {
  await expect(p).rejects.toMatchObject({ code: 'permission-denied' });
}

const ref = (db: Firestore, uid = 'alice', col = 'sequences', id = ID) => doc(db, 'users', uid, col, id);

describe('access is limited to the verified owner', () => {
  it('the owner can create and read own records in both collections', async () => {
    const db = alice();
    await setDoc(ref(db), record());
    await setDoc(ref(db, 'alice', 'sessions'), record());
    expect((await getDoc(ref(db))).data()?.['revision']).toBe(1);
    expect((await getDocs(collection(db, 'users', 'alice', 'sessions'))).size).toBe(1);
  });

  it('another user cannot read, list, write or delete them', async () => {
    await setDoc(ref(alice()), record());
    const db = bob();
    await denied(getDoc(ref(db)));
    await denied(getDocs(collection(db, 'users', 'alice', 'sequences')));
    await denied(setDoc(ref(db, 'alice', 'sequences', '00000000-0000-4000-8000-000000000002'), record()));
    await denied(updateDoc(ref(db), { ...record(2) }));
    await denied(deleteDoc(ref(db)));
  });

  it('a signed-out client and an unverified email are denied', async () => {
    await denied(setDoc(ref(anonymous()), record()));
    await denied(getDoc(ref(anonymous())));
    await denied(setDoc(ref(unverified()), record()));
    await denied(getDoc(ref(unverified())));
  });

  it('other collections and the user document itself are denied', async () => {
    const db = alice();
    await denied(setDoc(ref(db, 'alice', 'drafts'), record()));
    await denied(setDoc(doc(db, 'users', 'alice'), { a: 1 }));
    await denied(setDoc(doc(db, 'other', ID), record()));
  });
});

describe('record shape and revisions', () => {
  it('create needs revision 1, a UUID document ID and server time', async () => {
    const db = alice();
    await denied(setDoc(ref(db), record(2)));
    await denied(setDoc(ref(db, 'alice', 'sequences', 'not-a-uuid'), record()));
    await denied(setDoc(ref(db), record(1, { updatedAt: new Date(0) })));
  });

  it('unknown or missing fields and wrong types are denied', async () => {
    const db = alice();
    await denied(setDoc(ref(db), record(1, { extra: true })));
    const missing: Partial<ReturnType<typeof record>> = record();
    delete missing.deviceId;
    await denied(setDoc(ref(db), missing));
    await denied(setDoc(ref(db), record(1, { payload: 42 })));
    await denied(setDoc(ref(db), record(1, { payload: 'x'.repeat(900_001) })));
  });

  it('a tombstone has an empty payload, and only a tombstone has one', async () => {
    const db = alice();
    await denied(setDoc(ref(db), record(1, { payload: '' })));
    await denied(setDoc(ref(db), record(1, { deleted: true })));
    await setDoc(ref(db), record());
    await setDoc(ref(db), record(2, { payload: '', deleted: true }));
    expect((await getDoc(ref(db))).data()?.['deleted']).toBe(true);
  });

  it('an update must raise the revision by exactly one (no silent overwrite)', async () => {
    const db = alice();
    await setDoc(ref(db), record());
    await denied(setDoc(ref(db), record(1)));
    await denied(setDoc(ref(db), record(3)));
    await setDoc(ref(db), record(2, { payload: '{"id":"y"}' }));
    expect((await getDoc(ref(db))).data()?.['payload']).toBe('{"id":"y"}');
  });

  it('an update must keep the record shape', async () => {
    const db = alice();
    await setDoc(ref(db), record());
    await denied(setDoc(ref(db), record(2, { extra: 1 })));
    await denied(setDoc(ref(db), record(2, { deleted: true })));
    await denied(setDoc(ref(db), record(2, { updatedAt: new Date(0) })));
    await denied(updateDoc(ref(db), { revision: 2 }));
  });

  it('a tombstone can become a record again with the next revision', async () => {
    const db = alice();
    await setDoc(ref(db), record());
    await setDoc(ref(db), record(2, { payload: '', deleted: true }));
    await setDoc(ref(db), record(3));
    expect((await getDoc(ref(db))).data()).toMatchObject({ deleted: false, revision: 3 });
  });

  it('the owner can hard-delete own records (account deletion)', async () => {
    const db = alice();
    await setDoc(ref(db), record());
    await deleteDoc(ref(db));
    expect((await getDoc(ref(db))).exists()).toBe(false);
  });
});

describe('feedback', () => {
  const FID = '00000000-0000-4000-8000-0000000000aa';
  const fb = (extra: Record<string, unknown> = {}) => ({
    message: 'I got stuck on the plan screen',
    app: '0.1.1',
    runtime: 'web',
    lang: 'en',
    screen: '/plan',
    agent: 'test agent',
    createdAt: serverTimestamp(),
    ...extra,
  });

  it('anyone can create one, with or without an account', async () => {
    await setDoc(doc(anonymous(), 'feedback', FID), fb());
    await setDoc(doc(alice(), 'feedback', '00000000-0000-4000-8000-0000000000ab'), fb({ contact: 'me@example.test' }));
  });

  it('nobody can read, list, change or delete it', async () => {
    await setDoc(doc(anonymous(), 'feedback', FID), fb());
    for (const db of [anonymous(), alice()]) {
      await denied(getDoc(doc(db, 'feedback', FID)));
      await denied(getDocs(collection(db, 'feedback')));
      await denied(updateDoc(doc(db, 'feedback', FID), { message: 'changed text' }));
      await denied(deleteDoc(doc(db, 'feedback', FID)));
    }
  });

  it('size limits, field names and server time are enforced', async () => {
    const db = anonymous();
    await denied(setDoc(doc(db, 'feedback', FID), fb({ message: 'x'.repeat(2001) })));
    await denied(setDoc(doc(db, 'feedback', FID), fb({ message: 'ab' })));
    await denied(setDoc(doc(db, 'feedback', FID), fb({ contact: 'x'.repeat(201) })));
    await denied(setDoc(doc(db, 'feedback', FID), fb({ agent: 'x'.repeat(301) })));
    await denied(setDoc(doc(db, 'feedback', FID), fb({ runtime: 'other' })));
    await denied(setDoc(doc(db, 'feedback', FID), fb({ extra: true })));
    await denied(setDoc(doc(db, 'feedback', FID), fb({ createdAt: new Date(0) })));
    await denied(setDoc(doc(db, 'feedback', 'not-a-uuid'), fb()));
  });
});
