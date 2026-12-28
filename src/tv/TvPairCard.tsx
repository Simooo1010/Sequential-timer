/** TV app only: sign in by scanning a code with the phone. */
import { useEffect, useId, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useTranslation } from 'react-i18next';
import type { AccountService } from '../account/service';
import { formatCode, newCode, newTvKeys, open, PAIRING_TTL_MS } from '../tvpair/pairing';
import { createPairing, deletePairing, watchPairing } from '../tvpair/store';

/** QR as one SVG path (dark modules on white, with the 4 module quiet zone). */
function Qr({ text, label }: { text: string; label: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${String(x)} ${String(y)}h1v1h-1z`;
  return (
    <svg className="tv-qr" role="img" aria-label={label} viewBox={`-4 -4 ${String(n + 8)} ${String(n + 8)}`} shapeRendering="crispEdges">
      <rect x="-4" y="-4" width={n + 8} height={n + 8} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

type State = { step: 'idle' | 'starting' | 'expired' | 'failed' | 'busy-session' } | { step: 'code'; code: string };

export function TvPairCard({ service, hasActiveSession }: { service: AccountService; hasActiveSession: () => boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ step: 'idle' });

  // The remote's focus went to the form below while the code was being made: bring it back, so
  // the whole code is on the screen.
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (state.step !== 'code') return;
    cancel.current?.focus({ preventScroll: true });
    cancel.current?.closest('section')?.scrollIntoView({ block: 'nearest' });
  }, [state.step]);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/tv-token')
      .then((r) => r.json() as Promise<{ ready?: boolean }>)
      .then((body) => {
        if (!cancelled) setReady(body.ready === true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (attempt === 0) return;
    const flag = { done: false };
    const isDone = () => flag.done;
    let stop: (() => void) | undefined;
    let timer: number | undefined;
    const db = service.firestore();
    const code = newCode();
    const end = () => {
      flag.done = true;
      stop?.();
      window.clearTimeout(timer);
      void deletePairing(db, code).catch(() => undefined);
    };
    const fail = () => {
      if (flag.done) return;
      end();
      setState({ step: 'failed' });
    };
    void (async () => {
      const keys = await newTvKeys();
      await createPairing(db, code, keys.publicKey);
      if (flag.done) {
        end();
        return;
      }
      setState({ step: 'code', code });
      timer = window.setTimeout(() => {
        end();
        setState({ step: 'expired' });
      }, PAIRING_TTL_MS);
      stop = await watchPairing(
        db,
        code,
        (box) => {
          if (flag.done) return;
          flag.done = true;
          window.clearTimeout(timer);
          void (async () => {
            const token = await open(box, keys, code);
            await deletePairing(db, code).catch(() => undefined);
            await service.signInWithCustomToken(token);
          })().catch(() => {
            flag.done = false;
            fail();
          });
        },
        fail,
      );
      if (isDone()) stop();
    })().catch(fail);
    return () => {
      if (!flag.done) end();
    };
  }, [attempt, service]);

  if (!ready) return null;

  const start = () => {
    if (hasActiveSession()) {
      setState({ step: 'busy-session' });
      return;
    }
    setState({ step: 'starting' });
    setAttempt((n) => n + 1);
  };
  const address = `${window.location.host}/#/tv`;

  return (
    <section className="card stack tv-pair" aria-labelledby={`${id}-h`}>
      <h2 className="h2" id={`${id}-h`}>
        {t('ui.tvLink.tv.title')}
      </h2>
      {state.step === 'code' ? (
        <div className="tv-pair-code">
          <Qr text={`${window.location.origin}/#/tv/${state.code}`} label={t('ui.tvLink.tv.qrLabel')} />
          <div className="stack">
            <p>{t('ui.tvLink.tv.scan', { address })}</p>
            <p className="tv-code">{formatCode(state.code)}</p>
            <p className="muted" role="status">
              {t('ui.tvLink.tv.waiting')}
            </p>
            <div className="row">
              <button
                ref={cancel}
                data-tv-back
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setAttempt(0);
                  setState({ step: 'idle' });
                }}
              >
                {t('ui.tvLink.phone.cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <p className="muted">{t('ui.tvLink.tv.body')}</p>
          {(state.step === 'expired' || state.step === 'failed' || state.step === 'busy-session') && (
            <div className="ban warn" role="alert">
              <p>{state.step === 'busy-session' ? t('ui.account.error.session-active') : t(`ui.tvLink.tv.${state.step}`)}</p>
            </div>
          )}
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={state.step === 'starting'} onClick={start}>
              {t('ui.tvLink.tv.start')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
