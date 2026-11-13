import { createBackup, planImport } from '../backup/backup';
import { GUEST, accountNamespace, type Storage } from '../storage';

/**
 * Account deletion (build step 5e, docs/SPEC.md section 5.4 "Account
 * deletion"). The caller has already checked the password again and the
 * user confirmed. Steps, in this order, each safe to run again:
 * 1. cloud: delete every synced record of the account;
 * 2. device: if the user keeps local data, copy the account's sequences and
 *    history into this device's guest data (import rules, so a retry adds
 *    nothing twice); then remove the account's local data, which nobody
 *    could open after the sign-in identity is gone;
 * 3. identity: delete the sign-in identity last, only after the cleanup
 *    above finished.
 * A failure stops at that step; the user stays signed in and can retry.
 */
export type DeletionStep = 'cloud' | 'device' | 'identity';
export const DELETION_STEPS: readonly DeletionStep[] = ['cloud', 'device', 'identity'];

export interface DeletionDeps {
  storage: Storage;
  uid: string;
  keepLocalData: boolean;
  deleteCloud: () => Promise<unknown>;
  deleteIdentity: () => Promise<void>;
  newId: () => string;
}

export type DeletionResult = { ok: true } | { ok: false; failedStep: DeletionStep; error: unknown };

export async function runAccountDeletion(deps: DeletionDeps, onStepDone: (step: DeletionStep) => void = () => undefined): Promise<DeletionResult> {
  let step: DeletionStep = 'cloud';
  try {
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
