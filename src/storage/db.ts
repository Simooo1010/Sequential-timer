/**
 * Local persistence on IndexedDB through `idb` (docs/SPEC.md section 5.4).
 *
 * - One database per installation. Every record carries its namespace
 *   (guest or account), and every read and write is limited to one namespace.
 * - One active session per installation: an installation-wide pointer in the
 *   `meta` store, written in the same transaction as the session.
 * - Each session state change is committed in one transaction; the returned
 *   promise resolves only after the transaction completes, so the UI can
 *   acknowledge a change only after it is stored.
 * - Records are validated with the zod schemas when read and before written.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { z } from 'zod';
import {
  draftSchema,
  isActive,
  sequenceSchema,
  sessionSchema,
  type Draft,
  type Sequence,
  type Session,
} from '../domain/schema';
import { emitLocalChange } from './changes';
import { isNamespace, type Namespace } from './namespace';

export const DB_NAME = 'sequential-timer';
export const DB_VERSION = 1;

interface StoredRecord<T> {
  namespace: Namespace;
  id: string;
  value: T;
}

interface StoredSession extends StoredRecord<Session> {
  /** Copied from the session so finished sessions can be listed in order. Absent while active. */
  endedAt?: number;
  /** Storage revision, +1 on every commit. Used to reject a write computed from an old state (another tab). */
  rev: number;
}

/** A stored session with the storage revision it was read at. Pass it back to `commit`. */
export interface VersionedSession {
  session: Session;
  rev: number;
}

interface ActiveSessionPointer {
  key: 'activeSession';
  namespace: Namespace;
  sessionId: string;
}

interface DeviceIdRecord {
  key: 'deviceId';
  value: string;
}

/**
 * The last time the app was seen running with the active session open. The
 * session screen saves it regularly; recovery after closure uses it as the
 * reference time (engine contract, src/engine/recovery.ts).
 */
interface LastSeenRecord {
  key: 'lastSeen';
  namespace: Namespace;
  sessionId: string;
  at: number;
}

/**
 * Sync bookkeeping of one namespace (step 5d), stored in `meta` under
 * `sync:<namespace>:<subkey>`. The sync module validates `data` when read.
 */
interface SyncMetaRecord {
  key: `sync:${string}`;
  data: unknown;
}

interface TimerDB extends DBSchema {
  sequences: { key: [Namespace, string]; value: StoredRecord<Sequence>; indexes: { byNamespace: Namespace } };
  drafts: { key: [Namespace, string]; value: StoredRecord<Draft>; indexes: { byNamespace: Namespace } };
  sessions: {
    key: [Namespace, string];
    value: StoredSession;
    indexes: { byNamespace: Namespace; byNamespaceEndedAt: [Namespace, number] };
  };
  meta: { key: string; value: ActiveSessionPointer | DeviceIdRecord | LastSeenRecord | SyncMetaRecord };
}

export type StorageErrorCode =
  | 'invalid-record'
  | 'active-session-exists'
  | 'not-active-session'
  | 'session-already-ended'
  | 'stale-session'
  | 'session-is-active'
  | 'invalid-namespace';

export class StorageError extends Error {
  constructor(readonly code: StorageErrorCode) {
    super(`Storage error: ${code}`);
    this.name = 'StorageError';
  }
}

export interface ListResult<T> {
  items: T[];
  /** IDs of stored records that failed validation. They are kept, not deleted. */
  invalidIds: string[];
}

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new StorageError('invalid-record');
  return result.data;
}

function partition<T>(schema: z.ZodType<T>, records: StoredRecord<unknown>[]): ListResult<T> {
  const out: ListResult<T> = { items: [], invalidIds: [] };
  for (const r of records) {
    const parsed = schema.safeParse(r.value);
    if (parsed.success) out.items.push(parsed.data);
    else out.invalidIds.push(r.id);
  }
  return out;
}

/**
 * Mark a transaction's `done` promise as handled. If a request inside the
 * transaction fails, `done` rejects too; without this, that second rejection
 * would be unhandled. Callers still `await tx.done` to learn the outcome.
 */
function handled(tx: { done: Promise<void> }): void {
  tx.done.catch(() => undefined);
}

/**
 * @param onClosed called when this connection is closed because another tab
 *   opened a newer database version; the caller must ask the user to reload.
 */
export async function openStorage(name: string = DB_NAME, onClosed?: () => void): Promise<Storage> {
  const db = await openDB<TimerDB>(name, DB_VERSION, {
    // A newer version (another tab after an app update) waits for this connection:
    // close it so the upgrade can go on. This tab then needs a reload.
    blocking(_currentVersion, _blockedVersion, event) {
      (event.target as IDBDatabase).close();
      onClosed?.();
    },
    // This tab wants a newer version but an older tab keeps the database open.
    // The open waits until that tab closes; nothing to do here.
    blocked() {
      return undefined;
    },
    upgrade(database) {
      const sequences = database.createObjectStore('sequences', { keyPath: ['namespace', 'id'] });
      sequences.createIndex('byNamespace', 'namespace');
      const drafts = database.createObjectStore('drafts', { keyPath: ['namespace', 'id'] });
      drafts.createIndex('byNamespace', 'namespace');
      const sessions = database.createObjectStore('sessions', { keyPath: ['namespace', 'id'] });
      sessions.createIndex('byNamespace', 'namespace');
      sessions.createIndex('byNamespaceEndedAt', ['namespace', 'endedAt']);
      database.createObjectStore('meta', { keyPath: 'key' });
    },
  });
  return new Storage(db);
}

export class Storage {
  constructor(private readonly db: IDBPDatabase<TimerDB>) {}

  close(): void {
    this.db.close();
  }

  /** Stable ID of this installation (browser profile or Windows app), created on first use. */
  async deviceId(newId: () => string): Promise<string> {
    const tx = this.db.transaction('meta', 'readwrite');
    handled(tx);
    const existing = await tx.store.get('deviceId');
    if (existing?.key === 'deviceId') {
      await tx.done;
      return existing.value;
    }
    const value = newId();
    await tx.store.put({ key: 'deviceId', value });
    await tx.done;
    return value;
  }

  /** The installation-wide active session pointer (any namespace). */
  async activeSessionPointer(): Promise<{ namespace: Namespace; sessionId: string } | null> {
    const p = await this.db.get('meta', 'activeSession');
    return p?.key === 'activeSession' ? { namespace: p.namespace, sessionId: p.sessionId } : null;
  }

  /** The saved "last seen" time for an active session, or null when none matches. */
  async lastSeen(ns: Namespace, sessionId: string): Promise<number | null> {
    const record = await this.db.get('meta', 'lastSeen');
    return record?.key === 'lastSeen' && record.namespace === ns && record.sessionId === sessionId ? record.at : null;
  }

  /** Save the "last seen" time of the active session (called regularly while the session screen is open). */
  async saveLastSeen(ns: Namespace, sessionId: string, at: number): Promise<void> {
    if (!isNamespace(ns)) throw new StorageError('invalid-namespace');
    if (!Number.isSafeInteger(at) || at < 0) throw new StorageError('invalid-record');
    await this.db.put('meta', { key: 'lastSeen', namespace: ns, sessionId, at });
  }

  namespace(ns: Namespace): NamespaceStore {
    if (!isNamespace(ns)) throw new StorageError('invalid-namespace');
    return new NamespaceStore(this.db, ns);
  }
}

/** Sequences and drafts: same record shape, different schema. */
class RecordRepository<T extends { id: string }> {
  // The two stores share one shape; an untyped handle avoids a union of store types.
  private readonly db: IDBPDatabase;

  constructor(
    db: IDBPDatabase<TimerDB>,
    private readonly ns: Namespace,
    private readonly storeName: 'sequences' | 'drafts',
    private readonly schema: z.ZodType<T>,
  ) {
    this.db = db as unknown as IDBPDatabase;
  }

  /** Autosave and save: validated, then written in one transaction. */
  async put(value: T): Promise<void> {
    const parsed = parseOrThrow(this.schema, value);
    const record: StoredRecord<T> = { namespace: this.ns, id: parsed.id, value: parsed };
    await this.db.put(this.storeName, record);
    emitLocalChange(this.ns);
  }

  async get(id: string): Promise<T | null> {
    const record = (await this.db.get(this.storeName, [this.ns, id])) as StoredRecord<unknown> | undefined;
    return record ? parseOrThrow(this.schema, record.value) : null;
  }

  async list(): Promise<ListResult<T>> {
    const records = (await this.db.getAllFromIndex(this.storeName, 'byNamespace', this.ns)) as StoredRecord<unknown>[];
    return partition(this.schema, records);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(this.storeName, [this.ns, id]);
    emitLocalChange(this.ns);
  }
}

class SessionRepository {
  constructor(
    private readonly db: IDBPDatabase<TimerDB>,
    private readonly ns: Namespace,
  ) {}

  private toRecord(session: Session, rev: number): StoredSession {
    const record: StoredSession = { namespace: this.ns, id: session.id, value: session, rev };
    if (session.endedAt !== null) record.endedAt = session.endedAt;
    return record;
  }

  /**
   * Store a new active session. Fails if any active session exists in this
   * installation (in any namespace).
   */
  async start(session: Session): Promise<VersionedSession> {
    const parsed = parseOrThrow(sessionSchema, session);
    if (!isActive(parsed.state)) throw new StorageError('not-active-session');
    const tx = this.db.transaction(['sessions', 'meta'], 'readwrite');
    handled(tx);
    const meta = tx.objectStore('meta');
    const pointer = await meta.get('activeSession');
    if (pointer?.key === 'activeSession') {
      const current = await tx.objectStore('sessions').get([pointer.namespace, pointer.sessionId]);
      const stillActive = current ? sessionSchema.safeParse(current.value) : null;
      if (stillActive?.success && isActive(stillActive.data.state)) {
        tx.abort();
        await tx.done.catch(() => undefined);
        throw new StorageError('active-session-exists');
      }
    }
    await tx.objectStore('sessions').put(this.toRecord(parsed, 0));
    await meta.put({ key: 'activeSession', namespace: this.ns, sessionId: parsed.id });
    await tx.done;
    return { session: parsed, rev: 0 };
  }

  /**
   * Commit a state change of the active session in one transaction
   * (compare-and-swap). `base` is the stored session the change was computed
   * from; the write is rejected as `stale-session` if the stored revision has
   * moved on (for example another tab committed first). When the session ends,
   * the active pointer is cleared in the same transaction. Also rejects a write
   * to an ended session and a write for a session that is not the active one.
   */
  async commit(next: Session, base: VersionedSession): Promise<VersionedSession> {
    const parsed = parseOrThrow(sessionSchema, next);
    const tx = this.db.transaction(['sessions', 'meta'], 'readwrite');
    handled(tx);
    const sessions = tx.objectStore('sessions');
    const meta = tx.objectStore('meta');
    const fail = async (code: StorageErrorCode): Promise<never> => {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new StorageError(code);
    };
    const pointer = await meta.get('activeSession');
    if (pointer?.key !== 'activeSession' || pointer.namespace !== this.ns || pointer.sessionId !== parsed.id) {
      return fail('not-active-session');
    }
    if (base.session.id !== parsed.id) return fail('stale-session');
    const stored = await sessions.get([this.ns, parsed.id]);
    if (!stored) return fail('not-active-session');
    if (stored.rev !== base.rev) return fail('stale-session');
    const prev = sessionSchema.safeParse(stored.value);
    // A damaged stored record (fails the schema) is replaced by the new valid state.
    if (prev.success && !isActive(prev.data.state)) return fail('session-already-ended');
    const rev = stored.rev + 1;
    await sessions.put(this.toRecord(parsed, rev));
    if (!isActive(parsed.state)) await meta.delete('activeSession');
    await tx.done;
    if (!isActive(parsed.state)) emitLocalChange(this.ns); // a finished session joins the history
    return { session: parsed, rev };
  }

  /** The active session if it belongs to this namespace. */
  async getActive(): Promise<VersionedSession | null> {
    const tx = this.db.transaction(['sessions', 'meta'], 'readonly');
    handled(tx);
    const pointer = await tx.objectStore('meta').get('activeSession');
    if (pointer?.key !== 'activeSession' || pointer.namespace !== this.ns) {
      await tx.done;
      return null;
    }
    const record = await tx.objectStore('sessions').get([this.ns, pointer.sessionId]);
    await tx.done;
    return record ? { session: parseOrThrow(sessionSchema, record.value), rev: record.rev } : null;
  }

  async get(id: string): Promise<Session | null> {
    const record = await this.db.get('sessions', [this.ns, id]);
    return record ? parseOrThrow(sessionSchema, record.value) : null;
  }

  /**
   * Every stored session of this namespace, including active ones. Damaged
   * records are listed in `invalidIds` (for example an active session whose
   * record no longer passes the schema), so none becomes unreachable.
   */
  async listAll(): Promise<ListResult<Session>> {
    const records = await this.db.getAllFromIndex('sessions', 'byNamespace', this.ns);
    return partition(sessionSchema, records);
  }

  /** Completed and ended-early sessions, most recent first. */
  async history(): Promise<ListResult<Session>> {
    const range = IDBKeyRange.bound([this.ns, -Infinity], [this.ns, Infinity]);
    const records = await this.db.getAllFromIndex('sessions', 'byNamespaceEndedAt', range);
    const result = partition(sessionSchema, records);
    result.items.reverse();
    return result;
  }

  /**
   * Replace a finished session with an edited version (same id). Fails when
   * the stored session is missing or still active; an edit never touches the
   * active session. The history order follows the new end time.
   */
  async replaceFinished(next: Session): Promise<void> {
    const parsed = parseOrThrow(sessionSchema, next);
    if (isActive(parsed.state)) throw new StorageError('not-active-session');
    const tx = this.db.transaction('sessions', 'readwrite');
    handled(tx);
    const stored = await tx.store.get([this.ns, parsed.id]);
    const prev = stored ? sessionSchema.safeParse(stored.value) : null;
    if (!stored || !prev?.success || isActive(prev.data.state)) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new StorageError('session-already-ended');
    }
    await tx.store.put(this.toRecord(parsed, stored.rev + 1));
    await tx.done;
    emitLocalChange(this.ns); // an edited session is uploaded soon
  }

  /** Delete a finished session from history. The active session cannot be deleted here. */
  async delete(id: string): Promise<void> {
    const tx = this.db.transaction(['sessions', 'meta'], 'readwrite');
    handled(tx);
    const pointer = await tx.objectStore('meta').get('activeSession');
    if (pointer?.key === 'activeSession' && pointer.namespace === this.ns && pointer.sessionId === id) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new StorageError('session-is-active');
    }
    await tx.objectStore('sessions').delete([this.ns, id]);
    await tx.done;
    emitLocalChange(this.ns);
  }
}

/** Local changes that sync applies in one transaction. `null` meta data deletes the entry. */
export interface SyncOps {
  putSequences: Sequence[];
  deleteSequences: string[];
  putSessions: Session[];
  deleteSessions: string[];
  meta: { subkey: string; data: unknown }[];
  /**
   * Records whose ops are valid only if the stored record still has this
   * fingerprint (null: no valid record stored), as read when the decision was
   * made. On a mismatch, every op for that record (write, delete, and meta
   * subkeys that end with `:<collection>:<id>`) is skipped; the next pass
   * decides again. Checked inside the write transaction.
   */
  guards?: { collection: 'sequences' | 'sessions'; id: string; fingerprint: string | null }[];
}

/** Result of `applySync`: the records skipped because they changed after they were read. */
export interface SyncApplyResult {
  skipped: { collection: 'sequences' | 'sessions'; id: string }[];
}

/** What `addRecords` reads: the valid stored records and the IDs of damaged ones. */
export interface StoredData {
  sequences: Sequence[];
  sessions: Session[];
  invalidIds: Set<string>;
}

export class NamespaceStore {
  readonly sequences: RecordRepository<Sequence>;
  readonly drafts: RecordRepository<Draft>;
  readonly sessions: SessionRepository;

  constructor(
    private readonly db: IDBPDatabase<TimerDB>,
    readonly ns: Namespace,
  ) {
    this.sequences = new RecordRepository(db, ns, 'sequences', sequenceSchema);
    this.drafts = new RecordRepository(db, ns, 'drafts', draftSchema);
    this.sessions = new SessionRepository(db, ns);
  }

  /**
   * Add sequences and finished sessions in one transaction: all or nothing
   * (backup import). `decide` gets the records stored now, in the same
   * transaction, and returns the records to add. A record whose ID is
   * already stored (valid or damaged) is never replaced: the whole write
   * fails with `invalid-record`, and so does an active session.
   */
  async addRecords<R>(decide: (stored: StoredData) => { sequences: Sequence[]; sessions: Session[]; result: R }): Promise<R> {
    const tx = this.db.transaction(['sequences', 'sessions'], 'readwrite');
    handled(tx);
    const sequenceStore = tx.objectStore('sequences');
    const sessionStore = tx.objectStore('sessions');
    const storedSequences = await sequenceStore.index('byNamespace').getAll(this.ns);
    const storedSessions = await sessionStore.index('byNamespace').getAll(this.ns);
    const seqs = partition(sequenceSchema, storedSequences);
    const sess = partition(sessionSchema, storedSessions);
    const taken = new Set([...storedSequences.map((r) => r.id), ...storedSessions.map((r) => r.id)]);
    let decision: ReturnType<typeof decide>;
    try {
      decision = decide({ sequences: seqs.items, sessions: sess.items, invalidIds: new Set([...seqs.invalidIds, ...sess.invalidIds]) });
      for (const seq of decision.sequences) {
        const parsed = parseOrThrow(sequenceSchema, seq);
        if (taken.has(parsed.id)) throw new StorageError('invalid-record');
        taken.add(parsed.id);
        await sequenceStore.put({ namespace: this.ns, id: parsed.id, value: parsed });
      }
      for (const session of decision.sessions) {
        const parsed = parseOrThrow(sessionSchema, session);
        if (isActive(parsed.state) || parsed.endedAt === null || taken.has(parsed.id)) throw new StorageError('invalid-record');
        taken.add(parsed.id);
        await sessionStore.put({ namespace: this.ns, id: parsed.id, value: parsed, rev: 0, endedAt: parsed.endedAt });
      }
    } catch (error) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw error;
    }
    await tx.done;
    return decision.result;
  }

  /**
   * Remove every record of this namespace (sequences, drafts, history, sync
   * bookkeeping) in one transaction (account deletion). Fails with
   * `session-is-active` while this namespace has the active session.
   */
  async deleteAll(): Promise<void> {
    const tx = this.db.transaction(['sequences', 'drafts', 'sessions', 'meta'], 'readwrite');
    handled(tx);
    const meta = tx.objectStore('meta');
    const pointer = await meta.get('activeSession');
    if (pointer?.key === 'activeSession' && pointer.namespace === this.ns) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new StorageError('session-is-active');
    }
    for (const name of ['sequences', 'drafts', 'sessions'] as const) {
      const store = tx.objectStore(name);
      const keys = await store.index('byNamespace').getAllKeys(this.ns);
      for (const key of keys) await store.delete(key);
    }
    const start = this.syncKey('');
    for (const key of await meta.getAllKeys(IDBKeyRange.bound(start, `${start}\uffff`))) await meta.delete(key);
    const lastSeen = await meta.get('lastSeen');
    if (lastSeen?.key === 'lastSeen' && lastSeen.namespace === this.ns) await meta.delete('lastSeen');
    await tx.done;
  }

  private syncKey(subkey: string): `sync:${string}` {
    return `sync:${this.ns}:${subkey}`;
  }

  /** All sync entries of this namespace whose subkey starts with `prefix`. */
  async readSyncMeta(prefix: string): Promise<{ subkey: string; data: unknown }[]> {
    const start = this.syncKey(prefix);
    const records = await this.db.getAll('meta', IDBKeyRange.bound(start, `${start}\uffff`));
    const head = this.syncKey('');
    return records.map((r) => ({ subkey: r.key.slice(head.length), data: (r as SyncMetaRecord).data }));
  }

  /**
   * Apply remote changes and sync bookkeeping in one transaction (all or
   * nothing). Only finished sessions can be written or deleted; the active
   * session is never touched.
   */
  async applySync(ops: SyncOps, fingerprint: (value: Sequence | Session) => string = () => ''): Promise<SyncApplyResult> {
    const tx = this.db.transaction(['sequences', 'sessions', 'meta'], 'readwrite');
    handled(tx);
    const sequences = tx.objectStore('sequences');
    const sessions = tx.objectStore('sessions');
    const meta = tx.objectStore('meta');
    const result: SyncApplyResult = { skipped: [] };
    try {
      // Guards: drop every op for a record that changed since it was read.
      const stale = { sequences: new Set<string>(), sessions: new Set<string>() };
      for (const g of ops.guards ?? []) {
        const stored = g.collection === 'sequences' ? await sequences.get([this.ns, g.id]) : await sessions.get([this.ns, g.id]);
        const parsed = stored ? (g.collection === 'sequences' ? sequenceSchema : sessionSchema).safeParse(stored.value) : null;
        const now = parsed?.success ? fingerprint(parsed.data) : stored ? '#damaged' : null;
        if (now !== g.fingerprint) {
          stale[g.collection].add(g.id);
          result.skipped.push({ collection: g.collection, id: g.id });
        }
      }
      const keep = (c: 'sequences' | 'sessions', id: string) => !stale[c].has(id);
      const metaKeep = (subkey: string) => {
        const m = /:(sequences|sessions):([^:]+)$/.exec(subkey);
        return !m || keep(m[1] as 'sequences' | 'sessions', m[2] ?? '');
      };
      const pointer = await meta.get('activeSession');
      const activeId = pointer?.key === 'activeSession' && pointer.namespace === this.ns ? pointer.sessionId : null;
      for (const seq of ops.putSequences.filter((q) => keep('sequences', q.id))) {
        const parsed = parseOrThrow(sequenceSchema, seq);
        await sequences.put({ namespace: this.ns, id: parsed.id, value: parsed });
      }
      for (const id of ops.deleteSequences.filter((i) => keep('sequences', i))) await sequences.delete([this.ns, id]);
      for (const session of ops.putSessions.filter((q) => keep('sessions', q.id))) {
        const parsed = parseOrThrow(sessionSchema, session);
        if (isActive(parsed.state) || parsed.endedAt === null || parsed.id === activeId) throw new StorageError('invalid-record');
        await sessions.put({ namespace: this.ns, id: parsed.id, value: parsed, rev: 0, endedAt: parsed.endedAt });
      }
      for (const id of ops.deleteSessions.filter((i) => keep('sessions', i))) {
        if (id === activeId) throw new StorageError('session-is-active');
        await sessions.delete([this.ns, id]);
      }
      for (const entry of ops.meta.filter((e) => metaKeep(e.subkey))) {
        const key = this.syncKey(entry.subkey);
        if (entry.data === null) await meta.delete(key);
        else await meta.put({ key, data: entry.data });
      }
    } catch (error) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw error;
    }
    await tx.done;
    return result;
  }
}
