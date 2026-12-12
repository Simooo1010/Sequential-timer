import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { sharedSoundEngine } from './engine';
import { soundKindFor, type SoundView } from './sessionSound';
import { getSoundPrefs, soundTarget, subscribeSoundPrefs } from './soundPrefs';

/** Reads the sound preferences and re-renders when they change. */
export function useSoundPrefs() {
  return useSyncExternalStore(subscribeSoundPrefs, getSoundPrefs);
}

/** Plays the background sound for a running session. Mount once, at the top of the session screen. */
export function useSessionSound(view: SoundView | null): void {
  const prefs = useSoundPrefs();
  const kind = soundKindFor(view);
  const target = useMemo(() => soundTarget(prefs, kind), [prefs, kind]);

  useEffect(() => {
    sharedSoundEngine().apply(target);
  }, [target]);

  // Leaving the session screen fades the sound out.
  useEffect(() => () => { sharedSoundEngine().apply(null); }, []);

  // Autoplay policy: a blocked context starts on the next click or key press.
  useEffect(() => {
    const unlock = () => { sharedSoundEngine().unlock(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
}
