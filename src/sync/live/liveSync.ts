import { canonicalJson } from '../../backup/backup';
import { isActive, type Session } from '../../domain/schema';
import type { VersionedSession } from '../../storage';
import type { KeyValueStore } from '../../app/preferences';
import { LIVE_GRACE_MS, expiryOf, isOfferable, joinSkew, type DeviceLabel, type LiveDoc } from './liveDoc';
import type { LiveRemote } from './liveRemote';

/**
 * Keeps one running session in step across the devices of an account
 * (docs: docs/SHARED-SESSION.md). The local store stays the source of
 * truth for this device: the timer never waits for the network. Every change
 * made here is published afterwards; every accepted change from another
 * device is applied to the local store verbatim, so records are identical on
 * all devices. Pure TypeScript: no React, no Firestore import.
 */

export interface LiveStorePort {
  getActive(): Promise<VersionedSession | null>;
  commit(next: Session, base: VersionedSession): Promise<VersionedSession>;
  /** Store a session that is running on another device as this device's active session. */
  adopt(session: Session): Promise<VersionedSession>;
  saveLastSeen(sessionId: string, at: number): Promise<void>;
}

export interface LiveEnv {
  remote: LiveRemote;
  store: LiveStorePort;
  kv: KeyValueStore | null;
  uid: string;
  deviceId: string;
  label: DeviceLabel;
  now?: () => number;
  /** This device's own tab may act (not another tab of the same browser). */
  isOwner?: () => boolean;
  /** The local session changed because of the cloud: screens must load it again. */
  onApplied?: () => void;
}

export type LiveNotice = 'changed' | 'occupied' | null;

export interface LiveView {
  /** The cloud answered recently (not from cache). */
  connected: boolean;
  /** A session running on another device that this device can join. */
  offer: { sessionId: string; label: DeviceLabel; title: string } | null;
  /** The active session of this device is the shared one. */
  shared: boolean;
  /** Who plays alerts for the shared session: this device or another one. */
  alertsOn: 'self' | DeviceLabel | null;
  notice: LiveNotice;
}

interface LocalShare {
  sessionId: string;
  seq: number;
  /** now_in_session_clock = Date.now() + skew */
  skew: number;
}

const INITIAL: LiveView = { connected: false, offer: null, shared: false, alertsOn: null, notice: null };

export class LiveSync {
  private doc: LiveDoc | null = null;
  private connected = false;
  private local: LocalShare | null = null;
  private dirty = false;
  private readonly localOnly = new Set<string>();
  private dismissed: string | null = null;
  private notice: LiveNotice = null;
  private offset: number | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private stop: (() => void) | null = null;
  private view: LiveView = INITIAL;
  private readonly listeners = new Set<() => void>();
  private lastPresence = 0;
  /** Number of other devices seen in the last 14 days; null until the cloud answered (then we publish, to be safe). */
  private others: number | null = null;
  private stopOthers: (() => void) | null = null;
  /** A change was made while no other device was known: publish it as soon as one appears. */
  private held = false;
  private stopped = false;

  constructor(private readonly env: LiveEnv) {
    this.local = this.readLocal();
    this.offset = this.readOffset();
  }

  private now(): number {
    return this.env.now ? this.env.now() : Date.now();
  }
  private get key(): string {
    return `step-clock.live.${this.env.uid}`;
  }
  private readLocal(): LocalShare | null {
    try {
      const raw = this.env.kv?.getItem(this.key);
      const v: unknown = raw ? JSON.parse(raw) : null;
      if (v && typeof v === 'object') {
        const { sessionId, seq, skew } = v as Record<string, unknown>;
        if (typeof sessionId === 'string' && typeof seq === 'number' && typeof skew === 'number') return { sessionId, seq, skew };
      }
    } catch {
      /* unreadable: start without a share record */
    }
    return null;
  }
  private writeLocal(next: LocalShare | null): void {
    this.local = next;
    try {
      if (next) this.env.kv?.setItem(this.key, JSON.stringify(next));
      else this.env.kv?.setItem(this.key, '');
    } catch {
      /* storage blocked: the share record lives in memory only */
    }
  }
  private readOffset(): number | null {
    try {
      const raw = this.env.kv?.getItem(`${this.key}.offset`);
      const n = raw ? Number(raw) : NaN;
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }

  /** The clock to use for this session on this device. */
  sessionNow(sessionId: string | null): number {
    const skew = sessionId !== null && this.local?.sessionId === sessionId ? this.local.skew : 0;
    return this.now() + skew;
  }

  private shares(sessionId: string): boolean {
    return this.local?.sessionId === sessionId && !this.localOnly.has(sessionId);
  }

  getView(): LiveView {
    return this.view;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private publishView(active: Session | null): void {
    const d = this.doc;
    const leaderDoc = active !== null && this.shares(active.id) && d !== null && d.session.id === active.id ? d : null;
    const shared = leaderDoc !== null;
    const offer =
      !active && d && isOfferable(d, this.now() + (this.offset ?? 0)) && this.dismissed !== `${d.session.id}:${String(d.seq)}`
        ? { sessionId: d.session.id, label: d.deviceLabel, title: d.session.plan.title }
        : null;
    const next: LiveView = {
      connected: this.connected,
      offer,
      shared,
      alertsOn: leaderDoc ? (leaderDoc.deviceId === this.env.deviceId ? 'self' : leaderDoc.deviceLabel) : null,
      notice: this.notice,
    };
    const a = this.view;
    if (a.connected === next.connected && a.shared === next.shared && a.alertsOn === next.alertsOn && a.notice === next.notice && a.offer?.sessionId === next.offer?.sessionId && a.offer?.label === next.offer?.label) return;
    this.view = next;
    for (const l of this.listeners) l();
  }

  // ---- lifecycle ---------------------------------------------------------

  start(): void {
    this.stopped = false;
    void this.refreshPresence();
    // Saves writes: with no other device in the last 14 days, a running session is not published.
    // When another device shows up (even mid-session), the held session is published at once.
    this.stopOthers = this.env.remote.watchOthers(
      (count) => {
        const appeared = count > 0 && (this.others ?? 0) === 0;
        this.others = count;
        if (appeared && this.held) this.enqueue(() => this.publishHeld());
      },
      () => {
        this.others = null;
      },
      () => this.now() + (this.offset ?? 0),
    );
    this.stop = this.env.remote.subscribe(
      (doc, info) => {
        this.connected = !info.fromCache;
        if (info.pending) return; // echo of a write in progress; the acknowledged version follows
        this.doc = doc;
        this.enqueue(() => this.reconcile());
      },
      () => {
        this.connected = false;
        this.enqueue(async () => {
          this.publishView(await this.env.store.getActive().then((a) => a?.session ?? null).catch(() => null));
        });
      },
    );
  }

  close(): void {
    this.stopped = true;
    this.stop?.();
    this.stop = null;
    this.stopOthers?.();
    this.stopOthers = null;
  }

  /** Call when the app comes back to the front or the network returns. */
  poke(): void {
    if (this.now() - this.lastPresence > 30 * 60_000) void this.refreshPresence();
    this.enqueue(() => this.reconcile());
  }

  private async refreshPresence(): Promise<void> {
    this.lastPresence = this.now();
    try {
      const offset = await this.env.remote.presence(this.env.label);
      if (offset !== null) {
        this.offset = offset;
        try {
          this.env.kv?.setItem(`${this.key}.offset`, String(offset));
        } catch {
          /* kept in memory */
        }
      }
    } catch {
      /* offline: the last known offset stays */
    }
  }

  private enqueue(work: () => Promise<void>): void {
    this.chain = this.chain.then(work, work).catch(() => undefined);
  }

  // ---- called by the timer code -----------------------------------------

  /** After every local commit of the active session (start, command, step end, end). */
  afterCommit(session: Session): void {
    if (this.stopped || this.localOnly.has(session.id)) return;
    this.dirty = true;
    if (this.others === 0 && !this.shares(session.id) && isActive(session.state)) {
      // Nobody else to tell: keep it on this device, publish when another device appears.
      this.held = true;
      return;
    }
    this.enqueue(() => this.publish(session));
  }

  private async publishHeld(): Promise<void> {
    this.held = false;
    const active = (await this.env.store.getActive().catch(() => null))?.session;
    if (active && !this.localOnly.has(active.id)) await this.publish(active);
  }

  /** May this device store (and publish) the end of a step now? */
  mayStoreCrossing(session: Session, crossingAt: number): boolean {
    if (!this.shares(session.id) || !this.connected || !this.doc) return true;
    if (this.doc.deviceId === this.env.deviceId) return true;
    return this.sessionNow(session.id) >= crossingAt + LIVE_GRACE_MS;
  }

  /** Another device stores the step end: show it from the time, without saving it. */
  showsUnstoredCrossing(session: Session, crossingAt: number): boolean {
    return !this.mayStoreCrossing(session, crossingAt);
  }

  // ---- offer -------------------------------------------------------------

  dismissOffer(): void {
    if (this.doc) this.dismissed = `${this.doc.session.id}:${String(this.doc.seq)}`;
    this.enqueue(() => this.reconcile());
  }

  dismissNotice(): void {
    this.notice = null;
    this.enqueue(() => this.reconcile());
  }

  /** "Continue here": join the running session. */
  claim(): Promise<'ok' | 'gone' | 'failed'> {
    const run = async (): Promise<'ok' | 'gone' | 'failed'> => {
      const d = this.doc;
      if (!d || !isOfferable(d, this.now() + (this.offset ?? 0))) return 'gone';
      if (this.offset === null) await this.refreshPresence();
      const own = this.offset ?? 0;
      const skew = joinSkew(own, d);
      const session = d.session;
      try {
        const res = await this.env.remote.publish(
          { session, expectedSeq: d.seq, domainAtSend: this.now() + skew, expiresAt: expiryOf(session, this.now() + skew, own - skew) },
          this.now() + own,
        );
        if (!res.ok) {
          if (res.reason === 'changed') this.doc = res.current;
          await this.reconcile();
          return 'gone';
        }
        const stored = await this.env.store.adopt(session);
        this.writeLocal({ sessionId: session.id, seq: res.doc.seq, skew });
        this.dirty = false;
        this.notice = null;
        await this.env.store.saveLastSeen(session.id, this.now() + skew).catch(() => undefined);
        this.env.onApplied?.();
        this.publishView(stored.session);
        return 'ok';
      } catch {
        return 'failed';
      }
    };
    const result = this.chain.then(run, run);
    this.chain = result.catch(() => undefined);
    return result;
  }

  // ---- internals ---------------------------------------------------------

  private async publish(session: Session): Promise<void> {
    if (this.stopped) return;
    const own = this.offset ?? 0;
    const id = session.id;
    const skew = this.local?.sessionId === id ? this.local.skew : 0;
    const expectedSeq = this.local?.sessionId === id ? this.local.seq : 0;
    const clock = this.now() + skew;
    try {
      const res = await this.env.remote.publish(
        { session, expectedSeq, domainAtSend: clock, expiresAt: expiryOf(session, clock, own - skew) },
        this.now() + own,
      );
      if (res.ok) {
        this.writeLocal({ sessionId: id, seq: res.doc.seq, skew });
        this.dirty = false;
        this.doc = res.doc;
        this.connected = true;
        this.publishView((await this.env.store.getActive().catch(() => null))?.session ?? (isActive(session.state) ? session : null));
        return;
      }
      if (res.reason === 'occupied') {
        this.localOnly.add(id);
        this.dirty = false;
        this.notice = 'occupied';
        this.doc = res.current;
      } else {
        this.doc = res.current;
      }
      await this.reconcile();
    } catch (error) {
      const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
      if (code === 'permission-denied') {
        // The cloud refused (for example the security rules are not published yet): this session stays on this device, quietly.
        this.localOnly.add(id);
        this.dirty = false;
      } else {
        this.connected = false; // offline: keep running, publish again later
      }
      this.publishView((await this.env.store.getActive().catch(() => null))?.session ?? null);
    }
  }

  private async reconcile(): Promise<void> {
    if (this.stopped) return;
    if (this.env.isOwner && !this.env.isOwner()) return;
    const active = await this.env.store.getActive().catch(() => null);
    const mine = active?.session ?? null;
    const d = this.doc;
    if (d === null) {
      if (this.local && !mine) this.writeLocal(null);
      this.publishView(mine);
      return;
    }
    if (mine && mine.id === d.session.id) {
      const share = this.local?.sessionId === mine.id ? this.local : null;
      const seq = share?.seq ?? 0;
      if (d.seq > seq) {
        const same = canonicalJson(d.session) === canonicalJson(mine);
        if (!same && d.deviceId === this.env.deviceId && this.dirty) {
          // The echo of our own earlier write arrived before the answer to it; the newer local change is still queued.
          this.writeLocal({ sessionId: mine.id, seq: d.seq, skew: share?.skew ?? 0 });
        } else {
          if (!same && active) {
            if (this.dirty) this.notice = 'changed';
            await this.env.store.commit(d.session, active).catch(() => undefined);
            this.env.onApplied?.();
          }
          this.writeLocal({ sessionId: mine.id, seq: d.seq, skew: share?.skew ?? 0 });
          this.dirty = false;
        }
      } else if (this.dirty && this.connected) {
        this.enqueue(() => this.publish(mine));
      }
    } else if (mine) {
      // Another session holds the slot (or this one never reached it): try to publish, or stay local.
      if (this.local?.sessionId !== mine.id && !this.localOnly.has(mine.id) && !this.dirty) {
        this.dirty = true;
        this.enqueue(() => this.publish(mine));
      }
    }
    const nowActive = (await this.env.store.getActive().catch(() => null))?.session ?? null;
    this.publishView(nowActive);
  }
}
