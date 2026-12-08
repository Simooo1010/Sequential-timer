import type { NamespaceStore, SyncOps } from '../storage';
import {
  COLLECTIONS,
  decide,
  hashRecord,
  readConflict,
  recordMetaSchema,
  type Collection,
  type Conflict,
  type RecordMeta,
  type RemoteDoc,
  type Resolution,
  type SyncRecord,
} from './plan';
import type { RemoteStore } from './remote';

/**
 * Runs one sync pass for the signed-in account's namespace (step 5d):
 * read local records, bookkeeping and cloud changes; upload local changes
 * with conditional writes; then apply cloud changes, bookkeeping and new
 * conflicts locally in one transaction. A failure leaves both sides
 * consistent: the next pass picks up where this one stopped.
 */

const recKey = (c: Collection, id: string) => `rec:${c}:${id}`;
const conflictKey = (c: Collection, id: string) => `conflict:${c}:${id}`;
const CURSOR_KEY = 'cursor';

export interface SyncSummary {
  uploaded: number;
  downloaded: number;
  conflicts: number;
  invalidRemote: number;
}

interface LocalState {
  records: Map<string, SyncRecord>;
  meta: Map<string, RecordMeta>;
}

async function readLocal(store: NamespaceStore, c: Collection): Promise<LocalState> {
  const items: SyncRecord[] = c === 'sequences' ? (await store.sequences.list()).items : (await store.sessions.history()).items;
  const meta = new Map<string, RecordMeta>();
  for (const entry of await store.readSyncMeta(`rec:${c}:`)) {
    const parsed = recordMetaSchema.safeParse(entry.data);
    if (parsed.success) meta.set(entry.subkey.slice(`rec:${c}:`.length), parsed.data);
  }
  return { records: new Map(items.map((r) => [r.id, r])), meta };
}

export async function readConflicts(store: NamespaceStore): Promise<Conflict[]> {
  const out: Conflict[] = [];
  for (const entry of await store.readSyncMeta('conflict:')) {
    const c = readConflict(entry.data);
    if (c) out.push(c);
  }
  return out.sort((a, b) => a.detectedAt - b.detectedAt);
}

function emptyOps(): SyncOps {
  return { putSequences: [], deleteSequences: [], putSessions: [], deleteSessions: [], meta: [] };
}

function applyRecord(ops: SyncOps, c: Collection, id: string, record: SyncRecord | null): void {
  if (c === 'sequences') {
    if (record) ops.putSequences.push(record as SyncOps['putSequences'][number]);
    else ops.deleteSequences.push(id);
  } else if (record) ops.putSessions.push(record as SyncOps['putSessions'][number]);
  else ops.deleteSessions.push(id);
}

export async function runSync(store: NamespaceStore, remote: RemoteStore, now: () => number = Date.now): Promise<SyncSummary> {
  const summary: SyncSummary = { uploaded: 0, downloaded: 0, conflicts: 0, invalidRemote: 0 };
  const cursorEntry = (await store.readSyncMeta(CURSOR_KEY)).find((e) => e.subkey === CURSOR_KEY);
  const cursor = typeof cursorEntry?.data === 'number' ? cursorEntry.data : null;
  const pending = new Map((await readConflicts(store)).map((c) => [conflictKey(c.collection, c.id), c]));
  const ops = emptyOps();
  let maxSeen = cursor ?? 0;

  for (const c of COLLECTIONS) {
    const local = await readLocal(store, c);
    const remoteDocs = await remote.list(c, cursor);
    const remoteById = new Map<string, RemoteDoc>();
    for (const d of remoteDocs) {
      remoteById.set(d.id, d);
      maxSeen = Math.max(maxSeen, d.updatedAt);
    }
    const ids = new Set([...local.records.keys(), ...local.meta.keys(), ...remoteById.keys()]);
    for (const id of ids) {
      const open = pending.get(conflictKey(c, id));
      if (open) {
        // Keep the conflict, but follow newer cloud versions so the choice uses the latest one.
        const doc = remoteById.get(id);
        if (doc && doc.revision !== open.remoteRevision) {
          const next = decide(c, undefined, undefined, doc);
          if (next?.type === 'apply' && next.record === null && open.local === null) {
            // Deleted on both sides now: nothing left to choose.
            ops.meta.push({ subkey: conflictKey(c, id), data: null }, { subkey: recKey(c, id), data: next.meta });
          } else if (next?.type === 'apply') {
            ops.meta.push({ subkey: conflictKey(c, id), data: { ...open, remote: next.record, remoteRevision: doc.revision } });
          }
        }
        continue;
      }
      const record = local.records.get(id);
      let meta = local.meta.get(id);
      let decision = decide(c, record, meta, remoteById.get(id));
      // Upload; if the cloud changed meanwhile, decide again once with the current document.
      for (let attempt = 0; decision?.type === 'upload' && attempt < 2; attempt++) {
        const result = await remote.write(c, id, decision.record, decision.expectedRev);
        if (result.ok) {
          meta = { rev: result.revision, hash: decision.record ? hashRecord(decision.record) : '', deleted: decision.record === null };
          ops.meta.push({ subkey: recKey(c, id), data: meta });
          summary.uploaded++;
          decision = null;
        } else if (result.current) {
          decision = decide(c, record, meta, result.current);
        } else {
          // The document vanished: upload as new.
          decision = decide(c, record, undefined, undefined);
        }
      }
      if (!decision || decision.type === 'upload') continue;
      switch (decision.type) {
        case 'apply':
          applyRecord(ops, c, id, decision.record);
          ops.meta.push({ subkey: recKey(c, id), data: decision.meta });
          summary.downloaded++;
          break;
        case 'meta':
          ops.meta.push({ subkey: recKey(c, id), data: decision.meta });
          break;
        case 'conflict': {
          const conflict: Conflict = {
            collection: c,
            id,
            local: decision.local,
            remote: decision.remote,
            remoteRevision: decision.remoteRevision,
            detectedAt: now(),
          };
          ops.meta.push({ subkey: conflictKey(c, id), data: conflict });
          summary.conflicts++;
          break;
        }
        case 'invalid-remote':
          summary.invalidRemote++;
          break;
      }
    }
  }
  if (maxSeen > 0) ops.meta.push({ subkey: CURSOR_KEY, data: maxSeen });
  await store.applySync(ops);
  return summary;
}

/**
 * Apply the user's choice for a conflict. Keep this device's version: upload
 * it over the cloud version. Keep the other version: write the cloud version
 * here. Keep both: this device's version becomes a new record with a new ID
 * (uploaded on the next pass) and the cloud version keeps the ID.
 * Returns false if the cloud changed again; the conflict then stays, updated.
 */
export async function resolveConflict(
  store: NamespaceStore,
  remote: RemoteStore,
  conflict: Conflict,
  choice: Resolution,
  newId: () => string,
): Promise<boolean> {
  const c = conflict.collection;
  const ops = emptyOps();
  if (choice === 'keep-local') {
    const result = await remote.write(c, conflict.id, conflict.local, conflict.remoteRevision);
    if (!result.ok) {
      const current = result.current;
      const remoteRecord = current ? decide(c, undefined, undefined, current) : null;
      const updated: Conflict = {
        ...conflict,
        remote: remoteRecord?.type === 'apply' ? remoteRecord.record : null,
        remoteRevision: current?.revision ?? 0,
      };
      await store.applySync({ ...ops, meta: [{ subkey: conflictKey(c, conflict.id), data: updated }] });
      return false;
    }
    ops.meta.push({
      subkey: recKey(c, conflict.id),
      data: { rev: result.revision, hash: conflict.local ? hashRecord(conflict.local) : '', deleted: conflict.local === null },
    });
  } else {
    if (choice === 'keep-both' && conflict.local && conflict.remote) {
      applyRecord(ops, c, '', { ...conflict.local, id: newId() });
    }
    applyRecord(ops, c, conflict.id, conflict.remote);
    ops.meta.push({
      subkey: recKey(c, conflict.id),
      data: { rev: conflict.remoteRevision, hash: conflict.remote ? hashRecord(conflict.remote) : '', deleted: conflict.remote === null },
    });
  }
  ops.meta.push({ subkey: conflictKey(c, conflict.id), data: null });
  await store.applySync(ops);
  return true;
}
