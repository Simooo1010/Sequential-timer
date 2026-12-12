import { z } from 'zod';
import { isActive, sequenceSchema, sessionSchema, timestampSchema, type Sequence, type Session } from '../domain/schema';

/**
 * Export and import of saved sequences and history (docs/SPEC.md sections
 * 5.2 and 5.4, "Local data, backup and sync"). Pure functions, no I/O.
 *
 * - A backup is versioned JSON with saved sequences and finished sessions
 *   (completed or ended early). It never holds drafts, the active session,
 *   settings or credentials.
 * - Import checks the whole file before any change. One invalid record
 *   rejects the whole file. Files over 10 MiB and unknown versions are
 *   rejected.
 * - Same ID and same content: duplicate, not added. Same ID and different
 *   content: added as a copy with a new ID and reported. Existing records
 *   never change.
 */

export const BACKUP_FORMAT = 'sequential-timer-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: number;
  sequences: Sequence[];
  history: Session[];
}

/** Build a backup. Active sessions are left out even if passed by mistake. */
export function createBackup(sequences: readonly Sequence[], history: readonly Session[], exportedAt: number): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    sequences: [...sequences],
    history: history.filter((s) => !isActive(s.state)),
  };
}

export function serializeBackup(backup: Backup): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

/** File name with the local date, for example `sequential-timer-backup-2026-11-13.json`. */
export function backupFileName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `sequential-timer-backup-${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.json`;
}

export type BackupError = 'too-large' | 'not-json' | 'not-backup' | 'unsupported-version' | 'invalid-records';

export type ParseResult =
  | { ok: true; backup: Backup }
  | { ok: false; error: BackupError; /** Records that failed the checks (only for `invalid-records`). */ invalidCount: number };

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number(),
  exportedAt: timestampSchema,
  sequences: z.array(z.unknown()),
  history: z.array(z.unknown()),
});

function fail(error: BackupError, invalidCount = 0): ParseResult {
  return { ok: false, error, invalidCount };
}

/**
 * Parse and check a backup file. The text is data only: it is parsed as
 * JSON and checked against the schemas; nothing in it is run.
 *
 * @param byteLength size of the file in bytes (defaults to the UTF-8 size of `text`).
 */
export function parseBackup(text: string, byteLength?: number): ParseResult {
  const size = byteLength ?? new TextEncoder().encode(text).length;
  if (size > MAX_BACKUP_BYTES) return fail('too-large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('not-json');
  }
  if (typeof raw !== 'object' || raw === null || (raw as { format?: unknown }).format !== BACKUP_FORMAT) {
    return fail('not-backup');
  }
  const version = (raw as { version?: unknown }).version;
  if (typeof version === 'number' && version !== BACKUP_VERSION) return fail('unsupported-version');
  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) return fail('not-backup');

  let invalid = 0;
  const sequences: Sequence[] = [];
  const sequenceIds = new Set<string>();
  for (const item of envelope.data.sequences) {
    const parsed = sequenceSchema.safeParse(item);
    if (!parsed.success || sequenceIds.has(parsed.data.id)) {
      invalid++;
      continue;
    }
    sequenceIds.add(parsed.data.id);
    sequences.push(parsed.data);
  }
  const history: Session[] = [];
  const sessionIds = new Set<string>();
  for (const item of envelope.data.history) {
    const parsed = sessionSchema.safeParse(item);
    if (!parsed.success || isActive(parsed.data.state) || sessionIds.has(parsed.data.id)) {
      invalid++;
      continue;
    }
    sessionIds.add(parsed.data.id);
    history.push(parsed.data);
  }
  if (invalid > 0) return fail('invalid-records', invalid);
  return {
    ok: true,
    backup: { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: envelope.data.exportedAt, sequences, history },
  };
}

/** JSON with object keys sorted, so equal content gives equal text whatever the key order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) sorted[k] = (v as Record<string, unknown>)[k];
      return sorted;
    }
    return v;
  });
}

/** The data already stored in the target namespace. */
export interface ExistingData {
  sequences: readonly Sequence[];
  sessions: readonly Session[];
  /** IDs of stored records that are damaged. An imported record never replaces them. */
  invalidIds: ReadonlySet<string>;
}

export interface ImportCounts {
  /** Records added with their own ID. */
  added: number;
  /** Same ID and same content as a stored record: not added. */
  duplicates: number;
  /** Same ID but different content: added as a copy with a new ID. */
  copies: number;
}

export interface ImportPlan {
  sequences: Sequence[];
  sessions: Session[];
  sequenceCounts: ImportCounts;
  sessionCounts: ImportCounts;
  /** Titles of sequences added as copies, so the user can find them. */
  copiedSequenceTitles: string[];
}

/** Decide what to add. Pure; `newId` gives a new UUID for each copy. */
export function planImport(backup: Backup, existing: ExistingData, newId: () => string): ImportPlan {
  const storedSequences = new Map(existing.sequences.map((s) => [s.id, canonicalJson(s)]));
  const storedSessions = new Map(existing.sessions.map((s) => [s.id, canonicalJson(s)]));
  // Content without the ID: a copy made by an earlier import of the same file counts as a duplicate.
  const withoutId = (r: object) => canonicalJson({ ...r, id: '' });
  // Content without the ID → the ID of the stored sequence with that content.
  const sequenceContents = new Map(existing.sequences.map((q) => [withoutId(q), q.id]));
  const sessionContents = new Set(existing.sessions.map(withoutId));
  const taken = new Set<string>([...storedSequences.keys(), ...storedSessions.keys(), ...existing.invalidIds]);
  const freshId = () => {
    let id = newId();
    while (taken.has(id)) id = newId();
    taken.add(id);
    return id;
  };

  const plan: ImportPlan = {
    sequences: [],
    sessions: [],
    sequenceCounts: { added: 0, duplicates: 0, copies: 0 },
    sessionCounts: { added: 0, duplicates: 0, copies: 0 },
    copiedSequenceTitles: [],
  };
  const sequenceIdMap = new Map<string, string>();

  for (const seq of backup.sequences) {
    const stored = storedSequences.get(seq.id);
    if (stored === undefined && !existing.invalidIds.has(seq.id)) {
      plan.sequences.push(seq);
      plan.sequenceCounts.added++;
    } else if (stored === canonicalJson(seq)) {
      plan.sequenceCounts.duplicates++;
    } else if (sequenceContents.has(withoutId(seq))) {
      // Already here under another ID: link history sessions to that copy.
      const existingId = sequenceContents.get(withoutId(seq));
      if (existingId !== undefined) sequenceIdMap.set(seq.id, existingId);
      plan.sequenceCounts.duplicates++;
    } else {
      const id = freshId();
      sequenceIdMap.set(seq.id, id);
      plan.sequences.push({ ...seq, id });
      plan.sequenceCounts.copies++;
      plan.copiedSequenceTitles.push(seq.title);
    }
  }

  // A history session keeps its link only to a sequence that exists after the import.
  const knownSequences = new Set([...storedSequences.keys(), ...plan.sequences.map((q) => q.id)]);
  for (const session of backup.history) {
    const stored = storedSessions.get(session.id);
    const target = session.sequenceId === null ? null : (sequenceIdMap.get(session.sequenceId) ?? session.sequenceId);
    const linked = target !== null && knownSequences.has(target) ? target : null;
    if (stored === undefined && !existing.invalidIds.has(session.id)) {
      plan.sessions.push({ ...session, sequenceId: linked });
      plan.sessionCounts.added++;
    } else if (stored === canonicalJson(session) || sessionContents.has(withoutId({ ...session, sequenceId: linked }))) {
      plan.sessionCounts.duplicates++;
    } else {
      plan.sessions.push({ ...session, id: freshId(), sequenceId: linked });
      plan.sessionCounts.copies++;
    }
  }
  return plan;
}
