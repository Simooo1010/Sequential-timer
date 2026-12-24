import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, initializeFirestore, terminate, type Firestore } from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { firestoreRemote } from '../../src/sync/remote';
import { sequence, testId } from '../unit/support/fixtures';

// The Firestore adapter of sync against the emulator, with firestore.rules active.
const PROJECT = 'sequential-timer-3e8b8';
const apps: FirebaseApp[] = [];
const dbs: Firestore[] = [];

function client(uid: string, verified = true): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'fake-api-key' }, `remote-${uid}-${String(apps.length)}`);
  apps.push(app);
  const db = initializeFirestore(app, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080, { mockUserToken: { user_id: uid, email: `${uid}@example.test`, email_verified: verified } });
  dbs.push(db);
  return db;
}

beforeEach(async () => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(dbs.map((d) => terminate(d)));
  await Promise.all(apps.map((a) => deleteApp(a)));
});

describe('firestoreRemote', () => {
  it('creates, updates conditionally, lists changes and writes tombstones', async () => {
    const remote = await firestoreRemote(client('alice'), 'alice', 'device-a');
    const seq = sequence();
    expect(await remote.write('sequences', seq.id, seq, 0)).toEqual({ ok: true, revision: 1 });
    // A stale write is refused and returns the current document.
    const stale = await remote.write('sequences', seq.id, { ...seq, title: 'Stale' }, 0);
    expect(stale.ok).toBe(false);
    expect(!stale.ok && stale.current?.revision).toBe(1);
    expect(await remote.write('sequences', seq.id, { ...seq, title: 'New' }, 1)).toEqual({ ok: true, revision: 2 });
    const all = await remote.list('sequences', null);
    expect(all).toHaveLength(1);
    expect(JSON.parse(all[0]?.payload ?? '{}')).toMatchObject({ title: 'New' });
    const since = all[0]?.updatedAt ?? 0;
    expect(since).toBeGreaterThan(0);
    expect(await remote.list('sequences', since + 10 * 60_000)).toEqual([]);
    expect(await remote.write('sequences', seq.id, null, 2)).toEqual({ ok: true, revision: 3 });
    expect((await remote.list('sequences', null))[0]).toMatchObject({ deleted: true, payload: '' });
  });

  it('deleteAll removes every record of the account only', async () => {
    const alice = await firestoreRemote(client('alice'), 'alice', 'a');
    const bob = await firestoreRemote(client('bob'), 'bob', 'b');
    await alice.write('sequences', testId(1), sequence({ id: testId(1) }), 0);
    await alice.write('sequences', testId(2), sequence({ id: testId(2) }), 0);
    await bob.write('sequences', testId(3), sequence({ id: testId(3) }), 0);
    expect(await alice.deleteAll()).toBe(2);
    expect(await alice.list('sequences', null)).toEqual([]);
    expect(await bob.list('sequences', null)).toHaveLength(1);
  });

  it('an unverified account cannot sync', async () => {
    const remote = await firestoreRemote(client('carol', false), 'carol', 'c');
    await expect(remote.list('sequences', null)).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('only the owner can read and write the sealed AI key, in the sealed format', async () => {
    const { doc, getDoc, setDoc, serverTimestamp } = await import('firebase/firestore');
    const alice = client('alice');
    const ref = doc(alice, 'users', 'alice', 'private', 'aiKey');
    await setDoc(ref, { sealed: 'v1.abc.def', updatedAt: serverTimestamp() });
    expect((await getDoc(ref)).data()?.sealed).toBe('v1.abc.def');
    await expect(setDoc(ref, { sealed: 'gsk_plain_key', updatedAt: serverTimestamp() })).rejects.toThrow();
    const bob = client('bob');
    await expect(getDoc(doc(bob, 'users', 'alice', 'private', 'aiKey'))).rejects.toThrow();
    await (await firestoreRemote(alice, 'alice', 'a')).deleteAll();
    expect((await getDoc(ref)).exists()).toBe(false);
  });
});
