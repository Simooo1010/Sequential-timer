/**
 * "Store first, then show": the UI must acknowledge a session change only
 * after it is committed (docs/SPEC.md section 5.4). These helpers run an
 * engine result through storage and give the new session back only when the
 * transaction has completed. On a storage error the promise rejects and the
 * caller keeps showing the previous, still-stored session.
 */
import type { Session } from '../domain/schema';
import type { EngineResult } from '../engine/session';

export interface SessionWriter {
  start(session: Session): Promise<void>;
  commit(session: Session): Promise<void>;
}

export async function commitResult(writer: SessionWriter, result: EngineResult): Promise<EngineResult> {
  if (result.ok) await writer.commit(result.session);
  return result;
}

export async function startAndStore(writer: SessionWriter, result: EngineResult): Promise<EngineResult> {
  if (result.ok) await writer.start(result.session);
  return result;
}
