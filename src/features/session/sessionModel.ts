/**
 * Session screen view model (sub-step 3d). Pure functions on top of the
 * engine view (src/engine/view.ts) and recovery (src/engine/recovery.ts).
 */
import type { Session } from '../../domain/schema';
import { currentVisit } from '../../engine/session';
import { LIMITS } from '../../domain/schema';
import type { RecoveryAssessment } from '../../engine/recovery';
import type { SessionView } from '../../engine/view';

/** The session screen saves the "last seen" time this often while it is open. */
export const LAST_SEEN_INTERVAL_MS = 5_000;

/**
 * A reload a few seconds after the last save is not "time away": ask only when
 * more than two save intervals passed, or when the clock looks wrong.
 */
export const RECOVERY_PROMPT_MIN_AWAY_MS = 2 * LAST_SEEN_INTERVAL_MS;

/** Quick choices for Add time at 00:00 (SPEC: +1 min, +5 min, or custom whole minutes up to 24 h). */
export const QUICK_ADD_MINUTES = [1, 5] as const;
export const MAX_ADD_MINUTES = LIMITS.maxAddSeconds / 60;

/**
 * Review nit N6 (SPEC 5.4): in automatic mode the next activity can be one
 * that was already completed (after Back). At zero the session then waits at
 * 00:00 as a revisit instead of starting it. The handoff names it as a revisit.
 */
export function nextIsRevisit(view: SessionView): boolean {
  const next = view.next;
  if (!next) return false;
  return view.session.visits.some((v) => v.activityId === next.id && v.outcome === 'completed');
}

/** Custom Add time: whole minutes from 1 to 1,440 (24 h). Returns seconds, or null when not valid. */
export function parseAddMinutes(text: string): number | null {
  const v = text.trim();
  if (!/^\d{1,4}$/.test(v)) return null;
  const minutes = Number(v);
  if (minutes < 1 || minutes > MAX_ADD_MINUTES) return null;
  return minutes * 60;
}

/** Countdown display "mm:ss", or "h:mm:ss" from one hour (design system number formats). */
export function formatCountdown(totalSeconds: number): string {
  const t = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${String(m).padStart(2, '0')}:${s}`;
}

/** Split for the spoken countdown ("3 minutes 42 seconds left"). */
export function countdownParts(totalSeconds: number): { hours: number; minutes: number; seconds: number } {
  const t = Math.max(0, Math.floor(totalSeconds));
  return { hours: Math.floor(t / 3600), minutes: Math.floor((t % 3600) / 60), seconds: t % 60 };
}

/**
 * Reference time for recovery after the app was closed: the saved "last
 * seen" time of this session. Without one (for example the app closed before
 * the first save), fall back to the last stored change of the session.
 */
export function recoveryReference(session: Session, lastSeenAt: number | null): number {
  return lastSeenAt ?? session.updatedAt;
}

/** Show the recovery dialog only for a real time away or a clock that looks wrong. */
export function needsRecoveryPrompt(assessment: RecoveryAssessment): boolean {
  if (assessment.kind !== 'choice') return false;
  return assessment.discrepancyFlagged || assessment.estimatedAwayMs > RECOVERY_PROMPT_MIN_AWAY_MS;
}

/** When the running visit reaches zero (or never, if nothing runs). */
export function crossingAt(s: Session): number {
  const v = currentVisit(s);
  return v && v.runStartedAt !== null ? v.runStartedAt + v.allottedMs - v.elapsedMs : Number.MAX_SAFE_INTEGER;
}

/** True when the engine moved the session forward on its own (an activity reached zero). */
export function crossed(before: Session, after: Session): boolean {
  return before.state !== after.state || before.currentIndex !== after.currentIndex || before.visits.length !== after.visits.length;
}

/** True when a write failed because the device storage is full. */
export function isStorageFullError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { name?: unknown; code?: unknown };
  return e.name === 'QuotaExceededError' || e.code === 22 || e.name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** The message key for a failed session change. */
export function sessionErrorKey(error: 'command' | 'stale' | 'full'): string {
  if (error === 'stale') return 'ui.session.staleSession';
  return error === 'full' ? 'ui.session.storageFull' : 'ui.session.commandFailed';
}
