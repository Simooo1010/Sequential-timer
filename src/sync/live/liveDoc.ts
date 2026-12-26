import { isActive, sessionSchema, type Session } from '../../domain/schema';
import { currentVisit, visitRemainingMs } from '../../engine/session';

/**
 * The running session shared between the devices of one account
 * (docs: docs/SHARED-SESSION.md). Pure helpers, no I/O.
 */

export type DeviceLabel = 'computer' | 'phone' | 'tablet';

/** One accepted version of the shared session, as read from the cloud. */
export interface LiveDoc {
  session: Session;
  /** 1, 2, 3 ... one per accepted write. */
  seq: number;
  deviceId: string;
  deviceLabel: DeviceLabel;
  /** Writer's session-clock time at send (epoch ms). */
  domainAtSend: number;
  ended: boolean;
  /** Server time after which another session may take the slot. */
  expiresAt: number;
  /** Server time of the write. 0 while the write is still pending (own write, not acknowledged). */
  updatedAt: number;
}

/** After this long without a published step end, any open device may publish it. */
export const LIVE_GRACE_MS = 5_000;
/** The slot of a session nobody touched stays reserved this long after its current step should have ended. */
export const LIVE_EXPIRY_EXTRA_MS = 12 * 60 * 60 * 1000;
/** Repeat the presence write after this long in the background. */
export const PRESENCE_REFRESH_MS = 30 * 60 * 1000;

const LABELS: readonly string[] = ['computer', 'phone', 'tablet'];

/** Read a cloud document as untrusted data. Returns null when it is not valid. */
export function parseLiveDoc(raw: Record<string, unknown>, toMs: (v: unknown) => number): LiveDoc | null {
  const { sessionId, payload, seq, deviceId, deviceLabel, domainAtSend, ended } = raw;
  if (typeof payload !== 'string' || typeof sessionId !== 'string') return null;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) return null;
  if (typeof deviceId !== 'string' || typeof deviceLabel !== 'string' || !LABELS.includes(deviceLabel)) return null;
  if (typeof domainAtSend !== 'number' || typeof ended !== 'boolean') return null;
  let json: unknown;
  try {
    json = JSON.parse(payload);
  } catch {
    return null;
  }
  const parsed = sessionSchema.safeParse(json);
  if (!parsed.success || parsed.data.id !== sessionId) return null;
  if (ended === isActive(parsed.data.state)) return null;
  return {
    session: parsed.data,
    seq,
    deviceId,
    deviceLabel: deviceLabel as DeviceLabel,
    domainAtSend,
    ended,
    expiresAt: toMs(raw['expiresAt']),
    updatedAt: toMs(raw['updatedAt']),
  };
}

/**
 * Server time after which the slot may be taken by another session: the time
 * the current step should end (all remaining steps in Automatic mode) plus 12
 * hours. `now` is the session clock; `serverMinusSession` converts to server time.
 */
export function expiryOf(session: Session, now: number, serverMinusSession: number): number {
  const v = currentVisit(session);
  let remaining = v ? visitRemainingMs(v, now) : 0;
  if (session.plan.transitionMode === 'automatic') {
    for (const a of session.plan.activities.slice(session.currentIndex + 1)) remaining += a.durationSeconds * 1000;
  }
  return now + serverMinusSession + remaining + LIVE_EXPIRY_EXTRA_MS;
}

/** Offset of the session clock to server time, from the document itself. */
export function sessionClockOffset(doc: LiveDoc): number {
  return doc.updatedAt > 0 ? doc.updatedAt - doc.domainAtSend : 0;
}

/** Another device can offer this session: active and not expired (server time estimate `serverNow`). */
export function isOfferable(doc: LiveDoc, serverNow: number): boolean {
  return !doc.ended && isActive(doc.session.state) && (doc.expiresAt === 0 || doc.expiresAt > serverNow);
}

/** Clock skew for a device that joins: session clock to this device's clock. now_in_session_clock = Date.now() + skew. */
export function joinSkew(ownOffset: number, doc: LiveDoc): number {
  return ownOffset - sessionClockOffset(doc);
}

export function deviceLabelFromAgent(agent: string, touch: boolean): DeviceLabel {
  if (/iPad|Tablet/i.test(agent) || (/Macintosh/.test(agent) && touch)) return 'tablet';
  if (/iPhone|Android.*Mobile|Mobile/i.test(agent)) return 'phone';
  if (/Android/i.test(agent)) return 'tablet';
  return 'computer';
}
