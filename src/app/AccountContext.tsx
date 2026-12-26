import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { appFirebaseMode, type FirebaseMode } from '../account/config';
import { currentRuntime } from '../platform/runtime';
import { createFirebaseService, type AccountService, type AccountUser } from '../account/service';

/**
 * Account state for the whole app (build step 5). `off` when Firebase is not
 * configured in this build: the app then works as a guest only.
 */
export type AccountState =
  | { status: 'off' }
  | { status: 'loading' }
  /** Firebase could not load (for example offline on the first visit). The app works as a guest. */
  | { status: 'unavailable' }
  | { status: 'signed-out'; service: AccountService }
  | { status: 'signed-in'; service: AccountService; user: AccountUser };

const AccountContext = createContext<AccountState>({ status: 'off' });

const HINT_KEY = 'stepclock.lastAccount';

/**
 * The account that was signed in at the last visit (a hint only). It lets the
 * app open the right local data before Firebase has answered, so a first
 * visit does not wait behind a spinner. The real state always replaces it.
 */
export function readAccountHint(): string | null {
  try {
    return localStorage.getItem(HINT_KEY);
  } catch {
    return null;
  }
}

function writeAccountHint(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(HINT_KEY, uid);
    else localStorage.removeItem(HINT_KEY);
  } catch {
    /* storage blocked: the app just waits for Firebase as before */
  }
}

const defaultMode: FirebaseMode = appFirebaseMode(import.meta.env, currentRuntime());

export function AccountProvider({ children, mode = defaultMode }: { children: ReactNode; mode?: FirebaseMode }) {
  const [state, setState] = useState<AccountState>(mode.kind === 'off' ? { status: 'off' } : { status: 'loading' });

  useEffect(() => {
    if (mode.kind === 'off') return;
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    createFirebaseService(mode).then(
      (service) => {
        if (cancelled) return;
        unsubscribe = service.onUserChanged((user) => {
          writeAccountHint(user ? user.uid : null);
          setState(user ? { status: 'signed-in', service, user } : { status: 'signed-out', service });
        });
      },
      () => {
        if (!cancelled) setState({ status: 'unavailable' });
      },
    );
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [mode]);

  return <AccountContext.Provider value={state}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountState {
  return useContext(AccountContext);
}

/** The signed-in account ID, or null for the guest namespace. */
export function useAccountId(): string | null {
  const state = useAccount();
  return state.status === 'signed-in' ? state.user.uid : null;
}
