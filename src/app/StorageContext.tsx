import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { GUEST, accountNamespace, openStorage, type NamespaceStore, type Storage } from '../storage';
import { readAccountHint, useAccount } from './AccountContext';

/**
 * Opens the local IndexedDB storage once and gives screens the namespace of
 * the signed-in account, or the guest namespace when signed out (step 5).
 * While accounts are still loading, screens open the data of the last known
 * account (a small hint kept at the last visit), or the guest data on a first
 * visit, so they need not wait for Firebase. Screens show a clear message when
 * storage cannot open (for example, blocked in a private window).
 */
export type StorageState =
  | { status: 'loading' }
  | { status: 'ready'; storage: Storage; store: NamespaceStore }
  | { status: 'error' }
  /** Another tab opened a newer database version: this tab must reload. */
  | { status: 'closed' };

const StorageContext = createContext<StorageState>({ status: 'loading' });

export function StorageProvider({ children }: { children: ReactNode }) {
  const [opened, setState] = useState<StorageState>({ status: 'loading' });
  const account = useAccount();

  useEffect(() => {
    let cancelled = false;
    let opened: Storage | null = null;
    openStorage(undefined, () => {
      if (!cancelled) setState({ status: 'closed' });
    }).then(
      (storage) => {
        if (cancelled) {
          storage.close();
          return;
        }
        opened = storage;
        setState({ status: 'ready', storage, store: storage.namespace(GUEST) });
      },
      () => {
        if (!cancelled) setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, []);

  const accountId = account.status === 'signed-in' ? account.user.uid : null;
  const accountLoading = account.status === 'loading';
  const state = useMemo<StorageState>(() => {
    if (opened.status !== 'ready') return opened;
    // While Firebase answers, open the data of the last known account (or the
    // guest). A signed-in user is never shown guest data; if the answer
    // differs from the hint, the namespace switches as soon as it arrives.
    const id = accountLoading ? readAccountHint() : accountId;
    const ns = id === null ? GUEST : accountNamespace(id);
    return { status: 'ready', storage: opened.storage, store: opened.storage.namespace(ns) };
  }, [opened, accountId, accountLoading]);

  return <StorageContext.Provider value={state}>{children}</StorageContext.Provider>;
}

export function useStorage(): StorageState {
  return useContext(StorageContext);
}
