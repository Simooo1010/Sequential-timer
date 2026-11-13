import { z } from 'zod';
import { canonicalJson } from '../backup/backup';
import { isActive, sequenceSchema, sessionSchema, type Sequence, type Session } from '../domain/schema';

/**
 * Sync decisions for one record (build step 5d, docs/SPEC.md section 5.4).
 * Pure functions, no I/O.
 *
 * Each synced record has a local bookkeeping entry `RecordMeta`: the cloud
 * revision this device last saw, and a hash of the local content at that
 * moment. With it the device can tell whether the local record changed
 * (hash differs, or the record was deleted) and whether the cloud record
 * changed (revision differs). When both changed, nothing is overwritten: the
 * two versions are kept as a conflict until the user chooses.
 */

export type Collection = 'sequences' | 'sessions';
export const COLLECTIONS: readonly Collection[] = ['sequences', 'sessions'];

export type SyncRecord = Sequence | Session;

/** A cloud document as read from Firestore. `payload` is empty for a tombstone. */
export interface RemoteDoc {
  id: string;
  revision: number;
  deleted: boolean;
  payload: string;
  /** Server time of the last write, epoch ms. */
  updatedAt: number;
}

export const recordMetaSchema = z.object({
  rev: z.number().int().nonnegative(),
  hash: z.string(),
  deleted: z.boolean(),
});
export type RecordMeta = z.infer<typeof recordMetaSchema>;

/** cyrb53: a fast 53-bit string hash. Enough to notice a local change; not a security hash. */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function hashRecord(record: SyncRecord): string {
  return hashText(canonicalJson(record));
}

/**
 * Read a cloud payload as untrusted data: JSON, then the same schema as local
 * records. The record ID must match the document ID; history must be finished.
 * Returns null when the payload is not valid.
 */
export function parsePayload(collection: Collection, id: string, payload: string): SyncRecord | null {
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return null;
  }
  if (collection === 'sequences') {
    const parsed = sequenceSchema.safeParse(raw);
    return parsed.success && parsed.data.id === id ? parsed.data : null;
  }
  const parsed = sessionSchema.safeParse(raw);
  return parsed.success && parsed.data.id === id && !isActive(parsed.data.state) ? parsed.data : null;
}

export type Decision =
  /** Write the local record (or a tombstone when `record` is null) to the cloud, if its revision is still `expectedRev` (0: must not exist). */
  | { type: 'upload'; record: SyncRecord | null; expectedRev: number }
  /** Write the cloud version locally (`record` null: delete locally). */
  | { type: 'apply'; record: SyncRecord | null; meta: RecordMeta }
  /** Only the bookkeeping changes (both sides already agree). */
  | { type: 'meta'; meta: RecordMeta }
  /** Both sides changed differently: keep both until the user chooses. */
  | { type: 'conflict'; local: SyncRecord | null; remote: SyncRecord | null; remoteRevision: number }
  /** The cloud document is damaged: it is ignored and reported. */
  | { type: 'invalid-remote' };

/**
 * Decide what to do with one record.
 * @param local the local record, or undefined when there is none
 * @param meta the bookkeeping entry, or undefined when the record never synced on this device
 * @param remote the cloud document when it was read in this pass (changed since the last pass,
 *   or a full read), or undefined when it was not read: then it is taken as unchanged
 */
export function decide(
  collection: Collection,
  local: SyncRecord | undefined,
  meta: RecordMeta | undefined,
  remote: RemoteDoc | undefined,
): Decision | null {
  const localHash = local ? hashRecord(local) : null;
  const localChanged = local ? meta === undefined || meta.deleted || localHash !== meta.hash : meta !== undefined && !meta.deleted;
  const remoteChanged = remote !== undefined && (meta === undefined || remote.revision !== meta.rev);

  if (!remoteChanged) {
    if (!localChanged) return null;
    return { type: 'upload', record: local ?? null, expectedRev: meta?.rev ?? 0 };
  }

  const remoteRecord = remote.deleted ? null : parsePayload(collection, remote.id, remote.payload);
  if (!remote.deleted && remoteRecord === null) return { type: 'invalid-remote' };
  const remoteMeta: RecordMeta = {
    rev: remote.revision,
    hash: remoteRecord ? hashRecord(remoteRecord) : '',
    deleted: remote.deleted,
  };

  if (!localChanged) return { type: 'apply', record: remoteRecord, meta: remoteMeta };
  // Both changed. Same result on both sides: nothing to choose.
  if (local && remoteRecord && remoteMeta.hash === localHash) return { type: 'meta', meta: remoteMeta };
  if (!local && remote.deleted) return { type: 'meta', meta: remoteMeta };
  return { type: 'conflict', local: local ?? null, remote: remoteRecord, remoteRevision: remote.revision };
}

/** A conflict kept on this device until the user chooses. */
export const conflictSchema = z.object({
  collection: z.enum(['sequences', 'sessions']),
  id: z.string(),
  local: z.unknown().nullable(),
  remote: z.unknown().nullable(),
  remoteRevision: z.number().int().nonnegative(),
  detectedAt: z.number().int().nonnegative(),
});
export interface Conflict {
  collection: Collection;
  id: string;
  /** This device's version; null when it was deleted here. */
  local: SyncRecord | null;
  /** The cloud version; null when it was deleted elsewhere. */
  remote: SyncRecord | null;
  remoteRevision: number;
  detectedAt: number;
}

/** Validate a stored conflict; its records must still pass the schemas. */
export function readConflict(data: unknown): Conflict | null {
  const parsed = conflictSchema.safeParse(data);
  if (!parsed.success) return null;
  const c = parsed.data;
  const check = (value: unknown): SyncRecord | null | undefined => {
    if (value === null) return null;
    const r = parsePayload(c.collection, c.id, JSON.stringify(value));
    return r ?? undefined;
  };
  const local = check(c.local);
  const remote = check(c.remote);
  if (local === undefined || remote === undefined || (local === null && remote === null)) return null;
  return { collection: c.collection, id: c.id, local, remote, remoteRevision: c.remoteRevision, detectedAt: c.detectedAt };
}

export type Resolution = 'keep-local' | 'keep-remote' | 'keep-both';

/** What the user can choose for a conflict. "Keep both" needs two versions. */
export function resolutionsFor(conflict: Conflict): Resolution[] {
  return conflict.local && conflict.remote ? ['keep-local', 'keep-remote', 'keep-both'] : ['keep-local', 'keep-remote'];
}
