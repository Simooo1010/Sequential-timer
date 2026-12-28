import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useDocumentTitle } from '../app/useDocumentTitle';
import { Icon } from '../app/Icon';
import { useAccount } from '../app/AccountContext';
import { useStorage } from '../app/StorageContext';
import { browserStore } from '../app/preferences';
import { authErrorKey, checkCredentials, MIN_PASSWORD_LENGTH } from '../account/errors';
import { copyGuestData, guestDataCounts, markCopyOffered, wasCopyOffered, type GuestDataCounts } from '../account/guestCopy';
import type { AccountService, AccountUser } from '../account/service';
import { exportToFile } from '../features/backup/exportData';
import { SyncSection } from '../sync/SyncSection';
import { DeleteAccountSection } from '../account/DeleteAccountSection';
import { currentRuntime } from '../platform/runtime';
import { isTv } from '../tv/detect';
import { TvPairCard } from '../tv/TvPairCard';

/** Google works on the web (popup) and in the Windows app (system browser), not in the TV app's WebView. */
const googleAvailable = (): boolean => !isTv();

type Note = { tone: 'ok' | 'error'; text: string } | null;

/** Account (build step 5): email/password sign-in, email verification, guest data copy, sign-out. */
export function AccountScreen() {
  const { t } = useTranslation();
  const account = useAccount();
  const title = t('ui.account.title');
  useDocumentTitle(title);
  // Kept here so the message survives the switch to the signed-out view.
  const [deletedNote, setDeletedNote] = useState<Note>(null);

  let content: ReactNode;
  switch (account.status) {
    case 'off':
      content = (
        <div className="ban info" role="note">
          <Icon name="info" />
          <p>{t('ui.account.off')}</p>
        </div>
      );
      break;
    case 'loading':
      content = <p className="muted">{t('ui.account.loading')}</p>;
      break;
    case 'unavailable':
      content = (
        <div className="ban warn" role="status">
          <Icon name="info" />
          <p>{t('ui.account.unavailable')}</p>
        </div>
      );
      break;
    case 'signed-out':
      content = (
        <>
          <NoteBanner note={deletedNote} />
          {isTv() && <TvPair service={account.service} />}
          <SignInForm service={account.service} />
        </>
      );
      break;
    case 'signed-in':
      content = (
        <SignedInPanel
          service={account.service}
          user={account.user}
          onDeleted={(kept) => {
            setDeletedNote({ tone: 'ok', text: t(kept ? 'ui.deleteAccount.doneKept' : 'ui.deleteAccount.done') });
          }}
        />
      );
      break;
  }

  return (
    <div className="body narrow">
      <div className="stack">
        <h1 className="h1">{title}</h1>
        <p className="lead">{t('ui.account.lead')}</p>
      </div>
      {content}
    </div>
  );
}

function NoteBanner({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <div className={`ban ${note.tone === 'ok' ? 'info' : 'warn'}`} role={note.tone === 'ok' ? 'status' : 'alert'}>
      <Icon name={note.tone === 'ok' ? 'check' : 'info'} />
      <p>{note.text}</p>
    </div>
  );
}

function TvPair({ service }: { service: AccountService }) {
  return <TvPairCard service={service} hasActiveSession={useActiveSessionCheck()} />;
}

/** True when a session is in progress on this device: switching accounts would hide it. */
function useActiveSessionCheck(): () => boolean {
  const storage = useStorage();
  const active = useRef(false);
  // Read ahead of time: the Google popup must open straight from the tap, with no await first.
  useEffect(() => {
    if (storage.status !== 'ready') return;
    let cancelled = false;
    void storage.storage.activeSessionPointer().then((p) => {
      if (!cancelled) active.current = p !== null;
    });
    return () => {
      cancelled = true;
    };
  }, [storage]);
  return () => active.current;
}

export function SignInForm({ service }: { service: AccountService }) {
  const { t } = useTranslation();
  const id = useId();
  const [mode, setMode] = useState<'sign-in' | 'sign-up' | 'reset'>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const hasActiveSession = useActiveSessionCheck();

  useEffect(() => {
    let cancelled = false;
    void service.takeRedirectError().then((error) => {
      if (cancelled || !error) return;
      const key = authErrorKey(error);
      if (key !== 'cancelled') setNote({ tone: 'error', text: t(`ui.account.error.${key}`) });
    });
    return () => {
      cancelled = true;
    };
  }, [service, t]);

  const google = () => {
    setNote(null);
    if (hasActiveSession()) {
      setNote({ tone: 'error', text: t('ui.account.error.session-active') });
      return;
    }
    setBusy(true);
    // Called straight from the tap so the browser lets the popup open.
    service
      .signInWithGoogle()
      .catch((error: unknown) => {
        const key = authErrorKey(error);
        if (key !== 'cancelled') setNote({ tone: 'error', text: t(`ui.account.error.${key}`) });
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const submit = async () => {
    setNote(null);
    if (mode === 'reset') {
      const problem = checkCredentials(email, 'x'.repeat(MIN_PASSWORD_LENGTH));
      if (problem) {
        setNote({ tone: 'error', text: t(`ui.account.error.${problem}`) });
        return;
      }
      setBusy(true);
      try {
        await service.resetPassword(email);
      } catch (error) {
        const key = authErrorKey(error);
        // Do not reveal whether an account exists for this email.
        if (key !== 'invalid-credential' && key !== 'generic') {
          setNote({ tone: 'error', text: t(`ui.account.error.${key}`) });
          setBusy(false);
          return;
        }
      }
      setBusy(false);
      setNote({ tone: 'ok', text: t('ui.account.reset.sent') });
      return;
    }
    const problem = mode === 'sign-up' ? checkCredentials(email, password) : checkCredentials(email, password || 'x'.repeat(MIN_PASSWORD_LENGTH));
    if (problem) {
      setNote({ tone: 'error', text: t(`ui.account.error.${problem}`, { min: MIN_PASSWORD_LENGTH }) });
      return;
    }
    if (mode === 'sign-in' && password === '') {
      setNote({ tone: 'error', text: t('ui.account.error.invalid-credential') });
      return;
    }
    setBusy(true);
    try {
      if (hasActiveSession()) {
        setNote({ tone: 'error', text: t('ui.account.error.session-active') });
        return;
      }
      if (mode === 'sign-up') await service.signUp(email, password);
      else await service.signIn(email, password);
    } catch (error) {
      setNote({ tone: 'error', text: t(`ui.account.error.${authErrorKey(error)}`, { min: MIN_PASSWORD_LENGTH }) });
    } finally {
      setBusy(false);
    }
  };

  const heading = t(`ui.account.form.${mode}.title`);
  return (
    <section className="card stack" aria-labelledby={`${id}-h`}>
      <h2 className="h2" id={`${id}-h`}>
        {heading}
      </h2>
      <p className="muted">{t(`ui.account.form.${mode}.body`)}</p>
      <form
        noValidate
        className="stack lg"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="fld">
          <label className="lbl" htmlFor={`${id}-email`}>
            {t('ui.account.form.email')}
          </label>
          <input
            id={`${id}-email`}
            className="inp"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
        </div>
        {mode !== 'reset' && (
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-password`}>
              {t('ui.account.form.password')}
            </label>
            <input
              id={`${id}-password`}
              className="inp"
              type="password"
              autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
              value={password}
              aria-describedby={mode === 'sign-up' ? `${id}-pw-hint` : undefined}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
            />
            {mode === 'sign-up' && (
              <div className="hint" id={`${id}-pw-hint`}>
                {t('ui.account.form.passwordHint', { min: MIN_PASSWORD_LENGTH })}
              </div>
            )}
          </div>
        )}
        <NoteBanner note={note} />
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t(`ui.account.form.${mode}.submit`)}
          </button>
        </div>
        {mode === 'sign-up' && currentRuntime() !== 'tauri' && (
          <p className="small muted">
            <a href="/privacy/">{t('ui.settings.about.privacy')}</a> · <a href="/terms/">{t('ui.settings.about.terms')}</a>
          </p>
        )}
      </form>
      {googleAvailable() && mode !== 'reset' && (
        <div className="stack">
          <p className="small muted" aria-hidden="true">
            {t('ui.account.google.or')}
          </p>
          <div className="row">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={google}>
              {t('ui.account.google.button')}
            </button>
          </div>
        </div>
      )}
      <div className="row">
        {(['sign-in', 'sign-up', 'reset'] as const)
          .filter((m) => m !== mode)
          .map((m) => (
            <button
              key={m}
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setMode(m);
                setNote(null);
              }}
            >
              {t(`ui.account.form.${m}.switch`)}
            </button>
          ))}
      </div>
    </section>
  );
}

function SignedInPanel({ service, user, onDeleted }: { service: AccountService; user: AccountUser; onDeleted: (keptLocalData: boolean) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const id = useId();
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [guest, setGuest] = useState<GuestDataCounts | null>(null);
  const [offer, setOffer] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ready = storage.status === 'ready' ? storage : null;

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void guestDataCounts(ready.storage).then(
      (counts) => {
        if (cancelled) return;
        setGuest(counts);
        const hasData = counts.sequences + counts.sessions > 0;
        if (hasData && !wasCopyOffered(browserStore(), user.uid)) setOffer(true);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ready, user.uid]);

  const copy = async () => {
    if (!ready) return;
    setBusy(true);
    setNote(null);
    try {
      const plan = await copyGuestData(ready.storage, user.uid, () => crypto.randomUUID());
      setNote({
        tone: 'ok',
        text: t('ui.account.copy.done', {
          sequences: plan.sequenceCounts.added + plan.sequenceCounts.copies,
          sessions: plan.sessionCounts.added + plan.sessionCounts.copies,
          duplicates: plan.sequenceCounts.duplicates + plan.sessionCounts.duplicates,
        }),
      });
    } catch {
      setNote({ tone: 'error', text: t('ui.account.copy.failed') });
    } finally {
      setBusy(false);
    }
  };

  const run = async (action: () => Promise<void>, ok: string) => {
    setBusy(true);
    setNote(null);
    try {
      await action();
      setNote({ tone: 'ok', text: ok });
    } catch (error) {
      setNote({ tone: 'error', text: t(`ui.account.error.${authErrorKey(error)}`) });
    } finally {
      setBusy(false);
    }
  };

  const guestHasData = guest !== null && guest.sequences + guest.sessions > 0;

  return (
    <>
      <section className="card stack" aria-labelledby={`${id}-h`}>
        <h2 className="h2" id={`${id}-h`}>
          {t('ui.account.signedIn.title')}
        </h2>
        <p>{t('ui.account.signedIn.as', { email: user.email })}</p>
        {user.emailVerified ? (
          <p className="muted">{t('ui.account.signedIn.verified')}</p>
        ) : (
          <div className="ban warn" role="note">
            <Icon name="info" />
            <div className="stack">
              <p>{t('ui.account.verify.body', { email: user.email })}</p>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    void (async () => {
                      setBusy(true);
                      setNote(null);
                      try {
                        const fresh = await service.reload();
                        setNote(fresh?.emailVerified ? { tone: 'ok', text: t('ui.account.verify.done') } : { tone: 'error', text: t('ui.account.verify.notYet') });
                      } catch (error) {
                        setNote({ tone: 'error', text: t(`ui.account.error.${authErrorKey(error)}`) });
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  {t('ui.account.verify.check')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => void run(() => service.sendVerification(), t('ui.account.verify.sent', { email: user.email }))}
                >
                  {t('ui.account.verify.resend')}
                </button>
              </div>
            </div>
          </div>
        )}
        <p className="small muted">{t('ui.account.signedIn.local')}</p>
        {user.hasGoogle ? (
          <p className="muted">{t('ui.account.google.linked')}</p>
        ) : (
          googleAvailable() && (
            <div className="stack">
              <p className="muted">{t('ui.account.google.linkBody')}</p>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() =>
                    void (async () => {
                      setBusy(true);
                      setNote(null);
                      try {
                        await service.linkGoogle();
                        const fresh = await service.reload();
                        if (fresh?.hasGoogle) setNote({ tone: 'ok', text: t('ui.account.google.linkDone') });
                      } catch (error) {
                        const key = authErrorKey(error);
                        if (key !== 'cancelled') setNote({ tone: 'error', text: t(`ui.account.error.${key}`) });
                      } finally {
                        setBusy(false);
                      }
                    })()
                  }
                >
                  {t('ui.account.google.link')}
                </button>
              </div>
            </div>
          )
        )}
        <NoteBanner note={note} />
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => {
              setSigningOut(true);
            }}
          >
            {t('ui.account.signOut.action')}
          </button>
        </div>
      </section>

      <SyncSection verified={user.emailVerified} />

      {guestHasData && (
        <section className="card stack" aria-labelledby={`${id}-copy`}>
          <h2 className="h2" id={`${id}-copy`}>
            {t('ui.account.copy.title')}
          </h2>
          <p className="muted">{t('ui.account.copy.body', { sequences: guest.sequences, sessions: guest.sessions })}</p>
          <div className="row">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void copy()}>
              {t('ui.account.copy.action')}
            </button>
          </div>
        </section>
      )}

      <DeleteAccountSection service={service} user={user} onDeleted={onDeleted} />

      {offer && guest && (
        <ConfirmDialog
          title={t('ui.account.copy.offerTitle')}
          body={t('ui.account.copy.offerBody', { sequences: guest.sequences, sessions: guest.sessions })}
          cancel={t('ui.account.copy.notNow')}
          confirm={t('ui.account.copy.action')}
          onConfirm={async () => {
            markCopyOffered(browserStore(), user.uid);
            await copy();
          }}
          onClose={() => {
            markCopyOffered(browserStore(), user.uid);
            setOffer(false);
          }}
        />
      )}

      {signingOut && (
        <SignOutDialog
          service={service}
          onClose={(message) => {
            setSigningOut(false);
            if (message) setNote(message);
          }}
        />
      )}
    </>
  );
}

function ConfirmDialog(props: {
  title: string;
  body: string;
  cancel: string;
  confirm: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dlg" aria-labelledby={`${id}-t`} aria-describedby={`${id}-b`} onClose={props.onClose}>
      <div className="stack lg">
        <h2 className="h2" id={`${id}-t`}>
          {props.title}
        </h2>
        <p id={`${id}-b`}>{props.body}</p>
        <div className="acts">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              ref.current?.close();
            }}
          >
            {props.cancel}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void props.onConfirm().finally(() => {
                ref.current?.close();
              });
            }}
          >
            {props.confirm}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Sign-out: offers export first (owner decision 2026-11-07), and refuses while a session is in progress. */
function SignOutDialog({ service, onClose }: { service: AccountService; onClose: (note: Note) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const result = useRef<Note>(null);
  const hasActiveSession = useActiveSessionCheck();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const exportFirst = async () => {
    if (storage.status !== 'ready') return;
    setBusy(true);
    try {
      const summary = await exportToFile(storage.store);
      setNote({ tone: 'ok', text: t('ui.data.export.done', { sequences: summary.sequences, sessions: summary.sessions }) });
    } catch {
      setNote({ tone: 'error', text: t('ui.data.export.failed') });
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    try {
      if (hasActiveSession()) {
        setNote({ tone: 'error', text: t('ui.account.error.session-active') });
        return;
      }
      await service.signOut();
      result.current = null;
      ref.current?.close();
    } catch (error) {
      setNote({ tone: 'error', text: t(`ui.account.error.${authErrorKey(error)}`) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={`${id}-t`}
      onClose={() => {
        onClose(result.current);
      }}
    >
      <div className="stack lg">
        <h2 className="h2" id={`${id}-t`}>
          {t('ui.account.signOut.title')}
        </h2>
        <p>{t('ui.account.signOut.body')}</p>
        <NoteBanner note={note} />
        <div className="acts">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              ref.current?.close();
            }}
          >
            {t('ui.account.signOut.cancel')}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void exportFirst()}>
            {t('ui.account.signOut.export')}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void signOut()}>
            {t('ui.account.signOut.confirm')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
