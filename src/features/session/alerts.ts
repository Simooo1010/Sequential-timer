/**
 * Activity-end alerts (SPEC 5.1 and 5.2): a short tone and a system
 * notification, each with its own switch (Settings), both on by default.
 * - Permission is asked in context (when a session starts), never on load.
 * - A denied or missing permission never blocks the timer.
 * - No invented alerts: after sleep or closure the app shows the state on
 *   return but does not play or notify for activities that ended meanwhile.
 * No package and no audio file: the tone is generated with WebAudio.
 */

/**
 * The longest gap between two checks that still counts as "the app was
 * running". A background tab slows timers (Chrome: about once per second,
 * and about once per minute after 5 minutes hidden), so the gap can reach
 * about 60 s while the app is still alive. Sleep or a closed app gives a
 * longer gap, or no earlier check at all.
 */
export const MAX_LIVE_GAP_MS = 65_000;

/**
 * Alert only for an activity end the app saw while it was running: the end
 * happened after the previous check, and the gap since that check is short
 * enough (a slowed background tab, not sleep). The first check time is when
 * the app (or screen) opened, so an end during closure never alerts.
 */
export function shouldAlert(crossingAt: number, seenAt: number, previousCheckAt: number): boolean {
  return crossingAt >= previousCheckAt && seenAt >= crossingAt && seenAt - previousCheckAt <= MAX_LIVE_GAP_MS;
}

/**
 * Decides "live" once per crossing and keeps it until that crossing is stored
 * (review of PR #26). A tick that sees the crossing may not store it (a save
 * is still running, or it fails); a later tick must not then count the same
 * end as "seen late" and drop its alert. At most one alert per crossing.
 */
export class CrossingAlerts {
  private key: string | null = null;
  private live = false;
  private alerted = false;

  /** Record that a check saw this crossing. The first check for a key decides. */
  observe(key: string, crossingAt: number, seenAt: number, previousCheckAt: number): void {
    if (key === this.key) return;
    this.key = key;
    this.live = shouldAlert(crossingAt, seenAt, previousCheckAt);
    this.alerted = false;
  }

  /** The crossing with this key was stored. True once, when its alert should play. */
  stored(key: string): boolean {
    if (key !== this.key || !this.live || this.alerted) return false;
    this.alerted = true;
    return true;
  }
}

/** Identifies one crossing: the session, the visit that reaches zero and when. */
export function crossingKey(sessionId: string, visitCount: number, currentIndex: number, at: number): string {
  return `${sessionId}:${String(visitCount)}:${String(currentIndex)}:${String(at)}`;
}

type AudioContextCtor = new () => AudioContext;

let sharedAudio: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (sharedAudio) return sharedAudio;
  // Older Safari only has the prefixed constructor; the types say AudioContext always exists.
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  sharedAudio = new Ctor();
  return sharedAudio;
}

/**
 * Create and resume the one audio context inside a user gesture (the Start
 * session click). iPhone Safari keeps audio silent unless the context was
 * started by a gesture; the end tone then reuses this context.
 */
export function primeAudio(): void {
  try {
    const ctx = audioContext();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    // Audio is optional.
  }
}

/** Two short, soft beeps. Fails silently when audio is not available or not allowed. */
export function playEndTone(): void {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const beep = (start: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + 0.3);
    };
    beep(0);
    beep(0.35);
  } catch {
    // Audio is optional.
  }
}

export type NotificationState = 'granted' | 'denied' | 'default' | 'unsupported';

export function notificationState(): NotificationState {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

/** Ask for permission in context (session start). Never throws; never blocks the caller. */
export async function requestNotificationPermission(): Promise<NotificationState> {
  if (notificationState() !== 'default') return notificationState();
  try {
    return await Notification.requestPermission();
  } catch {
    return notificationState();
  }
}

/** Show a notification when allowed. Fails silently otherwise. */
export function showNotification(title: string, body: string): void {
  if (notificationState() !== 'granted') return;
  try {
    new Notification(title, { body, tag: 'sequential-timer-activity-end' });
  } catch {
    // Some platforms allow notifications only through a service worker; the timer still works.
  }
}

/** Play the enabled activity-end alerts: each one follows its own switch (Settings). */
export function alertActivityEnd(
  switches: { sound: boolean; notifications: boolean },
  text: { title: string; body: string },
): void {
  if (switches.sound) playEndTone();
  if (switches.notifications) showNotification(text.title, text.body);
}
