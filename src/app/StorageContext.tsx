import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { GUEST, openStorage, type NamespaceStore, type Storage } from '../storage';

/**
 * Opens the local IndexedDB storage once and gives screens the guest
 * namespace (accounts arrive in step 5). Screens show a clear message when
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
  const [state, setState] = useState<StorageState>({ status: 'loading' });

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

  return <StorageContext.Provider value={state}>{children}</StorageContext.Provider>;
}

export function useStorage(): StorageState {
  return useContext(StorageContext);
}
