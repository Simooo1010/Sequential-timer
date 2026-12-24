import { planSnapshotSchema, type Draft, type PlanSnapshot } from '../../domain/schema';

/**
 * Share a sequence as a link, with no server: the plan is packed into the part
 * of the address after "#", which browsers never send over the network.
 *
 * A link is UNTRUSTED input. It is size-limited, parsed as plain JSON and
 * checked with the same strict plan rules as the rest of the app. Notes are
 * not shared. The receiver always sees a preview first.
 */
const VERSION = 1;
/** Longest accepted packed text. 100 steps of 120 characters fit well below this. */
export const MAX_SHARE_CHARS = 24000;
const PACKED = /^[A-Za-z0-9_-]+$/;

type SharedStep = [name: string, kind: 'w' | 'b', seconds: number];
interface Shared {
  v: number;
  t: string;
  m: 'a' | 'm';
  s: SharedStep[];
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Pack a plan (title, mode, steps) into URL-safe text. */
export function encodeShare(plan: Pick<Draft, 'title' | 'transitionMode' | 'activities'>): string {
  const shared: Shared = {
    v: VERSION,
    t: plan.title.trim(),
    m: plan.transitionMode === 'automatic' ? 'a' : 'm',
    s: plan.activities.map((a) => [a.name.trim(), a.kind === 'break' ? 'b' : 'w', a.durationSeconds]),
  };
  return toBase64Url(new TextEncoder().encode(JSON.stringify(shared)));
}

export type DecodeResult = { ok: true; plan: PlanSnapshot } | { ok: false; reason: 'empty' | 'tooLong' | 'invalid' };

/** Unpack and validate text from a link. Never throws. */
export function decodeShare(packed: string | null, newId: () => string = () => crypto.randomUUID()): DecodeResult {
  if (!packed) return { ok: false, reason: 'empty' };
  if (packed.length > MAX_SHARE_CHARS) return { ok: false, reason: 'tooLong' };
  if (!PACKED.test(packed)) return { ok: false, reason: 'invalid' };
  try {
    const raw: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(packed)));
    if (typeof raw !== 'object' || raw === null) return { ok: false, reason: 'invalid' };
    const { v, t, m, s } = raw as Record<string, unknown>;
    if (v !== VERSION || typeof t !== 'string' || (m !== 'a' && m !== 'm') || !Array.isArray(s)) return { ok: false, reason: 'invalid' };
    const activities: unknown[] = [];
    for (const item of s as unknown[]) {
      if (!Array.isArray(item) || item.length !== 3) return { ok: false, reason: 'invalid' };
      const [name, kind, seconds] = item as unknown[];
      if (kind !== 'w' && kind !== 'b') return { ok: false, reason: 'invalid' };
      activities.push({ id: newId(), name, kind: kind === 'b' ? 'break' : 'work', durationSeconds: seconds });
      if (activities.length > 1000) return { ok: false, reason: 'invalid' };
    }
    const parsed = planSnapshotSchema.safeParse({ title: t, transitionMode: m === 'a' ? 'automatic' : 'manual', activities });
    return parsed.success ? { ok: true, plan: parsed.data } : { ok: false, reason: 'invalid' };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

/** Full link for a plan, for the address the app runs at now (any "#..." is dropped). */
export function shareUrl(baseHref: string, plan: Pick<Draft, 'title' | 'transitionMode' | 'activities'>): string {
  const base = baseHref.split('#')[0] ?? baseHref;
  return `${base}#/import?d=${encodeShare(plan)}`;
}

/** A new draft from an imported plan. The caller stores it as a NEW draft. */
export function draftFromShared(plan: PlanSnapshot, now: number, newId: () => string): Draft {
  return {
    schemaVersion: 1,
    id: newId(),
    sequenceId: null,
    title: plan.title,
    activities: plan.activities.map((a) => ({ ...a, id: newId() })),
    transitionMode: plan.transitionMode,
    updatedAt: now,
  };
}
