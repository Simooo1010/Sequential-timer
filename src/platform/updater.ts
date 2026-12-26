import { useSyncExternalStore } from 'react';
import { currentRuntime } from './runtime';
import { classifyUpdateError, noticeVisible, parseSnooze, RECHECK_MS, SNOOZE_MS, type Snooze } from './updateRules';

/** In-app updates for the Windows app (Tauri updater). On the web there is nothing to do. */
export type UpdateStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'none' }
  | { kind: 'available'; version: string }
  | { kind: 'installing'; version: string }
  | { kind: 'error' }
  /** The server answered, but has no usable update file. Not a connection problem. */
  | { kind: 'unavailable' };

const SNOOZE_KEY = 'stepclock.update.snooze';

interface UpdateHandle {
  version: string;
  downloadAndInstall: () => Promise<void>;
}

let status: UpdateStatus = { kind: 'idle' };
let handle: UpdateHandle | null = null;
let lastCheck = 0;
const listeners = new Set<() => void>();

function set(next: UpdateStatus): void {
  status = next;
  listeners.forEach((l) => {
    l();
  });
}

function readSnooze(): Snooze | null {
  try {
    return parseSnooze(localStorage.getItem(SNOOZE_KEY));
  } catch {
    return null;
  }
}

export function updatesSupported(): boolean {
  return currentRuntime() === 'tauri';
}

/** Ask the update server (the latest PUBLIC release on GitHub) whether a newer version exists. */
export async function checkForUpdate(options: { manual?: boolean } = {}): Promise<void> {
  if (!updatesSupported() || status.kind === 'checking' || status.kind === 'installing') return;
  // Background checks are rare: the notice's screen can mount again many times.
  if (!options.manual && Date.now() - lastCheck < RECHECK_MS / 2) return;
  lastCheck = Date.now();
  set({ kind: 'checking' });
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (update) {
      handle = update;
      set({ kind: 'available', version: update.version });
    } else {
      handle = null;
      set({ kind: 'none' });
    }
  } catch (error) {
    set({ kind: classifyUpdateError(error) === 'unavailable' ? 'unavailable' : 'error' });
  }
}

/** Download and install. The installer closes the app and starts the new version; saved data stays. */
export async function installUpdate(): Promise<void> {
  if (!handle) return;
  const version = handle.version;
  set({ kind: 'installing', version });
  try {
    await handle.downloadAndInstall();
  } catch {
    set({ kind: 'error' });
  }
}

/** "Later": hide the automatic notice for this version for one day. The Settings button still works. */
export function postponeUpdate(): void {
  if (status.kind !== 'available') return;
  try {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify({ version: status.version, until: Date.now() + SNOOZE_MS }));
  } catch {
    // Storage blocked: the notice only stays hidden until the next start.
  }
  listeners.forEach((l) => {
    l();
  });
}

export function noticeShown(s: UpdateStatus): boolean {
  return s.kind === 'available' && noticeVisible(s.version, readSnooze(), Date.now());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUpdateStatus(): UpdateStatus {
  return useSyncExternalStore(subscribe, () => status);
}
