import { createBackup, planImport } from '../backup/backup';
import { GUEST, accountNamespace, type NamespaceStore, type Storage } from '../storage';
import { readConflicts, runSync } from '../sync/engine';
import type { RemoteStore } from '../sync/remote';

/**
 * Account deletion (build step 5e, docs/SPEC.md section 5.4 "Account
 * deletion"). The caller has already checked the password again and the
 * user confirmed. Steps, in this order, each safe to run again:
 * 0. prepare: sync is stopped (the running pass is awaited) and, when data
 *    is kept, this device is brought up to date from the cloud;
 * 1. cloud: delete every synced record of the account;
 * 2. device: if the user keeps local data, copy the account's sequences and
 *    history into this device's guest data (import rules, so a retry adds
 *    nothing twice); then remove the account's local data, which nobody
 *    could open after the sign-in identity is gone;
 * 3. identity: delete the sign-in identity last, only after the cleanup
 *    above finished.
 * A failure stops at that step; the user stays signed in and can retry.
 */
export type DeletionStep = 'prepare' | 'cloud' | 'device' | 'identity';
export const DELETION_STEPS: readonly DeletionStep[] = ['prepare', 'cloud', 'device', 'identity'];

/** Thrown by `bringDeviceUpToDate` when conflicts wait for a choice: their other version exists only in the cloud. */
export class OpenConflictsError extends Error {
  readonly code = 'open-conflicts';
  constructor(readonly count: number) {
    super(`Open sync conflicts: ${String(count)}`);
    this.name = 'OpenConflictsError';
  }
}

/**
 * Before the cloud is emptied with "keep" on: one last sync pass brings
 * records that exist only in the cloud (changes from other devices) to this
 * device. Open conflicts stop the deletion, because one of their versions
 * exists only in the cloud; the user resolves them first.
 */
export async function bringDeviceUpToDate(store: NamespaceStore, remote: RemoteStore): Promise<void> {
  await runSync(store, remote);
  const open = await readConflicts(store);
  if (open.length > 0) throw new OpenConflictsError(open.length);
}

export interface DeletionDeps {
  /** Runs first (step "prepare"): stop sync, then `bringDeviceUpToDate` when data is kept. Nothing is deleted if it fails. */
  prepare?: () => Promise<void>;
  storage: Storage;
  uid: string;
  keepLocalData: boolean;
  deleteCloud: () => Promise<unknown>;
  deleteIdentity: () => Promise<void>;
  newId: () => string;
}

export type DeletionResult = { ok: true } | { ok: false; failedStep: DeletionStep; error: unknown };

export async function runAccountDeletion(deps: DeletionDeps, onStepDone: (step: DeletionStep) => void = () => undefined): Promise<DeletionResult> {
  let step: DeletionStep = 'prepare';
  try {
    await deps.prepare?.();
    onStepDone(step);

    step = 'cloud';
    await deps.deleteCloud();
    onStepDone(step);

    step = 'device';
    const account = deps.storage.namespace(accountNamespace(deps.uid));
    if (deps.keepLocalData) {
      const [sequences, history] = await Promise.all([account.sequences.list(), account.sessions.history()]);
      const backup = createBackup(sequences.items, history.items, Date.now());
      await deps.storage.namespace(GUEST).addRecords((stored) => {
        const plan = planImport(backup, stored, deps.newId);
        return { sequences: plan.sequences, sessions: plan.sessions, result: null };
      });
    }
    await account.deleteAll();
    onStepDone(step);

    step = 'identity';
    await deps.deleteIdentity();
    onStepDone(step);
    return { ok: true };
  } catch (error) {
    return { ok: false, failedStep: step, error };
  }
}
