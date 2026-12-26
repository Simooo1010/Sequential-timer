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

  it('drafts (the plan being written) follow the same rules as plans', async () => {
    const db = alice();
    await setDoc(ref(db, 'alice', 'drafts'), record());
    await updateDoc(ref(db, 'alice', 'drafts'), { ...record(2) });
    await denied(updateDoc(ref(db, 'alice', 'drafts'), { ...record(2) })); // not +1 again
    await denied(setDoc(ref(db, 'alice', 'drafts', 'not-a-uuid'), record()));
    await denied(getDoc(ref(bob(), 'alice', 'drafts')));
    await denied(setDoc(ref(bob(), 'alice', 'drafts', '00000000-0000-4000-8000-000000000002'), record()));
    await deleteDoc(ref(db, 'alice', 'drafts'));
  });

  it('other collections and the user document itself are denied', async () => {
    const db = alice();
    await denied(setDoc(ref(db, 'alice', 'notes'), record()));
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

describe('shared running session (users/{uid}/live/current)', () => {
  const live = (db: Firestore, uid = 'alice') => doc(db, 'users', uid, 'live', 'current');
  const SID = '00000000-0000-4000-8000-0000000000aa';
  const SID2 = '00000000-0000-4000-8000-0000000000bb';
  const future = () => new Date(Date.now() + 3_600_000);
  const past = () => new Date(Date.now() - 3_600_000);
  const lv = (seq: number, extra: Record<string, unknown> = {}) => ({
    sessionId: SID,
    payload: '{"id":"x"}',
    seq,
    deviceId: 'dev-1',
    deviceLabel: 'computer',
    domainAtSend: Date.now(),
    ended: false,
    expiresAt: future(),
    updatedAt: serverTimestamp(),
    ...extra,
  });

  it('the owner creates at seq 1 and reads; others and signed-out clients cannot', async () => {
    const db = alice();
    await denied(setDoc(live(db), lv(2)));
    await setDoc(live(db), lv(1));
    expect((await getDoc(live(db))).data()?.['seq']).toBe(1);
    await denied(getDoc(live(bob(), 'alice')));
    await denied(setDoc(live(bob(), 'alice'), lv(1)));
    await denied(getDoc(live(anonymous())));
    await denied(setDoc(live(unverified()), lv(1)));
    await denied(deleteDoc(live(bob(), 'alice')));
  });

  it('only the document "current" exists, with fixed fields, sizes and server time', async () => {
    const db = alice();
    await denied(setDoc(doc(db, 'users', 'alice', 'live', 'other'), lv(1)));
    await denied(setDoc(live(db), lv(1, { extra: true })));
    await denied(setDoc(live(db), lv(1, { deviceLabel: 'toaster' })));
    await denied(setDoc(live(db), lv(1, { sessionId: 'not-a-uuid' })));
    await denied(setDoc(live(db), lv(1, { payload: '' })));
    await denied(setDoc(live(db), lv(1, { payload: 'x'.repeat(300_001) })));
    await denied(setDoc(live(db), lv(1, { updatedAt: new Date(0) })));
    await denied(setDoc(live(db), lv(1, { expiresAt: 'tomorrow' })));
  });

  it('every update is exactly one step: an old or repeated write is refused', async () => {
    const db = alice();
    await setDoc(live(db), lv(1));
    await updateDoc(live(db), lv(2));
    await denied(updateDoc(live(db), lv(2))); // a device that was asleep still sends seq 2
    await denied(updateDoc(live(db), lv(4)));
    await updateDoc(live(db), lv(3, { deviceId: 'dev-2', deviceLabel: 'phone' }));
  });

  it('another session may take the slot only after the first one ended or expired', async () => {
    const db = alice();
    await setDoc(live(db), lv(1));
    await denied(updateDoc(live(db), lv(2, { sessionId: SID2 }))); // still running
    await updateDoc(live(db), lv(2, { ended: true }));
    await updateDoc(live(db), lv(3, { sessionId: SID2 })); // ended: slot is free
    await clearEmulator();
    await setDoc(live(db), lv(1, { expiresAt: past() }));
    await updateDoc(live(db), lv(2, { sessionId: SID2 })); // expired: slot is free
  });

  it('the owner can delete it', async () => {
    const db = alice();
    await setDoc(live(db), lv(1));
    await deleteDoc(live(db));
    expect((await getDoc(live(db))).exists()).toBe(false);
  });
});

describe('device records (users/{uid}/devices/{id})', () => {
  const dev = (db: Firestore, uid = 'alice', id = ID) => doc(db, 'users', uid, 'devices', id);
  it('the owner writes label and server time; shape is fixed; others are denied', async () => {
    const db = alice();
    await setDoc(dev(db), { label: 'phone', lastSeen: serverTimestamp() });
    expect((await getDoc(dev(db))).data()?.['label']).toBe('phone');
    await denied(setDoc(dev(db), { label: 'phone', lastSeen: new Date(0) }));
    await denied(setDoc(dev(db), { label: 'fridge', lastSeen: serverTimestamp() }));
    await denied(setDoc(dev(db), { label: 'phone', lastSeen: serverTimestamp(), extra: 1 }));
    await denied(setDoc(dev(db, 'alice', 'not-a-uuid'), { label: 'phone', lastSeen: serverTimestamp() }));
    await denied(getDoc(dev(bob(), 'alice')));
    await denied(setDoc(dev(bob(), 'alice'), { label: 'phone', lastSeen: serverTimestamp() }));
    await deleteDoc(dev(db));
  });
});

describe('synced preferences (users/{uid}/settings/prefs)', () => {
  const prefs = (db: Firestore, uid = 'alice', id = 'prefs') => doc(db, 'users', uid, 'settings', id);
  const body = (extra: Record<string, unknown> = {}) => ({ payload: '{"language":{"v":"it","at":5}}', deviceId: 'dev-1', updatedAt: serverTimestamp(), ...extra });
  it('the owner writes and reads one small document; only the name "prefs" exists', async () => {
    const db = alice();
    await setDoc(prefs(db), body());
    await setDoc(prefs(db), body({ payload: '{}' }));
    expect((await getDoc(prefs(db))).data()?.['deviceId']).toBe('dev-1');
    await denied(setDoc(prefs(db, 'alice', 'other'), body()));
    await deleteDoc(prefs(db));
  });
  it('shape, size and server time are enforced', async () => {
    const db = alice();
    await denied(setDoc(prefs(db), body({ extra: 1 })));
    await denied(setDoc(prefs(db), body({ payload: 'x'.repeat(4001) })));
    await denied(setDoc(prefs(db), body({ payload: 5 })));
    await denied(setDoc(prefs(db), body({ deviceId: '' })));
    await denied(setDoc(prefs(db), body({ updatedAt: new Date(0) })));
  });
  it('other users, signed-out clients and unverified emails are denied', async () => {
    await setDoc(prefs(alice()), body());
    await denied(getDoc(prefs(bob(), 'alice')));
    await denied(setDoc(prefs(bob(), 'alice'), body()));
    await denied(deleteDoc(prefs(bob(), 'alice')));
    await denied(getDoc(prefs(anonymous(), 'alice')));
    await denied(setDoc(prefs(unverified(), 'alice'), body()));
  });
});
