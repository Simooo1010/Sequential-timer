import { canonicalJson } from '../backup/backup';
import { draftSchema, type Draft } from '../domain/schema';
import type { NamespaceStore } from '../storage';
import { emitDraftCopy, emitDraftsApplied, isDraftBusy } from './draftBus';
import { hashText, recordMetaSchema, type RecordMeta, type RemoteDoc } from './plan';
import { syncErrorCode, type RemoteStore } from './remote';

/**
 * Sync of the plan being written (the draft), docs/SHARED-SESSION.md "Step 2".
 *
 * Same revision rules as plans (compare and swap on the cloud revision), but
 * without the conflict list: a draft changes while the person types, so a
 * choice screen would come too late. Rules instead:
 * - A draft is uploaded after the person pauses (the autosave plus a short delay), never per key.
 * - A change from another device is applied only while this device is not editing that draft.
 * - If two devices changed the same draft, the device that syncs second keeps its version on the
 *   draft and uploads it over the cloud one. The version that was in the cloud becomes a copy
 *   (new id) and the screen offers to open it. The first device then receives the new version
 *   and the copy. Nothing is lost and nothing goes back and forth.
 * - Only the 5 most recent non-empty drafts of the last 30 days go to the cloud.
 */

export const DRAFT_KEEP_DAYS = 30;
export const DRAFT_UPLOAD_MAX = 5;
const CURSOR = 'cursor:drafts';
const recKey = (id: string) => `rec:drafts:${id}`;

export interface DraftSummary {
  uploaded: number;
  applied: number;
  copies: number;
  /** Drafts not touched because the person is editing them now: try again soon. */
  deferred: number;
  failed: number;
}

export type DraftDecision =
  | { type: 'upload'; expectedRev: number }
  | { type: 'apply'; record: Draft; meta: RecordMeta }
  | { type: 'meta'; meta: RecordMeta }
  /** Both changed: keep this device's version on the draft, keep the cloud version as a copy. */
  | { type: 'rebase'; remote: Draft; remoteRevision: number }
  | { type: 'invalid-remote' };

export const hashDraft = (d: Draft) => hashText(canonicalJson(d));

export function isSyncableDraft(d: Draft): boolean {
  return d.activities.length > 0 || d.title.trim() !== '';
}

function parseDraft(id: string, payload: string): Draft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(payload));
    return parsed.success && parsed.data.id === id ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Pure decision for one draft. `local` is undefined when this device has none (or it is not syncable). */
export function decideDraft(local: Draft | undefined, meta: RecordMeta | undefined, remote: RemoteDoc | undefined): DraftDecision | null {
  const localHash = local ? hashDraft(local) : null;
  const localChanged = local ? meta === undefined || localHash !== meta.hash : false;
  const remoteChanged = remote !== undefined && !remote.deleted && (meta === undefined || remote.revision !== meta.rev);
  if (!remoteChanged) return localChanged ? { type: 'upload', expectedRev: meta?.rev ?? 0 } : null;
  const record = parseDraft(remote.id, remote.payload);
  if (!record) return { type: 'invalid-remote' };
  const remoteMeta: RecordMeta = { rev: remote.revision, hash: hashDraft(record), deleted: false };
  if (!localChanged) return { type: 'apply', record, meta: remoteMeta };
  if (localHash === remoteMeta.hash) return { type: 'meta', meta: remoteMeta };
  return { type: 'rebase', remote: record, remoteRevision: remote.revision };
}

async function setMeta(store: NamespaceStore, entries: { subkey: string; data: unknown }[]): Promise<void> {
  await store.applySync({ putSequences: [], deleteSequences: [], putSessions: [], deleteSessions: [], meta: entries });
}

export async function runDraftSync(
  store: NamespaceStore,
  remote: RemoteStore,
  opts: { now?: () => number; newId?: () => string; isBusy?: (id: string) => boolean } = {},
): Promise<DraftSummary> {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const isBusy = opts.isBusy ?? isDraftBusy;
  const summary: DraftSummary = { uploaded: 0, applied: 0, copies: 0, deferred: 0, failed: 0 };
  const cursorEntry = (await store.readSyncMeta('cursor:')).find((e) => e.subkey === CURSOR);
  const cursor = typeof cursorEntry?.data === 'number' ? cursorEntry.data : null;
  const minAge = now() - DRAFT_KEEP_DAYS * 86_400_000;

  const stored = await store.drafts.list();
  const mine = new Map(stored.items.map((d) => [d.id, d]));
  const damaged = new Set(stored.invalidIds);
  // Only these local drafts go to the cloud.
  const uploadable = new Set(
    stored.items
      .filter((d) => isSyncableDraft(d) && d.updatedAt >= minAge)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, DRAFT_UPLOAD_MAX)
      .map((d) => d.id),
  );
  const metas = new Map<string, RecordMeta>();
  for (const e of await store.readSyncMeta('rec:drafts:')) {
    const parsed = recordMetaSchema.safeParse(e.data);
    if (parsed.success) metas.set(e.subkey.slice('rec:drafts:'.length), parsed.data);
  }
  const remoteDocs = await remote.list('drafts', cursor);
  const remoteById = new Map(remoteDocs.map((d) => [d.id, d]));
  let maxSeen = cursor ?? 0;
  for (const d of remoteDocs) maxSeen = Math.max(maxSeen, d.updatedAt);
  let cursorLimit = Number.POSITIVE_INFINITY;
  const appliedIds: string[] = [];

  for (const id of new Set([...uploadable, ...remoteById.keys()])) {
    if (damaged.has(id)) continue;
    const doc = remoteById.get(id);
    const local = mine.get(id);
    const readBack = local;
    let meta = metas.get(id);
    let decision = decideDraft(local, meta, doc);
    // A draft outside the upload list is only ever replaced by the cloud, never uploaded.
    if (decision?.type === 'upload' && !uploadable.has(id)) decision = null;
    // An old remote draft is not brought back to life.
    if (decision?.type === 'apply' && decision.record.updatedAt < minAge) decision = null;
    for (let attempt = 0; decision?.type === 'upload' && attempt < 2; attempt++) {
      try {
        const result = await remote.write('drafts', id, local ?? null, decision.expectedRev);
        if (result.ok && local) {
          meta = { rev: result.revision, hash: hashDraft(local), deleted: false };
          await setMeta(store, [{ subkey: recKey(id), data: meta }]);
          summary.uploaded++;
          decision = null;
        } else if (!result.ok) {
          decision = decideDraft(local, meta, result.current ?? undefined);
          if (!result.current) decision = decideDraft(local, undefined, undefined);
        }
      } catch (error) {
        const code = syncErrorCode(error);
        if (code === 'offline' || code === 'quota') throw error;
        summary.failed++;
        decision = null;
      }
    }
    if (!decision || decision.type === 'upload' || decision.type === 'invalid-remote') continue;
    // Sending this device's draft is harmless while the person types. Writing a change from the
    // cloud into it is not: it waits until they pause (and nothing newer is skipped by the cursor).
    if (isBusy(id)) {
      summary.deferred++;
      if (doc) cursorLimit = Math.min(cursorLimit, doc.updatedAt - 1);
      continue;
    }
    // The person may have typed since the list was read: then leave this draft for the next pass.
    const current = await store.drafts.get(id).catch(() => null);
    if ((current ? hashDraft(current) : null) !== (readBack ? hashDraft(readBack) : null)) {
      summary.deferred++;
      if (doc) cursorLimit = Math.min(cursorLimit, doc.updatedAt - 1);
      continue;
    }
    if (decision.type === 'apply') {
      await store.drafts.put(decision.record);
      await setMeta(store, [{ subkey: recKey(id), data: decision.meta }]);
      appliedIds.push(id);
      summary.applied++;
    } else if (decision.type === 'meta') {
      await setMeta(store, [{ subkey: recKey(id), data: decision.meta }]);
    } else if (local) {
      // Rebase: keep the other version as a copy that stays below this one in "latest".
      const copy: Draft = { ...decision.remote, id: newId(), updatedAt: Math.min(decision.remote.updatedAt, local.updatedAt - 1) };
      await store.drafts.put(copy);
      await setMeta(store, [{ subkey: recKey(id), data: { rev: decision.remoteRevision, hash: '', deleted: false } }]);
      emitDraftCopy({ copyId: copy.id, ofId: id });
      summary.copies++;
      // The next pass uploads this device's version over the cloud revision (it differs from the stored hash).
      summary.deferred++;
    }
  }
  const newCursor = Math.min(maxSeen, cursorLimit);
  if (newCursor > 0 && newCursor !== cursor) await setMeta(store, [{ subkey: CURSOR, data: newCursor }]);
  emitDraftsApplied(appliedIds);
  return summary;
}
