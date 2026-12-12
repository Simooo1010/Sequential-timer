/**
 * Pure timer engine. No I/O and no real clock: every command receives the
 * current time (`ctx.now`, epoch ms) and an ID generator. Each command returns
 * a new session object; the input is never changed.
 *
 * Rules: docs/SPEC.md section 5.4 and docs/IMPLEMENTATION-PROPOSAL.md.
 */
import {
  LIMITS,
  activityListSchema,
  isActive,
  planSnapshotSchema,
  type Activity,
  type PlanSnapshot,
  type Session,
  type Visit,
  type WaitReason,
} from '../domain/schema';

export interface EngineContext {
  /** Current time in epoch milliseconds, from a trusted elapsed-time source. */
  now: number;
  newId: () => string;
}

export type EngineError =
  | 'invalid-plan'
  | 'invalid-state'
  | 'no-previous'
  | 'invalid-add-time'
  | 'invalid-edit';

export type EngineResult = { ok: true; session: Session } | { ok: false; error: EngineError };

export type BackMode = 'resume' | 'restart';

const ok = (session: Session): EngineResult => ({ ok: true, session });
const fail = (error: EngineError): EngineResult => ({ ok: false, error });

// ---------------------------------------------------------------------------
// Read helpers
// ---------------------------------------------------------------------------

export function currentActivity(s: Session): Activity {
  const activity = s.plan.activities[s.currentIndex];
  if (!activity) throw new Error('Session index outside the plan');
  return activity;
}

/** The visit in progress (running or paused), or null when waiting or ended. */
export function currentVisit(s: Session): Visit | null {
  const last = s.visits.at(-1);
  return last && last.outcome === null ? last : null;
}

/** Unpaused milliseconds of a visit at `now`. A clock that moved backward never makes it negative. */
export function visitElapsedMs(v: Visit, now: number): number {
  if (v.runStartedAt === null) return v.elapsedMs;
  return v.elapsedMs + Math.max(0, now - v.runStartedAt);
}

export function visitRemainingMs(v: Visit, now: number): number {
  return Math.max(0, v.allottedMs - visitElapsedMs(v, now));
}

function lastVisitOf(s: Session, activityId: string): Visit | undefined {
  return s.visits.findLast((v) => v.activityId === activityId);
}

// ---------------------------------------------------------------------------
// Internal state changes (operate on a private copy)
// ---------------------------------------------------------------------------

function copy(s: Session): Session {
  return structuredClone(s);
}

function openVisit(s: Session, activity: Activity, allottedMs: number, at: number, ctx: EngineContext): void {
  s.visits.push({
    id: ctx.newId(),
    activityId: activity.id,
    kind: activity.kind,
    allottedMs,
    elapsedMs: 0,
    runStartedAt: at,
    startedAt: at,
    endedAt: null,
    outcome: null,
  });
  s.state = 'running';
  s.waitReason = null;
}

function closeVisit(v: Visit, at: number, outcome: NonNullable<Visit['outcome']>, early = false): void {
  v.elapsedMs = outcome === 'completed' && !early ? v.allottedMs : Math.min(v.allottedMs, visitElapsedMs(v, at));
  v.runStartedAt = null;
  // If the clock moved backward, an end time is never earlier than the start.
  v.endedAt = Math.max(at, v.startedAt);
  v.outcome = outcome;
}

/**
 * Time to give an activity when the user moves forward to it. An unfinished
 * activity (left by Back, or skipped) resumes its remaining time; a new
 * activity starts with its full planned duration. (A completed activity is
 * handled in `enterForward`: it waits at 00:00 like any revisit.)
 * Note: the remaining time of an unfinished visit wins over a later edit of
 * that activity's duration.
 */
function forwardAllottedMs(s: Session, activity: Activity): number {
  const last = lastVisitOf(s, activity.id);
  if (last && last.outcome !== 'completed') {
    const remaining = last.allottedMs - last.elapsedMs;
    if (remaining > 0) return remaining;
  }
  return activity.durationSeconds * 1000;
}

function enterForward(s: Session, index: number, at: number, ctx: EngineContext): void {
  const activity = s.plan.activities[index];
  if (!activity) {
    s.state = 'completed';
    s.waitReason = null;
    s.endedAt = Math.max(at, s.startedAt);
    return;
  }
  s.currentIndex = index;
  if (lastVisitOf(s, activity.id)?.outcome === 'completed') {
    // Moving forward into an activity that was already completed (after a chain
    // of Back): it is a revisit, so it waits at 00:00 for Add time, Restart or
    // Continue to next instead of silently running again.
    s.state = 'waiting';
    s.waitReason = 'revisit-finished';
    return;
  }
  openVisit(s, activity, forwardAllottedMs(s, activity), at, ctx);
}

/** After the current activity finished or was skipped at `at`. */
function afterActivity(s: Session, at: number, reason: Extract<WaitReason, 'finished' | 'skipped'>, ctx: EngineContext): void {
  const nextIndex = s.currentIndex + 1;
  if (nextIndex >= s.plan.activities.length) {
    // The session reached its end. It counts as completed even if some activities were skipped.
    s.state = 'completed';
    s.waitReason = null;
    s.endedAt = Math.max(at, s.startedAt);
  } else if (s.plan.transitionMode === 'automatic') {
    enterForward(s, nextIndex, at, ctx);
  } else {
    s.state = 'waiting';
    s.waitReason = reason;
  }
}

/**
 * Process every zero crossing up to `now`, in order. Automatic mode moves
 * through all elapsed activities (each one starts exactly at the previous
 * deadline, so no time is lost or counted twice) and can complete the whole
 * plan. Manual mode stops at the first zero. A paused session does not change.
 */
function advanceInPlace(s: Session, now: number, ctx: EngineContext): void {
  for (;;) {
    if (s.state !== 'running') return;
    const v = currentVisit(s);
    if (!v || v.runStartedAt === null) return;
    const deadline = v.runStartedAt + (v.allottedMs - v.elapsedMs);
    if (now < deadline) return;
    closeVisit(v, deadline, 'completed');
    afterActivity(s, deadline, 'finished', ctx);
  }
}

function finish(s: Session, now: number): EngineResult {
  s.updatedAt = Math.max(s.updatedAt, now);
  return ok(s);
}

/** Copy, then bring the session up to date with `now`. */
function prepare(session: Session, ctx: EngineContext): Session {
  const s = copy(session);
  advanceInPlace(s, ctx.now, ctx);
  return s;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export interface StartOptions {
  sequenceId: string | null;
  deviceId: string;
}

/** Start a session from a plan. The plan is validated and frozen as a snapshot. */
export function startSession(plan: PlanSnapshot, options: StartOptions, ctx: EngineContext): EngineResult {
  const parsed = planSnapshotSchema.safeParse(plan);
  if (!parsed.success) return fail('invalid-plan');
  const snapshot = structuredClone(parsed.data);
  const first = snapshot.activities[0];
  if (!first) return fail('invalid-plan');
  const s: Session = {
    schemaVersion: 1,
    id: ctx.newId(),
    sequenceId: options.sequenceId,
    deviceId: options.deviceId,
    plan: snapshot,
    state: 'running',
    waitReason: null,
    currentIndex: 0,
    visits: [],
    startedAt: ctx.now,
    endedAt: null,
    updatedAt: ctx.now,
    recoveries: [],
  };
  openVisit(s, first, first.durationSeconds * 1000, ctx.now, ctx);
  return ok(s);
}

/** Bring the session up to date with `ctx.now` (zero crossings, automatic advance). */
export function advance(session: Session, ctx: EngineContext): Session {
  const s = prepare(session, ctx);
  const changed =
    s.state !== session.state || s.currentIndex !== session.currentIndex || s.visits.length !== session.visits.length;
  if (changed) s.updatedAt = Math.max(s.updatedAt, ctx.now);
  return s;
}

export function pause(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  const v = currentVisit(s);
  if (s.state !== 'running' || !v) return fail('invalid-state');
  v.elapsedMs = Math.min(v.allottedMs, visitElapsedMs(v, ctx.now));
  v.runStartedAt = null;
  s.state = 'paused';
  return finish(s, ctx.now);
}

export function resume(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  const v = currentVisit(s);
  if (s.state !== 'paused' || !v) return fail('invalid-state');
  v.runStartedAt = ctx.now;
  s.state = 'running';
  return finish(s, ctx.now);
}

/** Record the current visit as skipped. Automatic mode moves on at once; manual mode waits for Start next. */
export function skip(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  const v = currentVisit(s);
  if ((s.state !== 'running' && s.state !== 'paused') || !v) return fail('invalid-state');
  closeVisit(v, ctx.now, 'skipped');
  afterActivity(s, ctx.now, 'skipped', ctx);
  return finish(s, ctx.now);
}

/**
 * Mark the current visit as completed early: it counts as completed, with the
 * actual time spent (not the planned time). Then it moves on like a finish.
 */
export function completeEarly(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  const v = currentVisit(s);
  if ((s.state !== 'running' && s.state !== 'paused') || !v) return fail('invalid-state');
  closeVisit(v, ctx.now, 'completed', true);
  afterActivity(s, ctx.now, 'finished', ctx);
  return finish(s, ctx.now);
}

/** Start next (manual mode) and Continue to next (revisited finished activity). */
export function startNext(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  if (s.state !== 'waiting') return fail('invalid-state');
  enterForward(s, s.currentIndex + 1, ctx.now, ctx);
  return finish(s, ctx.now);
}

/**
 * Go back. While an activity runs or is paused, Back goes to the previous
 * activity and records the current visit as interrupted. While the session
 * waits after an activity finished or was skipped, Back returns to that
 * activity. A completed activity is revisited at 00:00 and waits for Add time,
 * Restart or Continue to next. An unfinished activity resumes its remaining
 * time by default, or restarts with mode 'restart'.
 */
export function back(session: Session, ctx: EngineContext, mode: BackMode = 'resume'): EngineResult {
  const s = prepare(session, ctx);
  if (!isActive(s.state)) return fail('invalid-state');
  const returnsToFinished = s.state === 'waiting' && s.waitReason !== 'revisit-finished';
  const target = returnsToFinished ? s.currentIndex : s.currentIndex - 1;
  const activity = s.plan.activities[target];
  if (target < 0 || !activity) return fail('no-previous');

  const v = currentVisit(s);
  if (v) closeVisit(v, ctx.now, 'interrupted');
  s.currentIndex = target;

  const last = lastVisitOf(s, activity.id);
  if (mode === 'restart') {
    openVisit(s, activity, activity.durationSeconds * 1000, ctx.now, ctx);
  } else if (!last || last.outcome === 'completed') {
    s.state = 'waiting';
    s.waitReason = 'revisit-finished';
  } else {
    const remaining = last.allottedMs - last.elapsedMs;
    openVisit(s, activity, remaining > 0 ? remaining : activity.durationSeconds * 1000, ctx.now, ctx);
  }
  return finish(s, ctx.now);
}

/** Restart the current activity with its full planned duration. Earlier visits stay in history. */
export function restart(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  if (!isActive(s.state)) return fail('invalid-state');
  const v = currentVisit(s);
  if (v) closeVisit(v, ctx.now, 'interrupted');
  const activity = currentActivity(s);
  openVisit(s, activity, activity.durationSeconds * 1000, ctx.now, ctx);
  return finish(s, ctx.now);
}

/**
 * Add whole seconds (1 s to 24 h). While running or paused, the current
 * visit gets longer. While waiting at 00:00 (finished or revisited), a new
 * visit of the added length starts. While waiting after a Skip, the new visit
 * gets the skipped activity's remaining time plus the added time.
 */
export function addTime(session: Session, seconds: number, ctx: EngineContext): EngineResult {
  if (!Number.isInteger(seconds) || seconds < LIMITS.minAddSeconds || seconds > LIMITS.maxAddSeconds) {
    return fail('invalid-add-time');
  }
  const s = prepare(session, ctx);
  if (!isActive(s.state)) return fail('invalid-state');
  const v = currentVisit(s);
  if (v) {
    v.allottedMs += seconds * 1000;
  } else {
    const activity = currentActivity(s);
    const last = lastVisitOf(s, activity.id);
    const remaining = s.waitReason === 'skipped' && last ? Math.max(0, last.allottedMs - last.elapsedMs) : 0;
    openVisit(s, activity, remaining + seconds * 1000, ctx.now, ctx);
  }
  return finish(s, ctx.now);
}

/** End the session early. It stays in history as a partial session. */
export function endEarly(session: Session, ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  if (!isActive(s.state)) return fail('invalid-state');
  const v = currentVisit(s);
  if (v) closeVisit(v, ctx.now, 'interrupted');
  s.state = 'ended-early';
  s.waitReason = null;
  s.endedAt = Math.max(ctx.now, s.startedAt);
  return finish(s, ctx.now);
}

/**
 * Replace the activities after the current one (edit, add, remove, reorder).
 * Only the session snapshot changes: completed visits and the saved sequence
 * stay as they are. An upcoming activity that already has a visit (the user
 * went back past it) can be moved, but not edited or removed, so its history
 * keeps the name, note, type and planned time it ran with (step 3f review N1).
 */
export function editUpcoming(session: Session, upcoming: readonly Activity[], ctx: EngineContext): EngineResult {
  const s = prepare(session, ctx);
  if (!isActive(s.state)) return fail('invalid-state');
  const kept = s.plan.activities.slice(0, s.currentIndex + 1);
  const parsed = activityListSchema.safeParse([...kept, ...upcoming]);
  if (!parsed.success) return fail('invalid-edit');
  const newIds = new Set(parsed.data.map((a) => a.id));
  if (s.visits.some((v) => !newIds.has(v.activityId))) return fail('invalid-edit');
  const before = new Map(s.plan.activities.map((a) => [a.id, a]));
  const visited = new Set(s.visits.map((v) => v.activityId));
  const same = (a: Activity, b: Activity) =>
    a.name === b.name && a.note === b.note && a.kind === b.kind && a.durationSeconds === b.durationSeconds;
  for (const a of parsed.data) {
    const old = before.get(a.id);
    if (visited.has(a.id) && old && !same(a, old)) return fail('invalid-edit');
  }
  s.plan.activities = parsed.data;
  return finish(s, ctx.now);
}
