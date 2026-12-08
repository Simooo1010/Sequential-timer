import { createBackup, planImport, type ImportPlan } from '../backup/backup';
import { GUEST, accountNamespace, type Storage } from '../storage';
import type { KeyValueStore } from '../app/preferences';

/**
 * Copy guest sequences and history into an account (docs/SPEC.md section
 * 5.4: "First sign-in offers to copy guest sequences and history; declining
 * leaves guest data in place"). The guest data is copied, never moved or
 * deleted. The same rules as backup import apply, so copying twice adds
 * nothing the second time.
 */
export interface GuestDataCounts {
  sequences: number;
  sessions: number;
}

export async function guestDataCounts(storage: Storage): Promise<GuestDataCounts> {
  const guest = storage.namespace(GUEST);
  const [sequences, history] = await Promise.all([guest.sequences.list(), guest.sessions.history()]);
  return { sequences: sequences.items.length, sessions: history.items.length };
}

export async function copyGuestData(storage: Storage, accountId: string, newId: () => string, now = Date.now()): Promise<ImportPlan> {
  const guest = storage.namespace(GUEST);
  const [sequences, history] = await Promise.all([guest.sequences.list(), guest.sessions.history()]);
  const backup = createBackup(sequences.items, history.items, now);
  return storage.namespace(accountNamespace(accountId)).addRecords((stored) => {
    const plan = planImport(backup, stored, newId);
    return { sequences: plan.sequences, sessions: plan.sessions, result: plan };
  });
}

/** Accounts that were already offered the copy on this device (the offer shows once per account). */
export const GUEST_COPY_OFFERED_KEY = 'sequential-timer.guestCopyOffered.v1';

function readOffered(store: KeyValueStore | null): string[] {
  try {
    const raw = store?.getItem(GUEST_COPY_OFFERED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function wasCopyOffered(store: KeyValueStore | null, accountId: string): boolean {
  return readOffered(store).includes(accountId);
}

export function markCopyOffered(store: KeyValueStore | null, accountId: string): void {
  const list = readOffered(store);
  if (list.includes(accountId)) return;
  try {
    store?.setItem(GUEST_COPY_OFFERED_KEY, JSON.stringify([...list, accountId]));
  } catch {
    // Not saved: the offer may show again next time. The manual copy button stays available.
  }
}
