import { useEffect } from 'react';

/** Sets the page title to "<screen> · Sequential timer". */
export function useDocumentTitle(screen: string): void {
  useEffect(() => {
    document.title = `${screen} · Sequential timer`;
  }, [screen]);
}
