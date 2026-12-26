import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GUEST,
  StorageError,
  accountNamespace,
  commitResult,
  isNamespace,
  openStorage,
  startAndStore,
  type Storage,
} from '../../src/storage';
import { advance, endEarly, pause, resume, skip, startSession } from '../../src/engine/session';
import { emptyDraft } from '../../src/domain/validation';
import type { Session } from '../../src/domain/schema';
import { plan, sequence, testId } from './support/fixtures';
import { FakeClock, S, must } from './support/clock';

// Node tests use fake-indexeddb (an in-memory IndexedDB). A real-browser run
// is in tests/browser/storage.spec.ts (Chromium only).

let dbCounter = 0;
const opened: Storage[] = [];

async function fresh(): Promise<{ storage: Storage; name: string }> {
  const name = `test-db-${String(++dbCounter)}`;
  const storage = await openStorage(name);
  opened.push(storage);
  return { storage, name };
}

afterEach(() => {
  for (const s of opened.splice(0)) s.close();
});

function newSession(clock: FakeClock, durations = [60, 30]): Session {
  return must(startSession(plan(durations, 'automatic'), { sequenceId: null, deviceId: 'dev' }, clock.ctx));
}

async function expectStorageError(p: Promise<unknown>, code: string): Promise<void> {
  await expect(p).rejects.toBeInstanceOf(StorageError);
  await expect(p).rejects.toMatchObject({ code });
}

describe('namespaces', () => {
  it('accepts guest and safe account IDs only', () => {
    expect(isNamespace('guest')).toBe(true);
    expect(accountNamespace('abc_123-X')).toBe('account:abc_123-X');
    expect(() => accountNamespace('a/b')).toThrow();
    expect(() => accountNamespace('')).toThrow();
    expect(isNamespace('account:')).toBe(false);
    expect(isNamespace('admin')).toBe(false);
  });

  it('keeps guest and account data apart', async () => {
    const { storage } = await fresh();
    const guest = storage.namespace(GUEST);
    const account = storage.namespace(accountNamespace('user1'));
    await guest.sequences.put(sequence());
    expect(await account.sequences.get(sequence().id)).toBeNull();
    expect((await account.sequences.list()).items).toEqual([]);
    await account.sequences.put(sequence({ title: 'Account copy' }));
    expect((await guest.sequences.get(sequence().id))?.title).toBe('Morning focus');
    expect((await account.sequences.get(sequence().id))?.title).toBe('Account copy');
  });

  it('rejects an invalid namespace', async () => {
    const { storage } = await fresh();
    expect(() => storage.namespace('evil' as never)).toThrow(StorageError);
  });
});

describe('sequences and drafts', () => {
  it('saves, reads, lists and deletes sequences', async () => {
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sequences;
    await repo.put(sequence());
    await repo.put(sequence({ id: testId(901), title: 'Second' }));
    expect((await repo.list()).items.map((s) => s.title).sort()).toEqual(['Morning focus', 'Second']);
    await repo.delete(sequence().id);
    expect(await repo.get(sequence().id)).toBeNull();
  });

  it('refuses to write an invalid record and leaves storage unchanged', async () => {
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sequences;
    await expectStorageError(repo.put(sequence({ activities: [] })), 'invalid-record');
    expect((await repo.list()).items).toEqual([]);
  });

  it('lists a damaged stored record separately instead of failing or deleting it', async () => {
    const { storage, name } = await fresh();
    const repo = storage.namespace(GUEST).sequences;
    await repo.put(sequence());
    const raw = await openDB(name);
    await raw.put('sequences', { namespace: 'guest', id: 'broken', value: { title: 42 } });
    raw.close();
    const list = await repo.list();
    expect(list.items).toHaveLength(1);
    expect(list.invalidIds).toEqual(['broken']);
    await expectStorageError(repo.get('broken'), 'invalid-record');
  });

  it('autosaves an incomplete draft and reads it back after reopening', async () => {
    const { storage, name } = await fresh();
    const draft = {
      ...emptyDraft(testId(1), 10),
      title: 'Half done',
      activities: [{ id: testId(2), name: '', kind: 'work' as const, durationSeconds: 0 }],
    };
    await storage.namespace(GUEST).drafts.put(draft);
    storage.close();
    const reopened = await openStorage(name);
    opened.push(reopened);
    expect(await reopened.namespace(GUEST).drafts.get(testId(1))).toEqual(draft);
  });
});

describe('sessions', () => {
  it('stores the active session and commits each transition', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const s = newSession(clock);
    const v0 = await repo.start(s);
    expect(v0.rev).toBe(0);
    expect(await storage.activeSessionPointer()).toEqual({ namespace: 'guest', sessionId: s.id });
    const v1 = await repo.commit(must(pause(s, clock.tick(10 * S).ctx)), v0);
    expect(v1.rev).toBe(1);
    expect(await repo.getActive()).toEqual(v1);
  });

  it('rejects a write computed from an old state (two tabs: A pauses, B skips from the old copy)', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const v0 = await repo.start(newSession(clock));
    const tabA = must(pause(v0.session, clock.tick(10 * S).ctx));
    const tabB = must(skip(v0.session, clock.tick(10 * S).ctx)); // newer updatedAt, but based on v0
    await repo.commit(tabA, v0);
    await expectStorageError(repo.commit(tabB, v0), 'stale-session');
    const stored = await repo.getActive();
    expect(stored?.session.state).toBe('paused');
    expect(stored?.session.visits[0]?.elapsedMs).toBe(10 * S);
  });

  it('allows one active session per installation, across namespaces', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    await storage.namespace(GUEST).sessions.start(newSession(clock));
    await expectStorageError(storage.namespace(GUEST).sessions.start(newSession(clock)), 'active-session-exists');
    await expectStorageError(
      storage.namespace(accountNamespace('u1')).sessions.start(newSession(clock)),
      'active-session-exists',
    );
    expect(await storage.namespace(accountNamespace('u1')).sessions.getActive()).toBeNull();
  });

  it('a finished session clears the active pointer in the same transaction and moves to history', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const first = newSession(clock);
    const v0 = await repo.start(first);
    const done = advance(first, clock.tick(90 * S).ctx);
    expect(done.state).toBe('completed');
    await repo.commit(done, v0);
    expect(await storage.activeSessionPointer()).toBeNull();
    expect(await repo.getActive()).toBeNull();

    const second = newSession(clock);
    const w0 = await repo.start(second);
    await repo.commit(must(endEarly(second, clock.tick(5 * S).ctx)), w0);
    const history = await repo.history();
    expect(history.items.map((h) => [h.id, h.state])).toEqual([
      [second.id, 'ended-early'],
      [first.id, 'completed'],
    ]);
  });

  it('rejects foreign and ended writes without changing stored data', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const v0 = await repo.start(newSession(clock));
    const v1 = await repo.commit(must(pause(v0.session, clock.tick(10 * S).ctx)), v0);
    // A session that is not the active one cannot be committed.
    const other = newSession(clock);
    await expectStorageError(repo.commit(other, { session: other, rev: 0 }), 'not-active-session');
    // Another namespace cannot write the active session.
    await expectStorageError(
      storage.namespace(accountNamespace('u1')).sessions.commit(v1.session, v1),
      'not-active-session',
    );
    // After the end, no further write is accepted.
    const ended = await repo.commit(must(endEarly(v1.session, clock.tick(S).ctx)), v1);
    await expectStorageError(repo.commit(v1.session, ended), 'not-active-session');
    expect((await repo.get(v0.session.id))?.state).toBe('ended-early');
  });

  it('refuses to start an ended session or to delete the active one', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const s = newSession(clock);
    await expectStorageError(repo.start(must(endEarly(s, clock.ctx))), 'not-active-session');
    const v0 = await repo.start(s);
    await expectStorageError(repo.delete(s.id), 'session-is-active');
    await repo.commit(must(endEarly(s, clock.tick(S).ctx)), v0);
    await repo.delete(s.id);
    expect(await repo.get(s.id)).toBeNull();
  });

  it('replaces a finished session with an edited one, never the active one', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const s = newSession(clock);
    const v0 = await repo.start(s);
    await expectStorageError(repo.replaceFinished(s), 'not-active-session');
    const ended = must(endEarly(s, clock.tick(S).ctx));
    await repo.commit(ended, v0);
    const edited = { ...ended, plan: { ...ended.plan, title: 'Edited' }, updatedAt: ended.updatedAt + 1 };
    await repo.replaceFinished(edited);
    expect((await repo.get(s.id))?.plan.title).toBe('Edited');
    expect((await repo.history()).items).toHaveLength(1);
  });

  it('a new session can start when the pointer refers to a session that already ended', async () => {
    const clock = new FakeClock();
    const { storage, name } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const s = newSession(clock);
    await repo.start(s);
    // Simulate a pointer left behind (for example by an older version).
    const raw = await openDB(name);
    const record = (await raw.get('sessions', ['guest', s.id])) as { value: Session };
    record.value = must(endEarly(s, clock.tick(S).ctx));
    await raw.put('sessions', record);
    raw.close();
    await repo.start(newSession(clock));
    expect((await repo.getActive())?.session.id).not.toBe(s.id);
  });

  it('lists a damaged session record instead of making it unreachable', async () => {
    const clock = new FakeClock();
    const { storage, name } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const s = newSession(clock);
    await repo.start(s);
    const raw = await openDB(name);
    await raw.put('sessions', { namespace: 'guest', id: s.id, value: { broken: true }, rev: 0 });
    raw.close();
    await repo.start(newSession(clock)); // the damaged record does not block a new session
    const all = await repo.listAll();
    expect(all.invalidIds).toEqual([s.id]);
    expect(all.items).toHaveLength(1);
  });

  it('survives closing and reopening the database (app restart)', async () => {
    const clock = new FakeClock();
    const { storage, name } = await fresh();
    const s = must(pause(newSession(clock), clock.tick(3 * S).ctx));
    await storage.namespace(GUEST).sessions.start(s);
    storage.close();
    const reopened = await openStorage(name);
    opened.push(reopened);
    expect(await reopened.namespace(GUEST).sessions.getActive()).toEqual({ session: s, rev: 0 });
  });
});

describe('device ID', () => {
  it('is created once and stays the same', async () => {
    const { storage } = await fresh();
    let n = 0;
    const gen = () => testId(5000 + n++);
    const first = await storage.deviceId(gen);
    expect(await storage.deviceId(gen)).toBe(first);
    expect(n).toBe(1);
  });
});

describe('store first, then show', () => {
  it('returns the new stored session only after the commit, and rejects without changing storage on failure', async () => {
    const clock = new FakeClock();
    const { storage } = await fresh();
    const repo = storage.namespace(GUEST).sessions;
    const started = await startAndStore(repo, startSession(plan([60, 30]), { sequenceId: null, deviceId: 'd' }, clock.ctx));
    if (!started.ok) throw new Error('start failed');
    const paused = await commitResult(repo, started.stored, pause(started.stored.session, clock.tick(5 * S).ctx));
    if (!paused.ok) throw new Error('pause failed');
    expect(await repo.getActive()).toEqual(paused.stored);
    // A storage failure rejects; the stored (and shown) session stays the previous one.
    const failing = {
      start: () => Promise.reject(new Error('disk full')),
      commit: () => Promise.reject(new Error('disk full')),
    };
    await expect(commitResult(failing, paused.stored, resume(paused.stored.session, clock.ctx))).rejects.toThrow('disk full');
    expect((await repo.getActive())?.session.state).toBe('paused');
    // An engine error is returned as is and writes nothing.
    const engineError = await commitResult(failing, paused.stored, { ok: false, error: 'invalid-state' });
    expect(engineError).toEqual({ ok: false, error: 'invalid-state' });
  });
});

describe('last seen time (recovery reference)', () => {
  it('saves and reads the last seen time only for the matching namespace and session', async () => {
    const { storage } = await fresh();
    expect(await storage.lastSeen(GUEST, testId(1))).toBeNull();
    await storage.saveLastSeen(GUEST, testId(1), 1_700_000_000_000);
    expect(await storage.lastSeen(GUEST, testId(1))).toBe(1_700_000_000_000);
    expect(await storage.lastSeen(GUEST, testId(2))).toBeNull(); // another session
    expect(await storage.lastSeen(accountNamespace('abc'), testId(1))).toBeNull(); // another namespace
    await storage.saveLastSeen(GUEST, testId(1), 1_700_000_005_000);
    expect(await storage.lastSeen(GUEST, testId(1))).toBe(1_700_000_005_000);
  });

  it('rejects an invalid time', async () => {
    const { storage } = await fresh();
    await expect(storage.saveLastSeen(GUEST, testId(1), Number.NaN)).rejects.toBeInstanceOf(StorageError);
    await expect(storage.saveLastSeen(GUEST, testId(1), -1)).rejects.toBeInstanceOf(StorageError);
  });
});

describe('database upgrades from another tab', () => {
  it('closes this connection when a newer version is requested, so the upgrade is not blocked', async () => {
    const { name } = await fresh(); // keeps an open connection to the database
    const newer = await openDB(name, 2); // resolves only if the old connection closes
    expect(newer.version).toBe(2);
    newer.close();
  });
});
