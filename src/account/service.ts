import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseMode } from './config';

/**
 * The signed-in user as the app needs it. The Firebase user object stays
 * inside this module.
 */
export interface AccountUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AccountService {
  /** Calls `listener` now and on every sign-in, sign-out or token change. Returns an unsubscribe function. */
  onUserChanged(listener: (user: AccountUser | null) => void): () => void;
  signUp(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  sendVerification(): Promise<void>;
  /** Reload the user from the server (for example after the user opened the verification link). */
  reload(): Promise<AccountUser | null>;
  resetPassword(email: string): Promise<void>;
  /** Check the password again (required right before account deletion). */
  reauthenticate(password: string): Promise<void>;
  /** Delete the sign-in identity. Needs a recent sign-in. */
  deleteIdentity(): Promise<void>;
  /** For sync (step 5d). */
  firestore(): Firestore;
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
  const app: FirebaseApp = initializeApp(mode.options);
  const auth: Auth = authModule.getAuth(app);
  const db: Firestore = firestoreModule.getFirestore(app);
  if (mode.kind === 'emulator') {
    authModule.connectAuthEmulator(auth, `http://${mode.host}:${String(mode.authPort)}`, { disableWarnings: true });
    firestoreModule.connectFirestoreEmulator(db, mode.host, mode.firestorePort);
  }
  const toUser = (u: { uid: string; email: string | null; emailVerified: boolean } | null): AccountUser | null =>
    u ? { uid: u.uid, email: u.email ?? '', emailVerified: u.emailVerified } : null;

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
    async reauthenticate(password) {
      const u = auth.currentUser;
      if (!u?.email) throw Object.assign(new Error('Not signed in'), { code: 'auth/requires-recent-login' });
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
  };
}
