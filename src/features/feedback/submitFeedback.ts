import { appFirebaseMode } from '../../account/config';
import { appVersion } from '../../platform/version';
import { currentRuntime } from '../../platform/runtime';

export const FEEDBACK_MIN = 3;
export const FEEDBACK_MAX = 2000;
export const CONTACT_MAX = 200;
const COOLDOWN_MS = 30_000;
const LAST_KEY = 'stepclock.feedbackAt';

export interface FeedbackInput {
  message: string;
  contact: string;
  lang: 'en' | 'it';
  /** Route the user was on, for example "/plan". */
  screen: string;
}

export type FeedbackResult = 'sent' | 'too-short' | 'too-soon' | 'unavailable' | 'failed';

/** The technical details that go with a message. The dialog shows the same list to the user. */
export function feedbackDetails(lang: 'en' | 'it', screen: string) {
  return {
    app: appVersion().slice(0, 20),
    runtime: currentRuntime() === 'tauri' ? ('tauri' as const) : ('web' as const),
    lang,
    screen: screen.slice(0, 40),
    agent: (typeof navigator === 'undefined' ? '' : navigator.userAgent).slice(0, 300),
  };
}

function recentlySent(): boolean {
  try {
    const last = Number(localStorage.getItem(LAST_KEY));
    return Number.isFinite(last) && Date.now() - last < COOLDOWN_MS;
  } catch {
    return false;
  }
}

/**
 * Store one feedback message in Firestore (collection `feedback`, create-only
 * by the security rules). Works without an account. A named Firebase app is
 * used so it never clashes with the account service.
 */
export async function submitFeedback(input: FeedbackInput): Promise<FeedbackResult> {
  const message = input.message.trim();
  if (message.length < FEEDBACK_MIN) return 'too-short';
  if (recentlySent()) return 'too-soon';
  const mode = appFirebaseMode(import.meta.env, currentRuntime());
  if (mode.kind !== 'project') return 'unavailable';
  try {
    const [{ initializeApp, getApps, getApp }, fs] = await Promise.all([import('firebase/app'), import('firebase/firestore')]);
    const app = getApps().some((a) => a.name === 'feedback') ? getApp('feedback') : initializeApp(mode.options, 'feedback');
    const db = fs.getFirestore(app);
    const contact = input.contact.trim().slice(0, CONTACT_MAX);
    await fs.setDoc(fs.doc(db, 'feedback', crypto.randomUUID()), {
      message: message.slice(0, FEEDBACK_MAX),
      ...(contact ? { contact } : {}),
      ...feedbackDetails(input.lang, input.screen),
      createdAt: fs.serverTimestamp(),
    });
    try {
      localStorage.setItem(LAST_KEY, String(Date.now()));
    } catch {
      /* storage may be blocked; the cooldown is a convenience */
    }
    return 'sent';
  } catch {
    return 'failed';
  }
}
