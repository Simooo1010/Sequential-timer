import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  MAX_BACKUP_BYTES,
  backupFileName,
  canonicalJson,
  createBackup,
  parseBackup,
  planImport,
  serializeBackup,
  type Backup,
} from '../../src/backup/backup';
import { endEarly, startSession } from '../../src/engine/session';
import type { Session } from '../../src/domain/schema';
import { GUEST, StorageError, openStorage, type Storage } from '../../src/storage';
import { idFactory, plan, sequence, testId } from './support/fixtures';
import { FakeClock, S, must } from './support/clock';

function finishedSession(n: number, sequenceId: string | null = null): Session {
  const clock = new FakeClock(1_700_000_000_000 + n * 1_000_000);
  const started = must(startSession(plan([60, 30]), { sequenceId, deviceId: 'dev' }, clock.ctx));
  const ended = must(endEarly(started, clock.tick(10 * S).ctx));
  return { ...ended, id: testId(5000 + n) };
}

function activeSession(): Session {
  const clock = new FakeClock();
  return must(startSession(plan([60]), { sequenceId: null, deviceId: 'dev' }, clock.ctx));
}

function backupWith(seqs = [sequence()], history = [finishedSession(1)]): Backup {
  return createBackup(seqs, history, 1_700_000_000_000);
}

const noExisting = { sequences: [], sessions: [], invalidIds: new Set<string>() };

describe('createBackup and serializeBackup', () => {
  it('holds sequences and finished sessions only, and round-trips through parseBackup', () => {
    const backup = createBackup([sequence()], [finishedSession(1), activeSession()], 42);
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.version).toBe(1);
    expect(backup.history).toHaveLength(1);
    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed).toEqual({ ok: true, backup });
  });

  it('names the file with the local date', () => {
    expect(backupFileName(new Date(2026, 10, 3))).toBe('sequential-timer-backup-2026-11-03.json');
  });

  it('contains no draft, settings or credential fields', () => {
    const text = serializeBackup(backupWith());
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual(['exportedAt', 'format', 'history', 'sequences', 'version']);
  });
});

describe('parseBackup rejects bad files without partial results', () => {
  it('rejects files over 10 MiB before parsing', () => {
    expect(parseBackup('{}', MAX_BACKUP_BYTES + 1)).toMatchObject({ ok: false, error: 'too-large' });
    expect(parseBackup('x'.repeat(MAX_BACKUP_BYTES + 1))).toMatchObject({ ok: false, error: 'too-large' });
  });

  it('rejects text that is not JSON or not a backup', () => {
    expect(parseBackup('not json')).toMatchObject({ ok: false, error: 'not-json' });
    expect(parseBackup('[]')).toMatchObject({ ok: false, error: 'not-backup' });
    expect(parseBackup('{"format":"other"}')).toMatchObject({ ok: false, error: 'not-backup' });
    expect(parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: 1, sequences: {} }))).toMatchObject({
      ok: false,
      error: 'not-backup',
    });
  });

  it('rejects an unsupported version', () => {
    const text = JSON.stringify({ ...backupWith(), version: 2 });
    expect(parseBackup(text)).toMatchObject({ ok: false, error: 'unsupported-version' });
  });

  it('rejects the whole file when one record is invalid, and counts invalid records', () => {
    const bad = { ...sequence({ id: testId(901) }), title: '' };
    const text = JSON.stringify({ ...backupWith(), sequences: [sequence(), bad, { foo: 1 }] });
    expect(parseBackup(text)).toEqual({ ok: false, error: 'invalid-records', invalidCount: 2 });
  });

  it('rejects active sessions and repeated IDs inside the file', () => {
    const withActive = JSON.stringify({ ...backupWith(), history: [finishedSession(1), activeSession()] });
    expect(parseBackup(withActive)).toMatchObject({ ok: false, error: 'invalid-records', invalidCount: 1 });
    const repeated = JSON.stringify({ ...backupWith(), sequences: [sequence(), sequence()] });
    expect(parseBackup(repeated)).toMatchObject({ ok: false, error: 'invalid-records', invalidCount: 1 });
  });

  it('treats script-like text as plain data', () => {
    const seq = sequence({ title: '<img src=x onerror=alert(1)>' });
    const parsed = parseBackup(serializeBackup(backupWith([seq], [])));
    expect(parsed.ok && parsed.backup.sequences[0]?.title).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('planImport', () => {
  it('adds new records with their own IDs', () => {
    const plan = planImport(backupWith(), noExisting, idFactory(7000));
    expect(plan.sequences.map((s) => s.id)).toEqual([sequence().id]);
    expect(plan.sequenceCounts).toEqual({ added: 1, duplicates: 0, copies: 0 });
    expect(plan.sessionCounts).toEqual({ added: 1, duplicates: 0, copies: 0 });
  });

  it('skips duplicates: same ID and same content, whatever the key order', () => {
    const seq = sequence();
    const reordered = JSON.parse(canonicalJson(seq)) as typeof seq;
    const plan = planImport(backupWith([reordered], [finishedSession(1)]), {
      sequences: [seq],
      sessions: [finishedSession(1)],
      invalidIds: new Set(),
    }, idFactory(7000));
    expect(plan.sequences).toEqual([]);
    expect(plan.sessions).toEqual([]);
    expect(plan.sequenceCounts.duplicates).toBe(1);
    expect(plan.sessionCounts.duplicates).toBe(1);
  });

  it('adds a copy with a new ID when the content differs, and relinks its sessions', () => {
    const stored = sequence();
    const edited = sequence({ title: 'Edited elsewhere', revision: 3 });
    const linked = finishedSession(2, edited.id);
    const plan = planImport(backupWith([edited], [linked]), { sequences: [stored], sessions: [], invalidIds: new Set() }, idFactory(7000));
    expect(plan.sequenceCounts).toEqual({ added: 0, duplicates: 0, copies: 1 });
    expect(plan.copiedSequenceTitles).toEqual(['Edited elsewhere']);
    const copy = plan.sequences[0];
    expect(copy?.id).toBe(testId(7000));
    expect(copy?.title).toBe('Edited elsewhere');
    expect(plan.sessions[0]?.sequenceId).toBe(testId(7000));
  });

  it('never reuses the ID of a damaged stored record', () => {
    const plan = planImport(backupWith([sequence()], []), { sequences: [], sessions: [], invalidIds: new Set([sequence().id]) }, idFactory(7000));
    expect(plan.sequences[0]?.id).toBe(testId(7000));
    expect(plan.sequenceCounts.copies).toBe(1);
  });

  it('skips a new ID that is already taken', () => {
    const takenId = testId(7000);
    const plan = planImport(
      backupWith([sequence({ title: 'B' })], []),
      { sequences: [sequence(), sequence({ id: takenId })], sessions: [], invalidIds: new Set() },
      idFactory(7000),
    );
    expect(plan.sequences[0]?.id).toBe(testId(7001));
  });

  it('copies a session with the same ID but different content', () => {
    const stored = finishedSession(1);
    const other = { ...finishedSession(1), deviceId: 'other-device' };
    const plan = planImport(backupWith([], [other]), { sequences: [], sessions: [stored], invalidIds: new Set() }, idFactory(7000));
    expect(plan.sessionCounts.copies).toBe(1);
    expect(plan.sessions[0]?.id).toBe(testId(7000));
  });
});

describe('planImport review fixes (#33)', () => {
  it('importing the same conflicting file twice adds the copy only once', () => {
    const stored = sequence();
    const edited = sequence({ title: 'Edited elsewhere' });
    const first = planImport(backupWith([edited], []), { sequences: [stored], sessions: [], invalidIds: new Set() }, idFactory(7000));
    expect(first.sequenceCounts.copies).toBe(1);
    const copy = first.sequences[0];
    if (!copy) throw new Error('no copy');
    const second = planImport(backupWith([edited], []), { sequences: [stored, copy], sessions: [], invalidIds: new Set() }, idFactory(7100));
    expect(second.sequences).toEqual([]);
    expect(second.sequenceCounts).toEqual({ added: 0, duplicates: 1, copies: 0 });
  });

  it('drops a link to a sequence that exists neither in the file nor here', () => {
    const plan = planImport(backupWith([], [finishedSession(3, testId(4242))]), noExisting, idFactory(7000));
    expect(plan.sessions[0]?.sequenceId).toBeNull();
    const kept = planImport(backupWith([], [finishedSession(3, sequence().id)]), { ...noExisting, sequences: [sequence()] }, idFactory(7000));
    expect(kept.sessions[0]?.sequenceId).toBe(sequence().id);
  });
});

describe('planImport review fix (#37 nit 6)', () => {
  it('sessions linked to a conflicting sequence that is already here as a copy point to that copy', () => {
    const original = sequence(); // stored under the backup's ID, but different content
    const edited = sequence({ title: 'Edited elsewhere' });
    const earlierCopy = { ...edited, id: testId(77) }; // made by an earlier import of the same file
    const plan = planImport(
      backupWith([edited], [finishedSession(4, edited.id)]),
      { sequences: [original, earlierCopy], sessions: [], invalidIds: new Set() },
      idFactory(7000),
    );
    expect(plan.sequenceCounts.duplicates).toBe(1);
    expect(plan.sessions[0]?.sequenceId).toBe(testId(77));
  });
});

describe('NamespaceStore.addRecords (atomic import)', () => {
  const opened: Storage[] = [];
  let n = 0;
  afterEach(() => {
    for (const s of opened.splice(0)) s.close();
  });
  async function fresh(): Promise<Storage> {
    const storage = await openStorage(`backup-db-${String(++n)}`);
    opened.push(storage);
    return storage;
  }
  const importBackup = (storage: Storage, backup: Backup) =>
    storage.namespace(GUEST).addRecords((stored) => {
      const p = planImport(backup, stored, idFactory(8000));
      return { sequences: p.sequences, sessions: p.sessions, result: p };
    });

  it('adds sequences and history; importing the same file again adds nothing', async () => {
    const storage = await fresh();
    const store = storage.namespace(GUEST);
    const backup = backupWith();
    const first = await importBackup(storage, backup);
    expect(first.sequenceCounts.added).toBe(1);
    expect((await store.sequences.list()).items).toHaveLength(1);
    expect((await store.sessions.history()).items).toHaveLength(1);
    const second = await importBackup(storage, backup);
    expect(second.sequenceCounts.duplicates).toBe(1);
    expect(second.sessionCounts.duplicates).toBe(1);
    expect((await store.sequences.list()).items).toHaveLength(1);
  });

  it('keeps existing records unchanged and adds a copy for a conflicting record', async () => {
    const storage = await fresh();
    const store = storage.namespace(GUEST);
    await store.sequences.put(sequence());
    await importBackup(storage, backupWith([sequence({ title: 'Other' })], []));
    const titles = (await store.sequences.list()).items.map((s) => s.title).sort();
    expect(titles).toEqual(['Morning focus', 'Other']);
    expect(await store.sequences.get(sequence().id)).toMatchObject({ title: 'Morning focus' });
  });

  it('writes nothing when one record fails (all or nothing)', async () => {
    const storage = await fresh();
    const store = storage.namespace(GUEST);
    const p = store.addRecords(() => ({
      sequences: [sequence()],
      sessions: [activeSession()],
      result: null,
    }));
    await expect(p).rejects.toBeInstanceOf(StorageError);
    expect((await store.sequences.list()).items).toEqual([]);
  });

  it('refuses to replace a stored record with the same ID', async () => {
    const storage = await fresh();
    const store = storage.namespace(GUEST);
    await store.sequences.put(sequence());
    const p = store.addRecords(() => ({ sequences: [sequence({ title: 'Replaced' })], sessions: [], result: null }));
    await expect(p).rejects.toMatchObject({ code: 'invalid-record' });
    expect(await store.sequences.get(sequence().id)).toMatchObject({ title: 'Morning focus' });
  });

  it('imports into one namespace only', async () => {
    const storage = await fresh();
    await importBackup(storage, backupWith());
    expect((await storage.namespace('account:u1').sequences.list()).items).toEqual([]);
  });
});

describe('copyGuestData', () => {
  it('copies guest data into an account once, and keeps the guest data', async () => {
    const { copyGuestData } = await import('../../src/account/guestCopy');
    const storage = await openStorage('guest-copy-db');
    try {
      await storage.namespace(GUEST).sequences.put(sequence());
      const first = await copyGuestData(storage, 'user1', idFactory(9000));
      expect(first.sequenceCounts.added).toBe(1);
      const second = await copyGuestData(storage, 'user1', idFactory(9100));
      expect(second.sequenceCounts.duplicates).toBe(1);
      expect((await storage.namespace('account:user1').sequences.list()).items).toHaveLength(1);
      expect((await storage.namespace(GUEST).sequences.list()).items).toHaveLength(1);
      expect((await storage.namespace('account:user2').sequences.list()).items).toEqual([]);
    } finally {
      storage.close();
    }
  });
});
