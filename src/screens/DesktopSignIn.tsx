import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useDocumentTitle } from '../app/useDocumentTitle';
import { useAccount } from '../app/AccountContext';
import { authErrorKey } from '../account/errors';
import { currentRuntime } from '../platform/runtime';

/** Ports the Windows app may listen on, and the shape of its one-time state value. */
export function validDesktopRequest(port: string | null, state: string | null): { port: number; state: string } | null {
  if (!port || !state || !/^\d{4,5}$/.test(port) || !/^[A-Za-z0-9_-]{16,64}$/.test(state)) return null;
  const n = Number(port);
  return n >= 1024 && n <= 65535 ? { port: n, state } : null;
}

/** Where the answer goes: only the one-time loopback address on this computer, never another host. */
export function desktopCallbackUrl(port: number, params: Record<string, string>): string {
  return `http://127.0.0.1:${String(port)}/cb?${new URLSearchParams(params).toString()}`;
}

/**
 * Web page opened by the Windows app in the system browser: Google does not allow its sign-in inside the
 * app's own window. After Google sign-in the page sends the Google ID token back to the app, on this computer only.
 */
export function DesktopSignIn() {
  const { t } = useTranslation();
  const title = t('ui.desktopSignIn.title');
  useDocumentTitle(title);
  const account = useAccount();
  const [search] = useSearchParams();
  const request = validDesktopRequest(search.get('port'), search.get('state'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (currentRuntime() !== 'web' || !request || account.status === 'off' || account.status === 'unavailable') {
    return (
      <div className="body narrow">
        <h1 className="h1">{title}</h1>
        <p className="lead">{t('ui.desktopSignIn.invalid')}</p>
      </div>
    );
  }
  if (account.status === 'loading') {
    return (
      <div className="body narrow">
        <p className="muted">{t('ui.account.loading')}</p>
      </div>
    );
  }
  const { service } = account;

  const start = () => {
    setError(null);
    setBusy(true);
    service
      .googleIdTokenForDesktop()
      .then((idToken) => {
        const url = desktopCallbackUrl(request.port, { state: request.state, id_token: idToken });
        setDone(url);
        window.location.href = url;
      })
      .catch((e: unknown) => {
        const key = authErrorKey(e);
        if (key !== 'cancelled') setError(t(`ui.account.error.${key}`));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div className="body narrow">
      <div className="stack">
        <h1 className="h1">{title}</h1>
        <p className="lead">{t('ui.desktopSignIn.lead')}</p>
        {error && (
          <div className="ban warn" role="alert">
            <p>{error}</p>
          </div>
        )}
        {done ? (
          <div className="stack">
            <p role="status">{t('ui.desktopSignIn.done')}</p>
            <a className="btn btn-ghost" href={done}>
              {t('ui.desktopSignIn.again')}
            </a>
          </div>
        ) : (
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={start}>
              {t('ui.account.google.button')}
            </button>
          </div>
        )}
        <p className="small muted">{t('ui.desktopSignIn.note')}</p>
      </div>
    </div>
  );
}
