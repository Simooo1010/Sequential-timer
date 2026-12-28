/** Opened on the phone (QR or typed address): sign in, then confirm the TV that shows the code. */
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAccount } from '../app/AccountContext';
import { useDocumentTitle } from '../app/useDocumentTitle';
import { authErrorKey } from '../account/errors';
import type { AccountService, AccountUser } from '../account/service';
import { formatCode, PAIRING_TTL_MS, parseCode, seal } from '../tvpair/pairing';
import { answerPairing, readPairing } from '../tvpair/store';
import { SignInForm } from './AccountScreen';

export function TvLinkScreen() {
  const { t } = useTranslation();
  const account = useAccount();
  const title = t('ui.tvLink.phone.title');
  useDocumentTitle(title);
  const param = useParams()['code'];
  const code = param ? parseCode(param) : null;

  let content: ReactNode;
  if (!code) content = <CodeForm invalid={param !== undefined} />;
  else if (account.status === 'loading') content = <p className="muted">{t('ui.account.loading')}</p>;
  else if (account.status === 'off' || account.status === 'unavailable') content = <p>{t('ui.account.unavailable')}</p>;
  else if (account.status === 'signed-out')
    content = (
      <>
        <p>{t('ui.tvLink.phone.signInFirst', { code: formatCode(code) })}</p>
        <SignInForm service={account.service} />
      </>
    );
  else content = <Confirm key={`${code}-${account.user.uid}`} code={code} service={account.service} user={account.user} />;

  return (
    <main className="body narrow">
      <div className="stack lg">
        <h1 className="h1">{title}</h1>
        {content}
      </div>
    </main>
  );
}

function CodeForm({ invalid }: { invalid: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [error, setError] = useState(invalid);
  return (
    <form
      noValidate
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        const code = parseCode(value);
        if (!code) setError(true);
        else void navigate(`/tv/${code}`);
      }}
    >
      <div className="fld">
        <label className="lbl" htmlFor="tv-code">
          {t('ui.tvLink.phone.codeLabel')}
        </label>
        <input
          id="tv-code"
          className="inp"
          autoCapitalize="characters"
          autoComplete="off"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
          }}
        />
      </div>
      {error && (
        <div className="ban warn" role="alert">
          <p>{t('ui.tvLink.phone.badCode')}</p>
        </div>
      )}
      <div className="row">
        <button type="submit" className="btn btn-primary">
          {t('ui.tvLink.phone.next')}
        </button>
      </div>
    </form>
  );
}

type Step = 'ask' | 'busy' | 'reauth' | 'done' | 'cancelled' | 'gone';

function Confirm({ code, service, user }: { code: string; service: AccountService; user: AccountUser }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>('ask');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readPairing(service.firestore(), code, PAIRING_TTL_MS).then(
      (pub) => {
        if (!cancelled && !pub) setStep('gone');
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [code, service]);

  const link = async () => {
    setStep('busy');
    setError(null);
    try {
      const db = service.firestore();
      const pub = await readPairing(db, code, PAIRING_TTL_MS);
      if (!pub) {
        setStep('gone');
        return;
      }
      const res = await fetch('/api/tv-token', { method: 'POST', headers: { Authorization: `Bearer ${await service.idToken()}` } });
      const body = (await res.json()) as { token?: string; error?: string };
      if (body.error === 'stale-login') {
        setStep('reauth');
        return;
      }
      if (!body.token) throw new Error(body.error ?? 'server');
      await answerPairing(db, code, user.uid, await seal(body.token, pub, code));
      setStep('done');
    } catch {
      setError(t('ui.tvLink.phone.failed'));
      setStep('ask');
    }
  };

  /** `null` checks with Google. Called straight from the tap so the popup can open. */
  const reauth = (secret: string | null) => {
    setError(null);
    service.reauthenticate(secret).then(link, (e: unknown) => {
      const key = authErrorKey(e);
      if (key !== 'cancelled') setError(t(`ui.account.error.${key}`));
    });
  };

  if (!user.emailVerified)
    return (
      <div className="ban warn" role="note">
        <p>{t('ui.tvLink.phone.unverified')}</p>
        <a href="#/account">{t('ui.account.title')}</a>
      </div>
    );
  if (step === 'done') return <p role="status">{t('ui.tvLink.phone.done')}</p>;
  if (step === 'cancelled') return <p role="status">{t('ui.tvLink.phone.cancelled')}</p>;
  if (step === 'gone')
    return (
      <div className="ban warn" role="alert">
        <p>{t('ui.tvLink.phone.gone')}</p>
      </div>
    );
  return (
    <section className="card stack">
      <p>{t('ui.tvLink.phone.confirm', { email: user.email })}</p>
      <p className="tv-code">{formatCode(code)}</p>
      <p className="muted">{t('ui.tvLink.phone.warning')}</p>
      {error && (
        <div className="ban warn" role="alert">
          <p>{error}</p>
        </div>
      )}
      {step === 'reauth' ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            reauth(password);
          }}
        >
          <p>{t('ui.tvLink.phone.reauth')}</p>
          {user.hasPassword && (
            <>
              <div className="fld">
                <label className="lbl" htmlFor="tv-password">
                  {t('ui.account.form.password')}
                </label>
                <input
                  id="tv-password"
                  className="inp"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                  }}
                />
              </div>
              <div className="row">
                <button type="submit" className="btn btn-primary">
                  {t('ui.tvLink.phone.link')}
                </button>
              </div>
            </>
          )}
          {user.hasGoogle && (
            <div className="row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  reauth(null);
                }}
              >
                {t('ui.account.google.button')}
              </button>
            </div>
          )}
        </form>
      ) : (
        <div className="row">
          <button type="button" className="btn btn-primary" disabled={step === 'busy'} onClick={() => void link()}>
            {t('ui.tvLink.phone.link')}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setStep('cancelled');
            }}
          >
            {t('ui.tvLink.phone.cancel')}
          </button>
        </div>
      )}
    </section>
  );
}
