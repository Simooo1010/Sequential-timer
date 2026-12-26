/**
 * Firebase configuration (build step 5). Only the project
 * `sequential-timer-3e8b8` is allowed (owner decision, 2026-11-08).
 *
 * - `VITE_FIREBASE_EMULATOR=1`: use the local Auth and Firestore emulators
 *   (tests and development). No real project is contacted.
 * - Otherwise the public web config comes from `VITE_FIREBASE_API_KEY`,
 *   `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` and
 *   `VITE_FIREBASE_APP_ID`. These values are public identifiers, not secrets.
 * - Without them, accounts are off and the app works as before (guest only).
 */
export const FIREBASE_PROJECT_ID = 'sequential-timer-3e8b8';

export interface FirebaseWebOptions {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export type FirebaseMode =
  | { kind: 'off' }
  | { kind: 'emulator'; options: FirebaseWebOptions; host: string; authPort: number; firestorePort: number }
  | { kind: 'project'; options: FirebaseWebOptions };

export type EnvLike = Readonly<Record<string, string | boolean | undefined>>;

function text(env: EnvLike, key: string): string {
  const v = env[key];
  return typeof v === 'string' ? v.trim() : '';
}

export function firebaseMode(env: EnvLike): FirebaseMode {
  if (text(env, 'VITE_FIREBASE_EMULATOR') === '1') {
    return {
      kind: 'emulator',
      options: {
        apiKey: 'emulator-api-key',
        authDomain: 'localhost',
        projectId: FIREBASE_PROJECT_ID,
        appId: 'emulator-app',
      },
      host: '127.0.0.1',
      authPort: 9099,
      firestorePort: 8080,
    };
  }
  const options: FirebaseWebOptions = {
    apiKey: text(env, 'VITE_FIREBASE_API_KEY'),
    authDomain: text(env, 'VITE_FIREBASE_AUTH_DOMAIN'),
    projectId: text(env, 'VITE_FIREBASE_PROJECT_ID'),
    appId: text(env, 'VITE_FIREBASE_APP_ID'),
  };
  if (!options.apiKey || !options.authDomain || !options.appId) return { kind: 'off' };
  // Never talk to another Firebase project.
  if (options.projectId !== FIREBASE_PROJECT_ID) return { kind: 'off' };
  return { kind: 'project', options };
}

/**
 * Public web config of the same Firebase project, built into the Windows app (not secrets: they
 * are the same values the website serves to every visitor). The desktop build has no Vercel
 * environment, so it falls back to these.
 */
export const DESKTOP_FIREBASE_OPTIONS: FirebaseWebOptions = {
  apiKey: 'AIzaSyDL00BGHk6D2RQDC-INNe11zUbvyi2i9cI',
  authDomain: 'sequential-timer-3e8b8.firebaseapp.com',
  projectId: FIREBASE_PROJECT_ID,
  appId: '1:1072439211600:web:d2306199c891f3fffdc355',
};

/** Config for this app: the build's own values, or the built-in ones in the Windows app. */
export function appFirebaseMode(env: EnvLike, runtime: 'web' | 'tauri'): FirebaseMode {
  const mode = firebaseMode(env);
  if (mode.kind === 'off' && runtime === 'tauri') return { kind: 'project', options: DESKTOP_FIREBASE_OPTIONS };
  return mode;
}
