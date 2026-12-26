import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { completeEarly, pause, resume, type EngineContext, type EngineResult } from '../../engine/session';
import type { Session } from '../../domain/schema';
import { viewSession } from '../../engine/view';
import { Icon } from '../../app/Icon';
import { recoveryGate } from '../../app/recoveryGate';
import { useStorage } from '../../app/StorageContext';
import { commitResult, type VersionedSession } from '../../storage';
import { liveBridge, onLiveApplied, sessionNow } from '../../sync/live/bridge';
import { compactState } from './compactModel';
import { countdownParts, crossingAt, formatCountdown } from './sessionModel';

const REFRESH_MS = 1000;
const newId = () => crypto.randomUUID();
const ctxAt = (now: number): EngineContext => ({ now, newId });

/**
 * Mini player (thread: keep the session alive while you navigate). Shown on
 * every screen except the session screen while a session is active. It only
 * READS the stored session and derives the time from timestamps, so it is
 * accurate after the tab was in the background. Crossings at zero are stored
 * by the app-wide heartbeat, not here.
 */
export function MiniSession() {
  const { t } = useTranslation();
  const storage = useStorage();
  const navigate = useNavigate();
  const location = useLocation();
  const [stored, setStored] = useState<VersionedSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const hidden = location.pathname === '/session';

  useEffect(() => {
    if (storage.status !== 'ready' || hidden) return;
    let cancelled = false;
    const refresh = () => {
      storage.store.sessions.getActive().then(
        (active) => {
          if (cancelled) return;
          setStored(active);
          setNow(sessionNow(active?.session.id ?? null));
        },
        () => undefined,
      );
    };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    const stopApplied = onLiveApplied(refresh);
    return () => {
      cancelled = true;
      stopApplied();
      window.clearInterval(timer);
    };
  }, [storage, hidden]);

  const run = useCallback(
    (compute: (s: Session, ctx: EngineContext) => EngineResult) => {
      if (!stored || storage.status !== 'ready' || busy.current) return;
      busy.current = true;
      commitResult(storage.store.sessions, stored, compute(stored.session, ctxAt(sessionNow(stored.session.id))))
        .then((result) => {
          if (result.ok) {
            setStored(result.stored);
            liveBridge().afterCommit(result.stored.session);
          }
          setNow(sessionNow(stored.session.id));
        })
        .catch(() => undefined)
        .finally(() => {
          busy.current = false;
        });
    },
    [stored, storage],
  );

  if (hidden || !stored || recoveryGate() === 'pending') return null;
  // Show the stored session just before its zero until the heartbeat has stored the crossing.
  const at = Math.min(now, crossingAt(stored.session) - 1);
  const view = viewSession(stored.session, ctxAt(at));
  const c = compactState(view);
  if (c.kind === 'finished') return null;

  const paused = c.kind === 'paused';
  const waiting = c.kind === 'waiting';
  const label = c.activityKind === 'work' ? t('ui.session.work') : t('ui.session.break');
  const seconds = c.kind === 'waiting' ? 0 : c.seconds;
  const parts = countdownParts(seconds);
  const spoken =
    parts.hours > 0
      ? t('ui.session.spokenHMS', { h: parts.hours, m: parts.minutes, s: parts.seconds })
      : t('ui.session.spokenMS', { m: parts.minutes, s: parts.seconds });
  const goFocus = () => {
    void navigate('/session');
  };

  return (
    <section className={`mini${c.activityKind === 'break' ? ' mini-break' : ''}${paused ? ' mini-paused' : ''}`} aria-label={t('ui.mini.region')}>
      <button type="button" className="mini-main" aria-label={t('ui.mini.open', { name: c.name })} onClick={goFocus}>
        <span className="mini-name">
          {paused && <span className="badge b-solid">{t('ui.session.paused')}</span>} {c.name}
        </span>
        <span className="mini-meta">
          {label}
          {waiting && ` · ${t('ui.mini.waiting')}`}
        </span>
        {!waiting && (
          <span className="cd mini-cd" role="timer" aria-label={spoken} aria-live="off" data-testid="mini-time">
            {formatCountdown(seconds)}
          </span>
        )}
      </button>
      {!waiting && (
        <div className="mini-ctl">
          <button
            type="button"
            className="ibtn ibtn-o ibtn-ink"
            aria-label={paused ? t('ui.session.resume') : t('ui.session.pause')}
            onClick={() => { run(paused ? resume : pause); }}
          >
            <Icon name={paused ? 'play' : 'pause'} />
          </button>
          <button
            type="button"
            className="ibtn ibtn-o"
            aria-label={t('ui.session.completeEarly')}
            title={t('ui.session.completeEarly')}
            onClick={() => { run(completeEarly); }}
          >
            <Icon name="skip" />
          </button>
        </div>
      )}
    </section>
  );
}
