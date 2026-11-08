/**
 * Recovery after app closure, sleep or an unreliable clock (docs/SPEC.md
 * section 5.4; decision log 2026-11-07). The engine never applies the time
 * away by itself: it returns an estimate and two choices, and records the
 * user's choice in the session. Pure: no clock, no I/O.
 */
import type { Session } from '../domain/schema';
import { advance, currentVisit, type EngineContext } from './session';

/** A difference between two clocks above this value is flagged. */
export const DISCREPANCY_THRESHOLD_MS = 60_000;

export type RecoveryChoice = 'apply-estimate' | 'resume-from-saved';

export type RecoveryAssessment =
  | { kind: 'none'; reason: 'not-running' }
  | {
      kind: 'choice';
      /** Last trustworthy time: the last saved state, or the trusted clock while running. */
      referenceAt: number;
      now: number;
      /** Estimated time away. 0 when the clock is behind the reference. */
      estimatedAwayMs: number;
      clockWentBackward: boolean;
      /** True when the clock moved backward or a running-time discrepancy is over 60 s. */
      discrepancyFlagged: boolean;
      /** The text must say the estimate can be wrong if the device clock changed. */
      uncertain: true;
      choices: readonly RecoveryChoice[];
      /** What each choice would produce, so the screen can show the result before the user decides. */
      preview: Record<RecoveryChoice, Session>;
    };

/** Compare a trusted elapsed-time clock with the wall clock while the app runs. */
export function checkClockDiscrepancy(trustedNow: number, wallNow: number): { discrepancyMs: number; flagged: boolean } {
  const discrepancyMs = wallNow - trustedNow;
  return { discrepancyMs, flagged: Math.abs(discrepancyMs) > DISCREPANCY_THRESHOLD_MS };
}

/**
 * Assess a session against the current wall time.
 *
 * - After closure: `referenceAt` = the last time the app was seen running.
 *   The caller must persist this "last seen" time regularly while the app is
 *   open (for example every few seconds). Do NOT pass `session.updatedAt`:
 *   it changes only on commands and crossings, so "Resume from last saved
 *   state" would drop real work time done while the app was open.
 * - Clock jump while running: `referenceAt` = the trusted clock reading, `now` = wall clock.
 *
 * Only a running session needs a choice. A paused session stays paused and a
 * waiting session waits, so they return `none`.
 */
export function assessRecovery(
  session: Session,
  referenceAt: number,
  ctx: EngineContext,
  extraDiscrepancyFlag = false,
): RecoveryAssessment {
  // Bring the session up to the reference time first: those crossings are trustworthy.
  const atReference = advance(session, { ...ctx, now: referenceAt });
  if (atReference.state !== 'running') return { kind: 'none', reason: 'not-running' };
  const clockWentBackward = ctx.now < referenceAt;
  return {
    kind: 'choice',
    referenceAt,
    now: ctx.now,
    estimatedAwayMs: Math.max(0, ctx.now - referenceAt),
    clockWentBackward,
    discrepancyFlagged: clockWentBackward || extraDiscrepancyFlag,
    uncertain: true,
    choices: ['apply-estimate', 'resume-from-saved'],
    preview: {
      'apply-estimate': applyRecovery(session, referenceAt, 'apply-estimate', ctx),
      'resume-from-saved': applyRecovery(session, referenceAt, 'resume-from-saved', ctx),
    },
  };
}

/**
 * Apply the user's choice.
 * - apply-estimate: count the time away. Automatic mode moves through all
 *   elapsed activities (and can complete the plan); manual mode stops at the
 *   first zero.
 * - resume-from-saved: continue from the state at `referenceAt`; the time
 *   away is not counted.
 * Both choices are recorded in `session.recoveries`; no visit is deleted.
 */
export function applyRecovery(
  session: Session,
  referenceAt: number,
  choice: RecoveryChoice,
  ctx: EngineContext,
): Session {
  const now = ctx.now;
  // apply-estimate counts the time away. With a clock behind the reference the
  // estimate is 0, so both choices continue from the state at `referenceAt`.
  const countsTimeAway = choice === 'apply-estimate' && now >= referenceAt;
  let s: Session;
  if (countsTimeAway) {
    s = advance(session, { ...ctx, now });
  } else {
    s = advance(session, { ...ctx, now: referenceAt });
    const v = currentVisit(s);
    if (s.state === 'running' && v && v.runStartedAt !== null) {
      // Shift the running segment so the elapsed time at `now` equals the
      // elapsed time at `referenceAt`: time already counted is kept, the time
      // away is not added, and the countdown keeps moving from `now`.
      v.runStartedAt += now - referenceAt;
    }
  }
  s.recoveries.push({
    at: now,
    savedAt: referenceAt,
    estimatedAwayMs: Math.max(0, now - referenceAt),
    choice,
  });
  s.updatedAt = Math.max(s.updatedAt, now);
  return s;
}
