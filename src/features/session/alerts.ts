/**
 * Activity-end alerts (SPEC 5.1 and 5.2): a short tone and a system
 * notification, each with its own switch (Settings), both on by default.
 * - Permission is asked in context (when a session starts), never on load.
 * - A denied or missing permission never blocks the timer.
 * - No invented alerts: after sleep or closure the app shows the state on
 *   return but does not play or notify for activities that ended meanwhile.
 * No package and no audio file: the tone is generated with WebAudio.
 */

/** A crossing seen more than this long after it happened (sleep, background tab) gets no alert. */
export const LIVE_ALERT_WINDOW_MS = 2_000;

/** Alert only for an activity end the app saw happen live. */
export function shouldAlert(crossingAt: number, seenAt: number): boolean {
  return seenAt >= crossingAt && seenAt - crossingAt <= LIVE_ALERT_WINDOW_MS;
}

type AudioContextCtor = new () => AudioContext;

/** Two short, soft beeps. Fails silently when audio is not available or not allowed. */
export function playEndTone(): void {
  try {
    // Older Safari only has the prefixed constructor; the types say AudioContext always exists.
    const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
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
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1_500);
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
