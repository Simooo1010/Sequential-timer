import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Activity } from '../../domain/schema';
import { pause, resume } from '../../engine/session';
import { Icon } from '../../app/Icon';
import { usePreferences } from '../../app/PreferencesContext';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { exitCompact } from '../../platform/compactWindow';
import { currentRuntime } from '../../platform/runtime';
import { alertActivityEnd } from './alerts';
import { compactState } from './compactModel';
import { countdownParts, formatCountdown } from './sessionModel';
import { useSessionController } from './useSessionController';

/**
 * Compact view (build step 4b): current activity, countdown, pause/resume and
 * a control back to the full app. In the Windows app the main window is small
 * and always on top while this route shows (src/platform/compactWindow.ts).
 */
export function CompactScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const onActivityEnd = useCallback(
    (finished: Activity) => {
      alertActivityEnd(preferences, { title: t('ui.session.alert.title'), body: t('ui.session.alert.body', { name: finished.name }) });
    },
    [preferences, t],
  );
  const { state, view, commit } = useSessionController(onActivityEnd);
  const [windowError, setWindowError] = useState(false);
  useDocumentTitle(t('ui.session.compact.title'));

  // Leaving this route another way (for example browser Back) must not leave
  // the window small and always on top (step 4b review nit).
  const exited = useRef(false);
  useEffect(
    () => () => {
      if (exited.current || currentRuntime() !== 'tauri') return;
      // Check after the route change settles: a StrictMode re-mount in dev
      // keeps the hash on #/compact and must not exit compact mode.
      setTimeout(() => {
        if (!window.location.hash.startsWith('#/compact')) {
          exitCompact().catch(() => undefined);
        }
      }, 0);
    },
    [],
  );

  const backToFull = () => {
    setWindowError(false);
    const done = () => {
      exited.current = true;
      void navigate('/session', { replace: true });
    };
    if (currentRuntime() !== 'tauri') {
      done();
      return;
    }
    exitCompact().then(done, () => {
      setWindowError(true);
    });
  };

  const back = (
    <button type="button" className="btn btn-plain sm" onClick={backToFull}>
      <Icon name="back" />
      {t('ui.session.compact.back')}
    </button>
  );

  let body: ReactNode;
  if (state.status === 'loading') {
    body = <p className="muted" role="status">{t('ui.dashboard.loading')}</p>;
  } else if (state.status === 'error') {
    body = <p role="alert">{t('ui.dashboard.storageError')}</p>;
  } else if (state.status === 'none' || !view) {
    body = <p>{t('ui.session.noActive')}</p>;
  } else if (state.recovery) {
    body = <p>{t('ui.session.compact.recovery')}</p>;
  } else {
    const c = compactState(view);
    if (c.kind === 'finished') {
      body = <p>{t('ui.session.compact.finished')}</p>;
    } else {
      const badge = (
        <span className={`badge ${c.activityKind === 'work' ? 'b-work' : 'b-break'}`}>{t(c.activityKind === 'work' ? 'ui.session.work' : 'ui.session.break')}</span>
      );
      body = (
        <>
          <div className="row">
            {c.kind === 'paused' && <span className="badge b-solid">{t('ui.session.paused')}</span>}
            {badge}
          </div>
          <p className="cmp-name">{c.name}</p>
          {c.kind === 'waiting' ? (
            <p>{t('ui.session.compact.waiting')}</p>
          ) : (
            <>
              <CompactCountdown seconds={c.seconds} kind={c.activityKind} />
              {c.kind === 'paused' ? (
                <button type="button" className="btn btn-primary sm" onClick={() => { void commit(resume); }}>
                  <Icon name="play" />
                  {t('ui.session.resume')}
                </button>
              ) : (
                <button type="button" className="btn btn-ink sm" onClick={() => { void commit(pause); }}>
                  <Icon name="pause" />
                  {t('ui.session.pause')}
                </button>
              )}
            </>
          )}
          {state.error && <p role="alert">{t(state.error === 'stale' ? 'ui.session.staleSession' : 'ui.session.commandFailed')}</p>}
        </>
      );
    }
  }

  return (
    <main className="cmp" aria-label={t('ui.session.compact.title')}>
      {body}
      {windowError && <p role="alert">{t('ui.session.compact.failed')}</p>}
      {back}
    </main>
  );
}

function CompactCountdown({ seconds, kind }: { seconds: number; kind: Activity['kind'] }) {
  const { t } = useTranslation();
  const p = countdownParts(seconds);
  const spoken = p.hours > 0 ? t('ui.session.spokenHMS', { h: p.hours, m: p.minutes, s: p.seconds }) : t('ui.session.spokenMS', { m: p.minutes, s: p.seconds });
  return (
    <div className={`cd cmp-cd${kind === 'break' ? ' brk' : ''}`} role="timer" aria-label={spoken} aria-live="off">
      {formatCountdown(seconds)}
    </div>
  );
}
