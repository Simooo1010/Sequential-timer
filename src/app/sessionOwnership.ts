/**
 * Which browser tab "owns" the active session (several tabs can be open on
 * the same device). Storage already rejects a stale write from the other tab
 * (revision check), so no data is lost. This module only stops two tabs from
 * both acting on the session: the tab that is not the owner shows the session
 * read-only and can take control.
 *
 * Rules (BroadcastChannel; no leader election server):
 * - A new tab asks "who owns?". If an owner answers, the new tab is read-only.
 *   If nobody answers within ASK_TIMEOUT_MS, it becomes the owner.
 * - "Take control" tells every other tab to become read-only.
 * - When the owner tab closes, it says so. The other tabs wait a short random
 *   time; the first one to claim wins.
 * Without BroadcastChannel (old browsers) every tab is an owner: the revision
 * check in storage remains the safety net.
 */

export type OwnershipMessage =
  | { type: 'whois'; from: string }
  | { type: 'owner'; from: string }
  | { type: 'claim'; from: string }
  | { type: 'released'; from: string }
  | { type: 'changed'; from: string };

export interface ChannelLike {
  postMessage(message: OwnershipMessage): void;
  onmessage: ((event: { data: OwnershipMessage }) => void) | null;
  close(): void;
}

export const CHANNEL_NAME = 'sequential-timer-session-owner';
export const ASK_TIMEOUT_MS = 200;
export const TAKEOVER_JITTER_MS = 250;

export class SessionOwnership {
  private owner = true;
  private readonly listeners = new Set<() => void>();
  private readonly remoteChange = new Set<() => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    readonly tabId: string,
    private readonly channel: ChannelLike | null,
    private readonly random: () => number = Math.random,
  ) {
    if (!channel) return;
    channel.onmessage = (event) => {
      this.receive(event.data);
    };
    // Optimistic owner until another tab answers (a single tab never waits).
    channel.postMessage({ type: 'whois', from: tabId });
  }

  isOwner(): boolean {
    return this.owner;
  }

  /** Subscribe to owner/read-only changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Subscribe to "the session was changed by another tab". */
  onRemoteChange(listener: () => void): () => void {
    this.remoteChange.add(listener);
    return () => {
      this.remoteChange.delete(listener);
    };
  }

  /** This tab takes control; every other tab becomes read-only. */
  takeControl(): void {
    this.setOwner(true);
    this.channel?.postMessage({ type: 'claim', from: this.tabId });
  }

  /** Tell the other tabs that this tab stored a change. */
  announceChange(): void {
    this.channel?.postMessage({ type: 'changed', from: this.tabId });
  }

  /** The tab is closing: let another tab take over. */
  release(): void {
    if (this.owner) this.channel?.postMessage({ type: 'released', from: this.tabId });
  }

  close(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (this.channel) this.channel.onmessage = null;
    this.channel?.close();
  }

  private setOwner(next: boolean): void {
    if (this.owner === next) return;
    this.owner = next;
    for (const l of this.listeners) l();
  }

  private receive(message: OwnershipMessage): void {
    if (message.from === this.tabId) return;
    switch (message.type) {
      case 'whois':
        if (this.owner) this.channel?.postMessage({ type: 'owner', from: this.tabId });
        break;
      case 'owner':
      case 'claim':
        // Another tab owns the session now: cancel any pending takeover.
        for (const t of this.timers) clearTimeout(t);
        this.timers = [];
        this.setOwner(false);
        break;
      case 'released':
        // Election: a random delay; the first tab to claim wins, the others see its claim.
        this.timers.push(
          setTimeout(() => {
            if (!this.owner) this.takeControl();
          }, this.random() * TAKEOVER_JITTER_MS),
        );
        break;
      case 'changed':
        for (const l of this.remoteChange) l();
        break;
    }
  }
}

let shared: SessionOwnership | null = null;

/** The one instance for this tab. */
export function sessionOwnership(): SessionOwnership {
  if (!shared) {
    const channel =
      typeof BroadcastChannel === 'undefined' ? null : (new BroadcastChannel(CHANNEL_NAME) as unknown as ChannelLike);
    shared = new SessionOwnership(crypto.randomUUID(), channel);
  }
  return shared;
}
