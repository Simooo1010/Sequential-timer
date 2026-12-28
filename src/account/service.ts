import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseMode, FirebaseWebOptions } from './config';
import { prefersRedirect, shouldFallbackToRedirect } from './errors';
import { googleIdTokenFromBrowser } from './desktopGoogle';
import { currentRuntime } from '../platform/runtime';

/**
 * The signed-in user as the app needs it. The Firebase user object stays
 * inside this module.
 */
const REDIRECT_FLAG = 'stepclock.googleRedirect';

/** True in an installed app window (home-screen app), where popups cannot open. */
function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
}

export interface AccountUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  /** Sign-in methods linked to the account. */
  hasPassword: boolean;
  hasGoogle: boolean;
}

export interface AccountService {
  /** Calls `listener` now and on every sign-in, sign-out or token change. Returns an unsubscribe function. */
  onUserChanged(listener: (user: AccountUser | null) => void): () => void;
  signUp(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** TV sign-in confirmed on the phone (see src/tvpair). */
  signInWithCustomToken(token: string): Promise<void>;
  sendVerification(): Promise<void>;
  /** Reload the user from the server (for example after the user opened the verification link). */
  reload(): Promise<AccountUser | null>;
  resetPassword(email: string): Promise<void>;
  /** Continue with Google (popup, or redirect on phones or when the popup is blocked). */
  signInWithGoogle(): Promise<void>;
  /** Link Google to the signed-in account. */
  linkGoogle(): Promise<void>;
  /** Error left by a Google redirect that just returned, or null. Read once at start. */
  takeRedirectError(): Promise<unknown>;
  /** Check the password again (required right before account deletion). With `null`, check with Google instead. */
  reauthenticate(password: string | null): Promise<void>;
  /** Delete the sign-in identity. Needs a recent sign-in. */
  deleteIdentity(): Promise<void>;
  /** For sync (step 5d). */
  firestore(): Firestore;
  /** Web sign-in page for the Windows app: sign in with Google in a popup and return the Google ID token. */
  googleIdTokenForDesktop(): Promise<string>;
  /** Current Firebase ID token, for the app's own server functions (AI). */
  idToken(): Promise<string>;
  /** The sealed (server-encrypted) AI key in the user's private document, or null. */
  readAiKey(): Promise<string | null>;
  writeAiKey(sealed: string | null): Promise<void>;
}

/**
 * In an installed app window the sign-in uses a full-page redirect. Safari loses its result
 * when the auth domain is another site, so there the handler is served from the app's own
 * address (see the /__/auth/ rewrite in vercel.json). Normal tabs keep the default domain.
 */
function authOptions(mode: Exclude<FirebaseMode, { kind: 'off' }>): FirebaseWebOptions {
  const own = location.host;
  if (mode.kind === 'project' && isStandalone() && /\.vercel\.app$/.test(own)) {
    return { ...mode.options, authDomain: own };
  }
  return mode.options;
}

/**
 * Create the Firebase-backed service. Firebase is loaded only when accounts
 * are configured, so the guest-only app does not download it.
 */
export async function createFirebaseService(mode: Exclude<FirebaseMode, { kind: 'off' }>): Promise<AccountService> {
  const [{ initializeApp }, authModule, firestoreModule] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
    import('firebase/firestore'),
  ]);
  const app: FirebaseApp = initializeApp(authOptions(mode));
  const auth: Auth = authModule.getAuth(app);
  const db: Firestore = firestoreModule.getFirestore(app);
  if (mode.kind === 'emulator') {
    authModule.connectAuthEmulator(auth, `http://${mode.host}:${String(mode.authPort)}`, { disableWarnings: true });
    firestoreModule.connectFirestoreEmulator(db, mode.host, mode.firestorePort);
  }
  const toUser = (
    u: { uid: string; email: string | null; emailVerified: boolean; providerData: readonly { providerId: string }[] } | null,
  ): AccountUser | null =>
    u
      ? {
          uid: u.uid,
          email: u.email ?? '',
          emailVerified: u.emailVerified,
          hasPassword: u.providerData.some((p) => p.providerId === 'password'),
          hasGoogle: u.providerData.some((p) => p.providerId === 'google.com'),
        }
      : null;
  const google = () => {
    const provider = new authModule.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return provider;
  };
  const viaPopupOrRedirect = async (
    popup: (provider: InstanceType<typeof authModule.GoogleAuthProvider>) => Promise<unknown>,
    redirect: (provider: InstanceType<typeof authModule.GoogleAuthProvider>) => Promise<never>,
  ): Promise<void> => {
    const provider = google();
    const viaRedirect = async () => {
      // Remember the attempt: if the page comes back with no session, say so (see redirectResult).
      try {
        localStorage.setItem(REDIRECT_FLAG, '1');
      } catch {
        // Storage blocked: the attempt just cannot be reported afterwards.
      }
      await redirect(provider);
    };
    if (prefersRedirect(isStandalone())) {
      await viaRedirect();
      return;
    }
    try {
      await popup(provider);
    } catch (error) {
      if (!shouldFallbackToRedirect(error)) throw error;
      await viaRedirect();
    }
  };
  // A redirect sign-in ends on a fresh page load; its result (or error) is read once here.
  // The Windows app never uses a redirect (and its web view cannot load Firebase's redirect helper).
  const desktop = currentRuntime() === 'tauri';
  const browserCredential = async () => authModule.GoogleAuthProvider.credential(await googleIdTokenFromBrowser());
  const redirectResult = (desktop ? Promise.resolve(null) : authModule.getRedirectResult(auth)).then(
    (result) => {
      let attempted = false;
      try {
        attempted = localStorage.getItem(REDIRECT_FLAG) !== null;
        localStorage.removeItem(REDIRECT_FLAG);
      } catch {
        // Storage blocked: no report.
      }
      // An attempt that returns with no result and no user means the browser dropped the session.
      if (attempted && !result && !auth.currentUser) {
        return Object.assign(new Error('Redirect returned without a session'), { code: 'app/no-redirect-session' });
      }
      return null;
    },
    (error: unknown) => {
      try {
        localStorage.removeItem(REDIRECT_FLAG);
      } catch {
        // ignore
      }
      return error;
    },
  );

  return {
    onUserChanged(listener) {
      return authModule.onIdTokenChanged(auth, (u) => {
        listener(toUser(u));
      });
    },
    async signUp(email, password) {
      const cred = await authModule.createUserWithEmailAndPassword(auth, email.trim(), password);
      await authModule.sendEmailVerification(cred.user);
    },
    async signIn(email, password) {
      await authModule.signInWithEmailAndPassword(auth, email.trim(), password);
    },
    async signInWithCustomToken(token) {
      await authModule.signInWithCustomToken(auth, token);
    },
    async signOut() {
      await authModule.signOut(auth);
    },
    async sendVerification() {
      if (auth.currentUser) await authModule.sendEmailVerification(auth.currentUser);
    },
    async reload() {
      const u = auth.currentUser;
      if (!u) return null;
      await authModule.reload(u);
      // Refresh the ID token so the new email_verified claim reaches Firestore rules.
      await u.getIdToken(true);
      return toUser(auth.currentUser);
    },
    async resetPassword(email) {
      await authModule.sendPasswordResetEmail(auth, email.trim());
    },
    async signInWithGoogle() {
      if (desktop) {
        await authModule.signInWithCredential(auth, await browserCredential());
        return;
      }
      return viaPopupOrRedirect(
        (p) => authModule.signInWithPopup(auth, p),
        (p) => authModule.signInWithRedirect(auth, p),
      );
    },
    async linkGoogle() {
      const u = auth.currentUser;
      if (!u) throw Object.assign(new Error('Not signed in'), { code: 'auth/requires-recent-login' });
      if (desktop) {
        await authModule.linkWithCredential(u, await browserCredential());
        return;
      }
      return viaPopupOrRedirect(
        (p) => authModule.linkWithPopup(u, p),
        (p) => authModule.linkWithRedirect(u, p),
      );
    },
    async googleIdTokenForDesktop() {
      const result = await authModule.signInWithPopup(auth, google());
      const idToken = authModule.GoogleAuthProvider.credentialFromResult(result)?.idToken;
      if (!idToken) throw Object.assign(new Error('No Google token'), { code: 'auth/operation-not-allowed' });
      return idToken;
    },
    takeRedirectError() {
      return redirectResult;
    },
    async reauthenticate(password) {
      const u = auth.currentUser;
      if (!u?.email) throw Object.assign(new Error('Not signed in'), { code: 'auth/requires-recent-login' });
      if (password === null) {
        if (desktop) {
          await authModule.reauthenticateWithCredential(u, await browserCredential());
          return;
        }
        await authModule.reauthenticateWithPopup(u, google());
        return;
      }
      await authModule.reauthenticateWithCredential(u, authModule.EmailAuthProvider.credential(u.email, password));
    },
    async deleteIdentity() {
      const u = auth.currentUser;
      if (!u) throw Object.assign(new Error('Not signed in'), { code: 'auth/requires-recent-login' });
      await authModule.deleteUser(u);
    },
    firestore() {
      return db;
    },
    async idToken() {
      const u = auth.currentUser;
      if (!u) throw new Error('signed-out');
      return u.getIdToken();
    },
    async readAiKey() {
      const u = auth.currentUser;
      if (!u) return null;
      const snap = await firestoreModule.getDoc(firestoreModule.doc(db, 'users', u.uid, 'private', 'aiKey'));
      const sealed: unknown = snap.exists() ? snap.data().sealed : null;
      return typeof sealed === 'string' ? sealed : null;
    },
    async writeAiKey(sealed) {
      const u = auth.currentUser;
      if (!u) throw new Error('signed-out');
      const ref = firestoreModule.doc(db, 'users', u.uid, 'private', 'aiKey');
      if (sealed === null) await firestoreModule.deleteDoc(ref);
      else await firestoreModule.setDoc(ref, { sealed, updatedAt: firestoreModule.serverTimestamp() });
    },
  };
}
