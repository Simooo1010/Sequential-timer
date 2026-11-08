/**
 * "Store first, then show": the UI must acknowledge a session change only
 * after it is committed (docs/SPEC.md section 5.4). These helpers run an
 * engine result through storage and give the new session back only when the
 * transaction has completed. On a storage error the promise rejects and the
 * caller keeps showing the previous, still-stored session.
 */
import type { Session } from '../domain/schema';
import type { EngineError, EngineResult } from '../engine/session';
import type { VersionedSession } from './db';

export interface SessionWriter {
  start(session: Session): Promise<VersionedSession>;
  commit(next: Session, base: VersionedSession): Promise<VersionedSession>;
}

export type StoredResult = { ok: true; stored: VersionedSession } | { ok: false; error: EngineError };

/** Apply an engine result to the stored `base`; returns the new stored session after the commit. */
export async function commitResult(
  writer: SessionWriter,
  base: VersionedSession,
  result: EngineResult,
): Promise<StoredResult> {
  if (!result.ok) return result;
  return { ok: true, stored: await writer.commit(result.session, base) };
}

export async function startAndStore(writer: SessionWriter, result: EngineResult): Promise<StoredResult> {
  if (!result.ok) return result;
  return { ok: true, stored: await writer.start(result.session) };
}
