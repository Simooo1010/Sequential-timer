import { sessionSchema, type Session } from '../../../src/domain/schema';
import type { EngineContext, EngineResult } from '../../../src/engine/session';
import { idFactory } from './fixtures';

/** A fake clock: tests set and move the time explicitly. No real timers. */
export class FakeClock {
  now: number;
  readonly newId: () => string;
  constructor(start = 1_700_000_000_000) {
    this.now = start;
    this.newId = idFactory();
  }
  tick(ms: number): this {
    this.now += ms;
    return this;
  }
  set(ms: number): this {
    this.now = ms;
    return this;
  }
  get ctx(): EngineContext {
    return { now: this.now, newId: this.newId };
  }
}

export function must(result: EngineResult): Session {
  if (!result.ok) throw new Error(`Engine error: ${result.error}`);
  // Every session the engine produces must satisfy the stored-session schema.
  const parsed = sessionSchema.safeParse(result.session);
  if (!parsed.success) throw new Error(`Engine produced an invalid session: ${parsed.error.message}`);
  return result.session;
}

export const S = 1000;
export const MIN = 60 * S;
export const HOUR = 60 * MIN;
