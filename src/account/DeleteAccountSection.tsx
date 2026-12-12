import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../app/Icon';
import { useStorage } from '../app/StorageContext';
import { useSync } from '../sync/SyncContext';
import { DELETION_STEPS, OpenConflictsError, bringDeviceUpToDate, runAccountDeletion, type DeletionStep } from './deleteAccount';
import { browserStore } from '../app/preferences';
import { setSyncEnabled } from '../sync/SyncContext';
import { COLLECTIONS } from '../sync/plan';
import type { RemoteStore } from '../sync/remote';
import { authErrorKey } from './errors';
import type { AccountService, AccountUser } from './service';

/** Account → Delete account (step 5e): password again, typed email, then the steps with status and retry. */
export function DeleteAccountSection({ service, user, onDeleted }: { service: AccountService; user: AccountUser; onDeleted: (keptLocalData: boolean) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <section className="card stack" aria-labelledby={`${id}-h`}>
      <h2 className="h2" id={`${id}-h`}>
        {t('ui.deleteAccount.title')}
      </h2>
      <p className="muted">{t('ui.deleteAccount.body')}</p>
      <div className="row">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setOpen(true);
          }}
        >
          {t('ui.deleteAccount.open')}
        </button>
      </div>
      {open && (
        <DeleteDialog
          service={service}
          user={user}
          onClose={() => {
            setOpen(false);
          }}
          onDeleted={onDeleted}
        />
      )}
    </section>
  );
}

type StepState = 'waiting' | 'done' | 'failed';

function DeleteDialog({ service, user, onClose, onDeleted }: { service: AccountService; user: AccountUser; onClose: () => void; onDeleted: (keptLocalData: boolean) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const sync = useSync();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [keepLocal, setKeepLocal] = useState(true);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<DeletionStep, StepState> | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const confirmed = typed.trim().toLowerCase() === user.email.toLowerCase() && (!user.hasPassword || password !== '');

  const submit = async () => {
    if (storage.status !== 'ready' || !confirmed) return;
    setBusy(true);
    setError(null);
    try {
      if ((await storage.storage.activeSessionPointer()) !== null) {
        setError(t('ui.account.error.session-active'));
        return;
      }
      try {
        await service.reauthenticate(user.hasPassword ? password : null);
      } catch (e) {
        setError(t(`ui.account.error.${authErrorKey(e)}`, { min: 8 }));
        return;
      }
      // The verified state can be stale (verified in another tab or device): read it again.
      const fresh = await service.reload().catch(() => null);
      const verified = fresh?.emailVerified ?? user.emailVerified;
      // Stop sync and wait for a running pass, so nothing is uploaded again after the cloud is emptied.
      const resume = await sync.pause();
      const progress: Record<DeletionStep, StepState> = { prepare: 'waiting', cloud: 'waiting', device: 'waiting', identity: 'waiting' };
      setSteps({ ...progress });
      let remote: RemoteStore | null = null;
      const result = await runAccountDeletion(
        {
          storage: storage.storage,
          uid: user.uid,
          keepLocalData: keepLocal,
          prepare: async () => {
            // An unverified account cannot have cloud data: the rules refuse its writes.
            if (!verified) return;
            remote = await sync.remote();
            if (!remote) throw new Error('Cloud not available');
            if (keepLocal) await bringDeviceUpToDate(storage.store, remote);
          },
          deleteCloud: async () => {
            if (!remote) return;
            await remote.deleteAll();
            // Status until verified: the cloud must be empty before the identity goes.
            for (const c of COLLECTIONS) {
              if ((await remote.list(c, null)).length > 0) throw new Error('Cloud not empty');
            }
          },
          deleteIdentity: () => service.deleteIdentity(),
          newId: () => crypto.randomUUID(),
        },
        (step) => {
          progress[step] = 'done';
          setSteps({ ...progress });
        },
      );
      if (result.ok) {
        setSyncEnabled(browserStore(), user.uid, false);
        resume();
        onDeleted(keepLocal);
        return;
      }
      // Nothing changes for sync after a failure: the switch keeps its value and sync can run again.
      resume();
      progress[result.failedStep] = 'failed';
      setSteps({ ...progress });
      const conflicts = result.error instanceof OpenConflictsError ? result.error.count : 0;
      setError(conflicts > 0 ? t('ui.deleteAccount.failed.conflicts', { count: conflicts }) : t(`ui.deleteAccount.failed.${result.failedStep}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={`${id}-t`}
      onClose={onClose}
      onCancel={(e) => {
        // Esc must not close the dialog while the steps run: the progress would disappear.
        if (busy) e.preventDefault();
      }}
    >
      <form
        noValidate
        className="stack lg"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 className="h2" id={`${id}-t`}>
          {t('ui.deleteAccount.dialogTitle')}
        </h2>
        <ul className="list-plain">
          <li>{t('ui.deleteAccount.cloud')}</li>
          <li>{t('ui.deleteAccount.identity', { email: user.email })}</li>
          <li>{t('ui.deleteAccount.guest')}</li>
        </ul>
        <div className="sw">
          <div>
            <div className="t" id={`${id}-keep`}>
              {t('ui.deleteAccount.keep')}
            </div>
            <div className="d">{t(keepLocal ? 'ui.deleteAccount.keepOn' : 'ui.deleteAccount.keepOff')}</div>
          </div>
          <button
            type="button"
            className="tg"
            role="switch"
            aria-checked={keepLocal}
            aria-labelledby={`${id}-keep`}
            disabled={busy || steps !== null}
            onClick={() => {
              setKeepLocal(!keepLocal);
            }}
          />
        </div>
        {user.hasPassword && (
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-pw`}>
              {t('ui.deleteAccount.password')}
            </label>
            <input
              id={`${id}-pw`}
              className="inp"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
            />
          </div>
        )}
        <div className="fld">
          <label className="lbl" htmlFor={`${id}-email`}>
            {t('ui.deleteAccount.typeEmail', { email: user.email })}
          </label>
          <input
            id={`${id}-email`}
            className="inp"
            type="email"
            autoComplete="off"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
            }}
          />
        </div>
        {steps && (
          <ul className="list-plain" aria-live="polite">
            {DELETION_STEPS.map((step) => (
              <li key={step}>
                {t(`ui.deleteAccount.step.${step}`)}: {t(`ui.deleteAccount.state.${steps[step]}`)}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <div className="ban warn" role="alert">
            <Icon name="info" />
            <p>{error}</p>
          </div>
        )}
        <div className="acts">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => {
              ref.current?.close();
            }}
          >
            {t('ui.deleteAccount.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !confirmed}>
            {t(steps ? 'ui.deleteAccount.retry' : 'ui.deleteAccount.confirm')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
