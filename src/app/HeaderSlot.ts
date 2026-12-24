import { createContext, useContext } from 'react';

/** The app bar's free slot: a screen can portal its own controls into it (Focus does). */
export const HeaderSlotContext = createContext<HTMLElement | null>(null);

export function useHeaderSlot(): HTMLElement | null {
  return useContext(HeaderSlotContext);
}
