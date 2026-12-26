import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { readConflicts, resolveConflict, runSync } from '../../src/sync/engine';
import { decide, hashRecord, parsePayload, resolutionsFor, type Collection, type RemoteDoc, type SyncRecord } from '../../src/sync/plan';
import { CURSOR_OVERLAP_MS, syncErrorCode, type RemoteStore } from '../../src/sync/remote';
import { endEarly, startSession } from '../../src/engine/session';
import { onLocalChange, openStorage, type NamespaceStore, type Storage } from '../../src/storage';
import type { Session } from '../../src/domain/schema';
import { idFactory, plan, sequence, testId } from './support/fixtures';
import { FakeClock, S, must } from './support/clock';

/** In-memory cloud with the same revision rules as firestore.rules. */
class FakeRemote implements RemoteStore {
  docs = new Map<string, RemoteDoc>();
  time = 1_000_000;
  writes = 0;
  failAfterWrite = false;
  key(c: Collection, id: string) {
    return `${c}/${id}`;
  }
  list(c: Collection, since: number | null): Promise<RemoteDoc[]> {
    const out = [...this.docs.entries()]
      .filter(([k, d]) => k.startsWith(`${c}/`) && (since === null || d.updatedAt > since - CURSOR_OVERLAP_MS))
      .map(([, d]) => ({ ...d }));
    return Promise.resolve(out);
  }
  write(c: Collection, id: string, record: SyncRecord | null, expectedRev: number): ReturnType<RemoteStore['write']> {
    const current = this.docs.get(this.key(c, id));
    if ((current?.revision ?? 0) !== expectedRev) return Promise.resolve({ ok: false as const, current: current ? { ...current } : null });
    this.time += CURSOR_OVERLAP_MS * 2; // later writes are clearly after the cursor
    const revision = expectedRev + 1;
    this.docs.set(this.key(c, id), { id, revision, deleted: record === null, payload: record ? JSON.stringify(record) : '', updatedAt: this.time });
    this.writes++;
    if (this.failAfterWrite) return Promise.reject(Object.assign(new Error('lost reply'), { code: 'unavailable' }));
    return Promise.resolve({ ok: true as const, revision });
  }
  watch() {
    return () => undefined;
  }
  deleteAll() {
    const n = this.docs.size;
    this.docs.clear();
    return Promise.resolve(n);
  }
  /** Simulate another device's direct write. */
  put(c: Collection, record: SyncRecord | null, id: string) {
    const current = this.docs.get(this.key(c, id));
    this.time += CURSOR_OVERLAP_MS * 2;
    this.docs.set(this.key(c, id), {
      id,
      revision: (current?.revision ?? 0) + 1,
      deleted: record === null,
      payload: record ? JSON.stringify(record) : '',
      updatedAt: this.time,
    });
  }
}

const opened: Storage[] = [];
let n = 0;
afterEach(() => {
  for (const s of opened.splice(0)) s.close();
});
async function device(): Promise<NamespaceStore> {
  const storage = await openStorage(`sync-db-${String(++n)}`);
  opened.push(storage);
  return storage.namespace('account:user1');
}

function finished(k: number): Session {
  const clock = new FakeClock(1_700_000_000_000 + k * 1_000_000);
  const s = must(startSession(plan([60]), { sequenceId: null, deviceId: 'd' }, clock.ctx));
  return { ...must(endEarly(s, clock.tick(5 * S).ctx)), id: testId(6000 + k) };
}

describe('decide', () => {
  const seq = sequence();
  const meta = { rev: 1, hash: hashRecord(seq), deleted: false };
  const doc = (rev: number, record: SyncRecord | null = seq): RemoteDoc => ({
    id: seq.id,
    revision: rev,
    deleted: record === null,
    payload: record ? JSON.stringify(record) : '',
    updatedAt: 1,
  });

  it('does nothing when neither side changed', () => {
    expect(decide('sequences', seq, meta, undefined)).toBeNull();
    expect(decide('sequences', seq, meta, doc(1))).toBeNull();
  });
  it('uploads a new or changed local record, and a tombstone for a local delete', () => {
    expect(decide('sequences', seq, undefined, undefined)).toEqual({ type: 'upload', record: seq, expectedRev: 0 });
    const edited = { ...seq, title: 'Edited' };
    expect(decide('sequences', edited, meta, undefined)).toEqual({ type: 'upload', record: edited, expectedRev: 1 });
    expect(decide('sequences', undefined, meta, undefined)).toEqual({ type: 'upload', record: null, expectedRev: 1 });
  });
  it('applies a cloud change when the local record did not change', () => {
    const edited = { ...seq, title: 'Edited' };
    expect(decide('sequences', seq, meta, doc(2, edited))).toMatchObject({ type: 'apply', record: edited, meta: { rev: 2 } });
    expect(decide('sequences', seq, meta, doc(2, null))).toMatchObject({ type: 'apply', record: null, meta: { deleted: true } });
  });
  it('keeps both versions when both changed', () => {
    const mine = { ...seq, title: 'Mine' };
    const theirs = { ...seq, title: 'Theirs' };
    expect(decide('sequences', mine, meta, doc(2, theirs))).toEqual({ type: 'conflict', local: mine, remote: theirs, remoteRevision: 2 });
    expect(decide('sequences', mine, meta, doc(2, null))).toEqual({ type: 'conflict', local: mine, remote: null, remoteRevision: 2 });
    expect(decide('sequences', undefined, meta, doc(2, theirs))).toEqual({ type: 'conflict', local: null, remote: theirs, remoteRevision: 2 });
  });
  it('needs no choice when both sides made the same change', () => {
    const same = { ...seq, title: 'Same' };
    expect(decide('sequences', same, meta, doc(2, same))).toMatchObject({ type: 'meta' });
    expect(decide('sequences', undefined, meta, doc(2, null))).toMatchObject({ type: 'meta' });
  });
  it('ignores a damaged cloud document', () => {
    expect(decide('sequences', seq, meta, { ...doc(2), payload: '{bad' })).toEqual({ type: 'invalid-remote' });
  });
  it('reads payloads as untrusted data', () => {
    expect(parsePayload('sequences', seq.id, JSON.stringify(seq))).toEqual(seq);
    expect(parsePayload('sequences', testId(1), JSON.stringify(seq))).toBeNull(); // ID mismatch
    expect(parsePayload('sessions', testId(1), JSON.stringify(seq))).toBeNull();
    const active = must(startSession(plan([60]), { sequenceId: null, deviceId: 'd' }, new FakeClock().ctx));
    expect(parsePayload('sessions', active.id, JSON.stringify(active))).toBeNull(); // only finished history
  });
});

describe('runSync between two devices', () => {
  it('sends a new sequence and history to the other device; a second pass does nothing', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.sequences.put(sequence());
    await a.applySync({ putSequences: [], deleteSequences: [], putSessions: [finished(1)], deleteSessions: [], meta: [] });
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 2, downloaded: 0 });
    expect(await runSync(b, remote)).toMatchObject({ uploaded: 0, downloaded: 2 });
    expect(await b.sequences.get(sequence().id)).toEqual(sequence());
    expect((await b.sessions.history()).items).toHaveLength(1);
    const writes = remote.writes;
    expect(await runSync(a, remote)).toEqual({ uploaded: 0, downloaded: 0, conflicts: 0, invalidRemote: 0, damagedLocal: 0, changedDuringPass: 0, failed: 0 });
    expect(await runSync(b, remote)).toEqual({ uploaded: 0, downloaded: 0, conflicts: 0, invalidRemote: 0, damagedLocal: 0, changedDuringPass: 0, failed: 0 });
    expect(remote.writes).toBe(writes);
  });

  it('sends edits and deletions', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await runSync(b, remote);
    await a.sequences.put(sequence({ title: 'Renamed', revision: 1 }));
    await runSync(a, remote);
    await runSync(b, remote);
    expect((await b.sequences.get(sequence().id))?.title).toBe('Renamed');
    await b.sequences.delete(sequence().id);
    await runSync(b, remote);
    expect(remote.docs.get(`sequences/${sequence().id}`)).toMatchObject({ deleted: true, payload: '', revision: 3 });
    await runSync(a, remote);
    expect(await a.sequences.get(sequence().id)).toBeNull();
    // The tombstone stays: a stale device cannot bring the record back silently.
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 0, downloaded: 0 });
  });

  it('keeps both versions of a concurrent edit until the user chooses', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await runSync(b, remote);
    await a.sequences.put(sequence({ title: 'From A' }));
    await b.sequences.put(sequence({ title: 'From B' }));
    await runSync(a, remote);
    expect(await runSync(b, remote)).toMatchObject({ conflicts: 1, uploaded: 0 });
    // Nothing was overwritten on either side.
    expect((await b.sequences.get(sequence().id))?.title).toBe('From B');
    expect(JSON.parse(remote.docs.get(`sequences/${sequence().id}`)?.payload ?? '{}')).toMatchObject({ title: 'From A' });
    const [conflict] = await readConflicts(b);
    expect(conflict).toMatchObject({ local: { title: 'From B' }, remote: { title: 'From A' } });
    if (!conflict) throw new Error('no conflict');
    expect(resolutionsFor(conflict)).toEqual(['keep-local', 'keep-remote', 'keep-both']);
    // While open, later passes leave it alone.
    expect(await runSync(b, remote)).toMatchObject({ uploaded: 0, conflicts: 0 });

    expect(await resolveConflict(b, remote, conflict, 'keep-both', idFactory(7700))).toBe('resolved');
    expect(await readConflicts(b)).toEqual([]);
    const titles = (await b.sequences.list()).items.map((s) => s.title).sort();
    expect(titles).toEqual(['From A', 'From B']);
    await runSync(b, remote); // uploads the copy
    await runSync(a, remote);
    expect((await a.sequences.list()).items.map((s) => s.title).sort()).toEqual(['From A', 'From B']);
  });

  it('keep this device’s version overwrites the cloud only after the choice', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await runSync(b, remote);
    await a.sequences.put(sequence({ title: 'A' }));
    await b.sequences.put(sequence({ title: 'B' }));
    await runSync(a, remote);
    await runSync(b, remote);
    const [conflict] = await readConflicts(b);
    if (!conflict) throw new Error('no conflict');
    expect(await resolveConflict(b, remote, conflict, 'keep-local', idFactory(7800))).toBe('resolved');
    await runSync(a, remote);
    expect((await a.sequences.get(sequence().id))?.title).toBe('B');
  });

  it('an edit against a deletion is a conflict; keeping the other version deletes here', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await runSync(b, remote);
    await a.sequences.delete(sequence().id);
    await b.sequences.put(sequence({ title: 'Still needed' }));
    await runSync(a, remote);
    await runSync(b, remote);
    const [conflict] = await readConflicts(b);
    expect(conflict).toMatchObject({ local: { title: 'Still needed' }, remote: null });
    if (!conflict) throw new Error('no conflict');
    expect(resolutionsFor(conflict)).toEqual(['keep-local', 'keep-remote']);
    await resolveConflict(b, remote, conflict, 'keep-remote', idFactory(7900));
    expect(await b.sequences.get(sequence().id)).toBeNull();
  });

  it('a conflict follows newer cloud versions while it is open', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await a.sequences.put(sequence({ title: 'Mine' }));
    remote.put('sequences', sequence({ title: 'Theirs 1' }), sequence().id);
    await runSync(a, remote);
    remote.put('sequences', sequence({ title: 'Theirs 2' }), sequence().id);
    await runSync(a, remote);
    const [conflict] = await readConflicts(a);
    expect(conflict).toMatchObject({ remote: { title: 'Theirs 2' }, remoteRevision: 3 });
    if (!conflict) throw new Error('no conflict');
    await resolveConflict(a, remote, conflict, 'keep-remote', idFactory(1));
    expect((await a.sequences.get(sequence().id))?.title).toBe('Theirs 2');
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 0, downloaded: 0, conflicts: 0 });
  });

  it('retries an interrupted upload without duplicates', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence());
    remote.failAfterWrite = true;
    await expect(runSync(a, remote)).rejects.toMatchObject({ code: 'unavailable' });
    remote.failAfterWrite = false;
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 0, conflicts: 0 });
    expect(remote.docs.size).toBe(1);
    expect(remote.docs.get(`sequences/${sequence().id}`)?.revision).toBe(1);
  });

  it('ignores damaged cloud documents and reports them', async () => {
    const remote = new FakeRemote();
    const a = await device();
    remote.docs.set(`sequences/${testId(1)}`, { id: testId(1), revision: 1, deleted: false, payload: '<script>', updatedAt: 5 });
    expect(await runSync(a, remote)).toMatchObject({ invalidRemote: 1, downloaded: 0 });
    expect((await a.sequences.list()).items).toEqual([]);
  });

  it('never syncs the active session', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const active = must(startSession(plan([60]), { sequenceId: null, deviceId: 'd' }, new FakeClock().ctx));
    await a.sessions.start(active);
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 0 });
    expect(remote.docs.size).toBe(0);
  });
});

describe('syncErrorCode', () => {
  it('maps Firestore codes', () => {
    expect(syncErrorCode({ code: 'unavailable' })).toBe('offline');
    expect(syncErrorCode({ code: 'permission-denied' })).toBe('not-verified');
    expect(syncErrorCode({ code: 'resource-exhausted' })).toBe('quota');
    expect(syncErrorCode(new Error('x'))).toBe('other');
  });
});
describe('account deletion', () => {
  async function setup() {
    const storage = await openStorage(`delete-db-${String(++n)}`);
    opened.push(storage);
    const account = storage.namespace('account:user1');
    await account.sequences.put(sequence());
    await account.applySync({ putSequences: [], deleteSequences: [], putSessions: [finished(1)], deleteSessions: [], meta: [{ subkey: 'cursor', data: 5 }] });
    await account.drafts.put({ schemaVersion: 1, id: testId(50), sequenceId: null, title: '', activities: [], transitionMode: 'manual', updatedAt: 1 });
    return { storage, account };
  }

  it('deletes cloud data, moves kept data to guest, clears the account, then deletes the identity', async () => {
    const { runAccountDeletion } = await import('../../src/account/deleteAccount');
    const { storage, account } = await setup();
    const remote = new FakeRemote();
    remote.put('sequences', sequence(), sequence().id);
    const order: string[] = [];
    const result = await runAccountDeletion(
      {
        storage,
        uid: 'user1',
        keepLocalData: true,
        deleteCloud: () => remote.deleteAll(),
        deleteIdentity: () => {
          order.push('identity');
          return Promise.resolve();
        },
        newId: idFactory(9500),
      },
      (step) => order.push(step),
    );
    expect(result).toEqual({ ok: true });
    expect(order).toEqual(['prepare', 'cloud', 'device', 'identity', 'identity']);
    expect(remote.docs.size).toBe(0);
    expect((await account.sequences.list()).items).toEqual([]);
    expect((await account.sessions.listAll()).items).toEqual([]);
    expect((await account.drafts.list()).items).toEqual([]);
    expect(await account.readSyncMeta('')).toEqual([]);
    const guest = storage.namespace('guest');
    expect((await guest.sequences.list()).items).toEqual([sequence()]);
    expect((await guest.sessions.history()).items).toHaveLength(1);
  });

  it('removes local data when not kept, and stops before the identity when a step fails', async () => {
    const { runAccountDeletion } = await import('../../src/account/deleteAccount');
    const { storage, account } = await setup();
    let identityDeleted = false;
    const failing = await runAccountDeletion({
      storage,
      uid: 'user1',
      keepLocalData: false,
      deleteCloud: () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })),
      deleteIdentity: () => {
        identityDeleted = true;
        return Promise.resolve();
      },
      newId: idFactory(9600),
    });
    expect(failing).toMatchObject({ ok: false, failedStep: 'cloud' });
    expect(identityDeleted).toBe(false);
    expect((await account.sequences.list()).items).toHaveLength(1); // nothing removed yet
    const retry = await runAccountDeletion({
      storage,
      uid: 'user1',
      keepLocalData: false,
      deleteCloud: () => Promise.resolve(0),
      deleteIdentity: () => {
        identityDeleted = true;
        return Promise.resolve();
      },
      newId: idFactory(9600),
    });
    expect(retry).toEqual({ ok: true });
    expect(identityDeleted).toBe(true);
    expect((await account.sequences.list()).items).toEqual([]);
    expect((await storage.namespace('guest').sequences.list()).items).toEqual([]);
  });

  it('refuses to clear an account that has the active session', async () => {
    const { storage, account } = await setup();
    await account.sessions.start(must(startSession(plan([60]), { sequenceId: null, deviceId: 'd' }, new FakeClock().ctx)));
    await expect(storage.namespace('account:user1').deleteAll()).rejects.toMatchObject({ code: 'session-is-active' });
  });
});


describe('review fixes for #37 (account deletion)', () => {
  it('with "keep" on, records that exist only in the cloud reach this device before the cloud is emptied', async () => {
    const { runAccountDeletion, bringDeviceUpToDate } = await import('../../src/account/deleteAccount');
    const storage = await openStorage(`delete-db-${String(++n)}`);
    opened.push(storage);
    const account = storage.namespace('account:user1');
    const remote = new FakeRemote();
    // Made on another device, never pulled here.
    remote.put('sequences', sequence({ title: 'Only in the cloud' }), sequence().id);
    const result = await runAccountDeletion({
      storage,
      uid: 'user1',
      keepLocalData: true,
      prepare: () => bringDeviceUpToDate(account, remote),
      deleteCloud: () => remote.deleteAll(),
      deleteIdentity: () => Promise.resolve(),
      newId: idFactory(9700),
    });
    expect(result).toEqual({ ok: true });
    expect((await storage.namespace('guest').sequences.list()).items.map((s) => s.title)).toEqual(['Only in the cloud']);
  });

  it('an open conflict stops the deletion before the cloud is touched', async () => {
    const { runAccountDeletion, bringDeviceUpToDate } = await import('../../src/account/deleteAccount');
    const storage = await openStorage(`delete-db-${String(++n)}`);
    opened.push(storage);
    const account = storage.namespace('account:user1');
    const remote = new FakeRemote();
    await account.sequences.put(sequence());
    await runSync(account, remote);
    await account.sequences.put(sequence({ title: 'Mine' }));
    remote.put('sequences', sequence({ title: 'Theirs' }), sequence().id);
    let cloudDeleted = false;
    const result = await runAccountDeletion({
      storage,
      uid: 'user1',
      keepLocalData: true,
      prepare: () => bringDeviceUpToDate(account, remote),
      deleteCloud: () => {
        cloudDeleted = true;
        return Promise.resolve();
      },
      deleteIdentity: () => Promise.resolve(),
      newId: idFactory(9800),
    });
    expect(result).toMatchObject({ ok: false, failedStep: 'prepare', error: { code: 'open-conflicts', count: 1 } });
    expect(cloudDeleted).toBe(false);
  });

  it('pausing sync waits for the running pass and blocks new ones until resumed', async () => {
    const { SyncGate } = await import('../../src/sync/gate');
    const gate = new SyncGate();
    let release: () => void = () => undefined;
    const order: string[] = [];
    const running = gate.run(
      () =>
        new Promise<void>((resolve) => {
          release = () => {
            order.push('pass done');
            resolve();
          };
        }),
    );
    const paused = gate.pause().then((resume) => {
      order.push('paused');
      return resume;
    });
    release();
    await running;
    const resume = await paused;
    expect(order).toEqual(['pass done', 'paused']);
    expect(await gate.run(() => Promise.resolve('ran'))).toBeNull(); // blocked while paused
    resume();
    expect(await gate.run(() => Promise.resolve('ran'))).toBe('ran');
  });
});

describe('review fixes for #36 (data safety)', () => {
  /** Overwrite a stored sequence with a value that no longer passes the schema (simulated damage). */
  async function damageSequence(dbName: string, id: string): Promise<void> {
    const { openDB } = await import('idb');
    const raw = await openDB(dbName);
    await raw.put('sequences', { namespace: 'account:user1', id, value: { broken: true } });
    raw.close();
  }

  it('a damaged local record is never uploaded as a deletion', async () => {
    const remote = new FakeRemote();
    const name = `sync-db-damaged-${String(++n)}`;
    const storage = await openStorage(name);
    opened.push(storage);
    const a = storage.namespace('account:user1');
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await damageSequence(name, sequence().id);
    const summary = await runSync(a, remote);
    expect(remote.docs.get(`sequences/${sequence().id}`)).toMatchObject({ deleted: false, revision: 1 });
    expect(summary).toMatchObject({ uploaded: 0, damagedLocal: 1 });
  });

  it('a local edit made while a pass waits on the network is not overwritten', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    // Another device changes the record in the cloud.
    remote.put('sequences', sequence({ title: 'From the cloud' }), sequence().id);
    // While this device's pass waits on the network, the user edits the record here.
    const list = remote.list.bind(remote);
    let edited = false;
    remote.list = async (c, since) => {
      const docs = await list(c, since);
      if (c === 'sequences' && !edited) {
        edited = true;
        await a.sequences.put(sequence({ title: 'Edited during the pass' }));
      }
      return docs;
    };
    await runSync(a, remote);
    expect((await a.sequences.get(sequence().id))?.title).toBe('Edited during the pass');
    // The next pass sees both changes and keeps both versions.
    remote.list = list;
    expect(await runSync(a, remote)).toMatchObject({ conflicts: 1 });
  });

  it('resolving a conflict uses the current local record, not the snapshot', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await a.sequences.put(sequence({ title: 'Mine' }));
    remote.put('sequences', sequence({ title: 'Theirs' }), sequence().id);
    await runSync(a, remote);
    const [conflict] = await readConflicts(a);
    if (!conflict) throw new Error('no conflict');
    // The user edits the record again after the conflict appeared.
    await a.sequences.put(sequence({ title: 'Mine, edited later' }));
    expect(await resolveConflict(a, remote, conflict, 'keep-remote', idFactory(1))).toBe('local-changed');
    expect((await a.sequences.get(sequence().id))?.title).toBe('Mine, edited later');
    const [updated] = await readConflicts(a);
    expect(updated?.local).toMatchObject({ title: 'Mine, edited later' });
  });
});

describe('review nits for #36', () => {
  it('one refused upload does not stop the rest of the pass', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence({ id: testId(1) }));
    await a.sequences.put(sequence({ id: testId(2) }));
    const write = remote.write.bind(remote);
    remote.write = (c, id, record, rev) =>
      id === testId(1) ? Promise.reject(Object.assign(new Error('too big'), { code: 'invalid-argument' })) : write(c, id, record, rev);
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 1, failed: 1 });
    expect(remote.docs.has(`sequences/${testId(2)}`)).toBe(true);
  });

  it('going offline stops the pass', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence());
    remote.write = () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await expect(runSync(a, remote)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('a reached daily quota stops after one failed call, keeps local data, and catches up later', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence({ id: testId(1) }));
    await a.sequences.put(sequence({ id: testId(2) }));
    const write = remote.write.bind(remote);
    let calls = 0;
    remote.write = () => {
      calls++;
      return Promise.reject(Object.assign(new Error('quota'), { code: 'resource-exhausted' }));
    };
    await expect(runSync(a, remote)).rejects.toMatchObject({ code: 'resource-exhausted' });
    expect(calls).toBe(1);
    expect((await a.sequences.get(testId(1)))?.id).toBe(testId(1));
    expect((await a.sequences.get(testId(2)))?.id).toBe(testId(2));
    // The next day the limit is renewed: everything is uploaded, nothing lost.
    remote.write = write;
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 2, failed: 0 });
  });

  it('an edited finished session raises the local-change signal and is uploaded again', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const session = finished(1);
    await a.applySync({ putSequences: [], deleteSequences: [], putSessions: [session], deleteSessions: [], meta: [] });
    await runSync(a, remote);
    let signals = 0;
    const off = onLocalChange(() => {
      signals++;
    });
    const edited: Session = { ...session, note: 'Felt good' };
    await a.sessions.replaceFinished(edited);
    off();
    expect(signals).toBe(1);
    expect(await runSync(a, remote)).toMatchObject({ uploaded: 1, failed: 0 });
    const doc = remote.docs.get(`sessions/${session.id}`);
    expect(doc?.revision).toBe(2);
    expect(JSON.parse(doc?.payload ?? '{}')).toMatchObject({ note: 'Felt good' });
  });

  it('the cursor never passes a damaged cloud document, so it is read again', async () => {
    const remote = new FakeRemote();
    const a = await device();
    remote.docs.set(`sequences/${testId(1)}`, { id: testId(1), revision: 1, deleted: false, payload: '{bad', updatedAt: 10_000_000 });
    remote.put('sequences', sequence({ id: testId(2) }), testId(2));
    await runSync(a, remote);
    const seen: (number | null)[] = [];
    const list = remote.list.bind(remote);
    remote.list = (c, since) => {
      seen.push(since);
      return list(c, since);
    };
    expect(await runSync(a, remote)).toMatchObject({ invalidRemote: 1 });
    expect(seen[0]).toBe(10_000_000 - 1);
  });

  it('a damaged cloud version during keep-this-device keeps the previous readable version', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.sequences.put(sequence());
    await runSync(a, remote);
    await a.sequences.put(sequence({ title: 'Mine' }));
    remote.put('sequences', sequence({ title: 'Theirs' }), sequence().id);
    await runSync(a, remote);
    const [conflict] = await readConflicts(a);
    if (!conflict) throw new Error('no conflict');
    remote.docs.set(`sequences/${sequence().id}`, { id: sequence().id, revision: 9, deleted: false, payload: '{bad', updatedAt: 1 });
    expect(await resolveConflict(a, remote, conflict, 'keep-local', idFactory(1))).toBe('remote-changed');
    const [updated] = await readConflicts(a);
    expect(updated).toMatchObject({ remote: { title: 'Theirs' }, remoteRevision: 9 });
  });
});
