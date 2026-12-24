import { useEffect } from 'react';

/** Sets the page title to "<screen> · Step Clock". */
export function useDocumentTitle(screen: string): void {
  useEffect(() => {
    document.title = `${screen} · Step Clock`;
  }, [screen]);
}
