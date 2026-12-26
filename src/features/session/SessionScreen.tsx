import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Activity, Session } from '../../domain/schema';
import { useStorage } from '../../app/StorageContext';
import { suggestAddMinutes } from './smartAdd';
import { addTime, back, completeEarly, endEarly, pause, restart, resume, skip, startNext } from '../../engine/session';
import { countdownSeconds, type SessionView } from '../../engine/view';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { useWallClock } from '../../app/useWallClock';
import { Icon } from '../../app/Icon';
import { formatElapsed, formatFocusTotal } from '../format';
import { focusTimes, formatClock, formatLeft } from './focusInfo';
import { sessionSummary } from '../history/historyModel';
import { countdownParts, formatCountdown, nextIsRevisit, parseAddMinutes, sessionErrorKey } from './sessionModel';
import { useSessionController } from './useSessionController';
import { UpcomingEditor } from './UpcomingEditor';
import { alertActivityEnd } from './alerts';
import { useShortcuts } from '../../app/useShortcuts';
import { useHeaderSlot } from '../../app/HeaderSlot';
import { usePreferences } from '../../app/PreferencesContext';
import { currentRuntime } from '../../platform/runtime';
import { enterCompact } from '../../platform/compactWindow';
import { Tape } from '../tape/Tape';
import { SoundQuick } from '../sounds/SoundQuick';
import { LiveAlertsLine, LiveNotice } from '../../sync/live/LiveBanner';
import { useWakeLock } from './useWakeLock';
import { useSessionSound } from '../sounds/useSessionSound';
import { elapsedFraction, finishedBlocks, sessionBlocks, sessionRemainingMs, type TapeBlockData } from '../tape/tapeModel';

export function SessionScreen() {
  const { t } = useTranslation();
  const { preferences } = usePreferences();
  const onActivityEnd = useCallback(
    (finished: Activity) => {
      alertActivityEnd(preferences, { title: t('ui.session.alert.title'), body: t('ui.session.alert.body', { name: finished.name }) });
    },
    [preferences, t],
  );
  const { state, view, commit, recover } = useSessionController(onActivityEnd);
  const [upcomingOpen, setUpcomingOpen] = useState(false);
  const history = useHistory();
  useDocumentTitle(t('ui.session.title'));
  useSessionSound(view);
  useWakeLock(view !== null && (view.session.state === 'running' || view.session.state === 'waiting'));

  if (state.status === 'loading') {
    return (
      <div className="body narrow">
        <p className="muted" role="status">
          {t('ui.dashboard.loading')}
        </p>
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="body narrow">
        <h1 className="h1">{t('ui.session.title')}</h1>
        <div className="ban warn" role="alert">
          <Icon name="info" />
          <p>{t('ui.dashboard.storageError')}</p>
        </div>
      </div>
    );
  }
  if (state.status === 'none' || !view) {
    return (
      <div className="body narrow center">
        <h1 className="h1">{t('ui.session.noActive')}</h1>
        <p className="lead">{t('ui.session.noActiveBody')}</p>
        <Link className="btn btn-primary" to="/plan">
          {t('ui.session.goPlan')}
        </Link>
      </div>
    );
  }

  const errorBanner = state.error && (
    <div className="ban warn" role="alert">
      <Icon name="info" />
      <p>{t(sessionErrorKey(state.error))}</p>
    </div>
  );

  if (state.recovery && state.recovery.kind === 'choice') {
    return <RecoveryDialog view={view} awayMs={state.recovery.estimatedAwayMs} clockBack={state.recovery.clockWentBackward} onChoose={recover} />;
  }

  if (view.phase === 'completed' || view.phase === 'ended-early') return <Summary view={view} />;

  const run = (fn: Parameters<typeof commit>[0]) => {
    void commit(fn);
  };

  // Sub-step 3f: edit and reorder upcoming activities while the session runs.
  const buildUpcoming = (withCompact: boolean) =>
    upcomingOpen ? (
      <div className="body narrow">
        <UpcomingEditor session={view.session} commit={commit} onClose={() => { setUpcomingOpen(false); }} />
      </div>
    ) : (
      <div className="ctl">
        <button type="button" className="btn btn-plain sm" onClick={() => { setUpcomingOpen(true); }}>
          <Icon name="edit" />
          {t('ui.session.upcoming.open')}
        </button>
        {withCompact && <CompactButton />}
      </div>
    );
  const upcoming = buildUpcoming(true);

  if (view.phase === 'waiting' && view.waitReason === 'revisit-finished') {
    return (
      <div className="body center">
        {errorBanner}
        <LiveNotice />
        <LiveAlertsLine className="muted small" />
        <Revisit view={view} history={history} onAdd={(seconds) => { run((s, c) => addTime(s, seconds, c)); }} onRestart={() => { run(restart); }} onContinue={() => { run(startNext); }} onBack={() => { run((s, c) => back(s, c)); }} />
      </div>
    );
  }

  if (view.phase === 'waiting' || view.phase === 'handoff') {
    return (
      <div className="body center">
        {errorBanner}
        <LiveNotice />
        <LiveAlertsLine className="muted small" />
        <Handoff
          view={view}
          onPause={() => { run(pause); }}
          onResume={() => { run(resume); }}
          onStartNext={() => { run(startNext); }}
          onBack={() => { run((s, c) => back(s, c)); }}
        />
        {view.phase === 'waiting' && upcoming}
      </div>
    );
  }

  return (
    <>
      {errorBanner && <div className="body narrow">{errorBanner}</div>}
      <LiveNotice wrap />
      <FocusView
        view={view}
        onPause={() => { run(pause); }}
        onResume={() => { run(resume); }}
        onSkip={() => { run(skip); }}
        onComplete={() => { run(completeEarly); }}
        onBack={() => { run((s, c) => back(s, c)); }}
        onEnd={() => { run(endEarly); }}
        onAdd={(seconds) => { run((s, c) => addTime(s, seconds, c)); }}
        history={history}
      />
      {buildUpcoming(false)}
    </>
  );
}

/** Finished sessions, read once, for the smart Add time suggestions. Empty until loaded or on error. */
function useHistory(): readonly Session[] {
  const storage = useStorage();
  const [items, setItems] = useState<readonly Session[]>([]);
  useEffect(() => {
    if (storage.status !== 'ready') return;
    let cancelled = false;
    storage.store.sessions.history().then(
      (h) => { if (!cancelled) setItems(h.items); },
      () => { /* Suggestions fall back to the planned length. */ },
    );
    return () => { cancelled = true; };
  }, [storage]);
  return items;
}

/** Step 4b: only the Windows app has the compact always-on-top view. */
function CompactButton({ header }: { header?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  if (currentRuntime() !== 'tauri') return null;
  const open = () => {
    setFailed(false);
    enterCompact().then(
      () => {
        void navigate('/compact', { replace: true });
      },
      () => {
        setFailed(true);
      },
    );
  };
  return (
    <>
      <button type="button" className={header ? 'btn btn-ghost sm ah-pill' : 'btn btn-plain sm'} onClick={open}>
        {!header && <Icon name="minimize" />}
        {t('ui.session.compact.open')}
      </button>
      {failed && <p role="alert">{t('ui.session.compact.failed')}</p>}
    </>
  );
}

function TypeBadge({ activity }: { activity: Activity }) {
  const { t } = useTranslation();
  return <span className={`badge ${activity.kind === 'work' ? 'b-work' : 'b-break'}`}>{t(activity.kind === 'work' ? 'ui.session.work' : 'ui.session.break')}</span>;
}

/** Countdown with a spoken name read on demand (not announced every second). */
function Countdown({ seconds, kind, zero, small, long }: { seconds: number; kind: Activity['kind']; zero?: boolean; small?: boolean; long?: boolean }) {
  const { t } = useTranslation();
  const p = countdownParts(seconds);
  const spoken = p.hours > 0 ? t('ui.session.spokenHMS', { h: p.hours, m: p.minutes, s: p.seconds }) : t('ui.session.spokenMS', { m: p.minutes, s: p.seconds });
  return (
    <div className={`cd${zero ? ' zero' : kind === 'break' ? ' brk' : ''}${small ? ' mid' : ''}${long ? ' cd-long' : ''}`} role="timer" aria-label={spoken} aria-live="off">
      {formatCountdown(seconds)}
    </div>
  );
}

function Progress({ view }: { view: SessionView }) {
  const blocks = sessionBlocks(view.session);
  const fraction = elapsedFraction(view.visitElapsedMs, view.visitElapsedMs + view.remainingMs);
  const { t } = useTranslation();
  // Design: each block shows its length; the current one shows the time left.
  const detail = (b: TapeBlockData) => (b.state === 'current' ? t('ui.session.timeLeftShort', { time: formatCountdown(countdownSeconds(view.remainingMs)) }) : formatCountdown(b.seconds));
  return <Tape blocks={blocks} showNames playhead={fraction} detail={detail} />;
}

/**
 * Stage: two identical layers. The overlay is drawn in the field colour and clipped
 * from the right, so the digits change colour where the wipe edge crosses them.
 * The overlay is aria-hidden: the text exists once for screen readers.
 */
function Stage({ view }: { view: SessionView }) {
  const { t } = useTranslation();
  const { preferences } = usePreferences();
  const kind = view.current.kind;
  const fraction = elapsedFraction(view.visitElapsedMs, view.visitElapsedMs + view.remainingMs);
  const seconds = countdownSeconds(view.remainingMs);
  const label = t(kind === 'work' ? 'ui.session.work' : 'ui.session.break');
  // h:mm:ss needs a smaller size than mm:ss to fit the stage width.
  const long = seconds >= 3600;
  const layer = (hidden: boolean) => (
    <div className={`stage-layer${hidden ? ' stage-over' : ''}`} aria-hidden={hidden ? true : undefined} style={hidden ? ({ '--wipe-rest': `${((1 - fraction) * 100).toFixed(3)}%` } as CSSProperties) : undefined}>
      <span className="stage-label">{label}</span>
      {hidden ? <div className="title">{view.current.name}</div> : <h1 className="title">{view.current.name}</h1>}
      {hidden ? <div className={`cd${long ? ' cd-long' : ''}`}>{formatCountdown(seconds)}</div> : <Countdown seconds={seconds} kind={kind} long={long} />}
    </div>
  );
  return (
    <div className={`stage ${kind === 'break' ? 'stage-break' : 'stage-work'}${view.paused ? ' stage-paused' : ''}`}>
      {layer(false)}
      {layer(true)}
      {view.paused && <span className="stage-chip stage-chip-l">{t('ui.session.paused')}</span>}
      {preferences.focusInfo.elapsed && (
        <span className="stage-chip">
          {t('ui.session.elapsedOf', { elapsed: formatElapsed(view.visitElapsedMs), planned: formatElapsed(view.current.durationSeconds * 1000) })}
        </span>
      )}
    </div>
  );
}

function sessionTitle(view: SessionView, fallback: string): string {
  return view.session.plan.title || fallback;
}

function FocusView({ view, onPause, onResume, onSkip, onComplete, onBack, onEnd, onAdd, history }: { view: SessionView; onPause: () => void; onResume: () => void; onSkip: () => void; onComplete: () => void; onBack: () => void; onEnd: () => void; onAdd: (seconds: number) => void; history: readonly Session[] }) {
  const { t } = useTranslation();
  const { language, preferences } = usePreferences();
  const info = preferences.focusInfo;
  // Refreshed every second, like the countdown it is added to, so the end time does not drift.
  const now = useWallClock(1_000);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const plan = view.session.plan;
  useShortcuts({
    'toggle-pause': view.paused ? onResume : onPause,
    back: view.session.currentIndex === 0 ? undefined : onBack,
    skip: onSkip,
    complete: onComplete,
  });
  const leftMs = sessionRemainingMs(view.session, view.remainingMs);
  const slot = useHeaderSlot();
  const auto = plan.transitionMode === 'automatic';
  const kind = t(view.current.kind === 'work' ? 'ui.session.work' : 'ui.session.break');
  const times = focusTimes(now, view.remainingMs, leftMs);
  return (
    <section className="fv fv-tape" aria-label={view.current.name}>
      {slot &&
        createPortal(
          <>
            {plan.title && <span className="ah-title">{plan.title}</span>}
            <div className="ah-ctl">
              <span className="ah-pill ah-state">
                {auto && <span className="ah-dot" aria-hidden="true" />}
                {t(auto ? 'ui.session.autoOn' : 'ui.session.autoOff')}
              </span>
              <CompactButton header />
            </div>
          </>,
          slot,
        )}
      <p className="fv-note">
        {t('ui.session.alertsNote')}
      </p>
      <LiveAlertsLine className="fv-note" />
      {(info.progress || info.sessionEnd) && (
        <div className="fv-ctx">
          {info.progress && (
            <span className="lab">
              {t('ui.session.step', { title: sessionTitle(view, t('ui.session.untitled')), kind, position: view.session.currentIndex + 1, count: plan.activities.length })}
            </span>
          )}
          {info.sessionEnd && <span className="fv-ends">{t('ui.session.ends', { time: formatClock(times.sessionEndAt, language), minutes: Math.ceil(leftMs / 60_000) })}</span>}
        </div>
      )}
      <Stage key={`${view.session.currentIndex}-${view.session.visits.length}`} view={view} />
      {(info.currentTime || info.activityEnd || info.sessionLeft) && (
        <ul className="fv-info" aria-label={t('ui.session.info.label')}>
          {info.currentTime && <li>{t('ui.session.info.now', { time: formatClock(now, language) })}</li>}
          {info.activityEnd && <li>{t('ui.session.info.activityEnds', { time: formatClock(times.activityEndAt, language) })}</li>}
          {info.sessionLeft && <li>{t('ui.session.info.sessionLeft', { left: formatLeft(leftMs) })}</li>}
        </ul>
      )}
      <div className="dock">
        <div className="dock-row">
          <Neighbour label={t('ui.session.previous')} activity={view.previous} />
          <div className="dock-ctl">
            <button type="button" className="ibtn ibtn-o ibtn-lg" aria-label={t('ui.session.back')} onClick={onBack} disabled={view.session.currentIndex === 0}>
              <Icon name="back" />
            </button>
            {view.paused ? (
              <button type="button" className="btn btn-ink btn-main" onClick={onResume}>
                <Icon name="play" />
                {t('ui.session.resume')}
              </button>
            ) : (
              <button type="button" className="btn btn-ink btn-main" onClick={onPause}>
                <Icon name="pause" />
                {t('ui.session.pause')}
              </button>
            )}
            <button type="button" className="ibtn ibtn-o ibtn-lg" aria-label={t('ui.session.skip')} onClick={onSkip}>
              <Icon name="skip" />
            </button>
            <button type="button" className="ibtn ibtn-o ibtn-lg" aria-label={t('ui.session.completeEarly')} title={t('ui.session.completeEarly')} onClick={onComplete}>
              <Icon name="check" />
            </button>
            <button type="button" className="btn btn-link" onClick={() => { setConfirmEnd(true); }}>
              {t('ui.session.end')}
            </button>
          </div>
          <Neighbour label={t('ui.session.next')} activity={view.next} right />
        </div>
        <Progress view={view} />
      </div>
      <SoundQuick kind={view.current.kind} />
      <SmartAdd activity={view.current} history={history} session={view.session} onAdd={onAdd} />
      {view.current.note && <p className="quiet">{view.current.note}</p>}
      {confirmEnd && (
        <ConfirmEnd
          onCancel={() => { setConfirmEnd(false); }}
          onConfirm={() => {
            setConfirmEnd(false);
            onEnd();
          }}
        />
      )}
    </section>
  );
}

/** Smart Add time buttons: steps predicted from history, name and length (smartAdd.ts). */
function SmartAdd({ activity, history, session, onAdd }: { activity: Activity; history: readonly Session[]; session: Session; onAdd: (seconds: number) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const steps = suggestAddMinutes(activity, [...history, session]);
  return (
    <div className="row center smart-add" role="group" aria-labelledby={id}>
      <span className="lab" id={id}>{t('ui.session.revisit.addTime')}</span>
      {steps.map((m) => (
        <button key={m} type="button" className="chip" onClick={() => { onAdd(m * 60); }}>
          {t('ui.session.revisit.addMinutes', { count: m })}
        </button>
      ))}
    </div>
  );
}

/** "Before" / "Next" text in the dock: name and planned length. */
function Neighbour({ label, activity, right }: { label: string; activity: Activity | null; right?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={`dock-side${right ? ' r' : ''}`}>
      <span className="lab">{label}</span>
      <span className="nm">
        {activity ? (
          <>
            <span className="nm-name">{activity.name}</span>
            <span className="dur">{formatCountdown(activity.durationSeconds)}</span>
          </>
        ) : (
          t('ui.session.none')
        )}
      </span>
    </div>
  );
}

function ConfirmEnd({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dlg" aria-labelledby={`${id}-t`} onClose={onCancel}>
      <div className="stack lg">
        <h2 className="h2" id={`${id}-t`}>
          {t('ui.session.endDialog.title')}
        </h2>
        <p>{t('ui.session.endDialog.body')}</p>
        <div className="acts">
          <button type="button" className="btn btn-ghost" onClick={() => { ref.current?.close(); }}>
            {t('ui.session.endDialog.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={onConfirm}>
            {t('ui.session.endDialog.confirm')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Handoff({ view, onPause, onResume, onStartNext, onBack }: { view: SessionView; onPause: () => void; onResume: () => void; onStartNext: () => void; onBack: () => void }) {
  const { t } = useTranslation();
  const info = view.handoff;
  const auto = view.phase === 'handoff';
  useShortcuts({
    'toggle-pause': auto ? (view.paused ? onResume : onPause) : undefined,
    back: auto ? undefined : onBack,
  });
  if (!info) return null;
  const revisit = nextIsRevisit(view);
  const status = info.finished.status === 'completed' ? t('ui.session.handoff.finished') : info.finished.status === 'skipped' ? t('ui.session.handoff.skipped') : t('ui.session.handoff.inProgress');
  const eyebrow = auto
    ? t('ui.session.handoff.eyebrowAuto', { seconds: countdownSeconds(view.remainingMs) })
    : t(view.waitReason === 'skipped' ? 'ui.session.handoff.eyebrowSkipped' : 'ui.session.handoff.eyebrowManual');
  return (
    <div className={`stack lg handoff${auto ? ' handoff-auto' : ''}`} style={{ width: '100%', alignItems: 'center' }}>
      <div className="stack" style={{ alignItems: 'center' }}>
        <p className="eyebrow red">{eyebrow}</p>
        <h1 className="h1">{info.next ? t('ui.session.handoff.titleNext', { name: info.next.name }) : t('ui.session.handoff.titleDone')}</h1>
      </div>
      {auto && (
        <div className="rem">
          <Countdown seconds={countdownSeconds(view.remainingMs)} kind={view.current.kind} small />
          {view.paused && <span className="badge b-solid">{t('ui.session.paused')}</span>}
        </div>
      )}
      <div className="split">
        <div className="split-col">
          <span className="lab">{status}</span>
          <h2 className="split-name">{info.finished.activity.name}</h2>
          <div className="row">
            <TypeBadge activity={info.finished.activity} />
          </div>
          <div className="kv">
            <div>
              <span className="k">{t('ui.session.handoff.planned')}</span>
              <span className="v">{formatElapsed(info.finished.plannedSeconds * 1000)}</span>
            </div>
            <div>
              <span className="k">{t('ui.session.handoff.actual')}</span>
              <span className="v">{formatElapsed(info.finished.actualMs)}</span>
            </div>
          </div>
        </div>
        {info.next ? (
          <div className={`split-col${info.next.kind === 'break' ? ' split-break' : ''}`}>
            <span className="lab">{t(revisit ? 'ui.session.handoff.revisitNext' : 'ui.session.handoff.upNext')}</span>
            <h2 className="split-name">{info.next.name}</h2>
            <div className="row">
              <TypeBadge activity={info.next} />
            </div>
            <div className="kv">
              <div>
                <span className="k">{t('ui.session.handoff.planned')}</span>
                <span className="v">{formatElapsed(info.next.durationSeconds * 1000)}</span>
              </div>
            </div>
            {info.next.note && <p className="small">{info.next.note}</p>}
            {revisit && <p className="small">{t('ui.session.handoff.revisitNote')}</p>}
          </div>
        ) : (
          <div className="split-col">
            <p>{t('ui.session.handoff.lastStep')}</p>
          </div>
        )}
      </div>
      <Progress view={view} />
      <div className="row center mstack">
        {auto ? (
          view.paused ? (
            <button type="button" className="btn btn-primary" onClick={onResume}>
              <Icon name="play" />
              {t('ui.session.resume')}
            </button>
          ) : (
            <button type="button" className="btn btn-ink" onClick={onPause}>
              <Icon name="pause" />
              {t('ui.session.pause')}
            </button>
          )
        ) : (
          <>
            <button type="button" className="btn btn-ghost" onClick={onBack}>
              <Icon name="back" />
              {t('ui.session.back')}
            </button>
            <button type="button" className="btn btn-primary" onClick={onStartNext}>
              <Icon name="play" />
              {info.next ? t('ui.session.startNext') : t('ui.session.finish')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Revisit({ view, history, onAdd, onRestart, onContinue, onBack }: { view: SessionView; history: readonly Session[]; onAdd: (seconds: number) => void; onRestart: () => void; onContinue: () => void; onBack: () => void }) {
  const { t } = useTranslation();
  const [custom, setCustom] = useState('');
  const [error, setError] = useState(false);
  const id = useId();
  useShortcuts({ back: view.session.currentIndex === 0 ? undefined : onBack });
  return (
    <section className="fv" aria-label={view.current.name}>
      <div className="row center">
        <span className="badge b-ok">{t('ui.session.revisit.eyebrow')}</span>
        <TypeBadge activity={view.current} />
      </div>
      <div className="stage stage-still">
        <div className="stage-layer">
          <h1 className="title">{view.current.name}</h1>
          <Countdown seconds={0} kind={view.current.kind} zero />
        </div>
      </div>
      <p className="quiet">{t('ui.session.revisit.body')}</p>
      <div className="stack" style={{ alignItems: 'center' }}>
        <span className="lbl" id={`${id}-add`}>
          {t('ui.session.revisit.addTime')}
        </span>
        <div className="chips" role="group" aria-labelledby={`${id}-add`}>
          {suggestAddMinutes(view.current, [...history, view.session]).map((m) => (
            <button key={m} type="button" className="chip" onClick={() => { onAdd(m * 60); }}>
              {t('ui.session.revisit.addMinutes', { count: m })}
            </button>
          ))}
        </div>
        <form
          noValidate
          className="row center"
          onSubmit={(e) => {
            e.preventDefault();
            const seconds = parseAddMinutes(custom);
            if (seconds === null) {
              setError(true);
              return;
            }
            onAdd(seconds);
          }}
        >
          <div className="fld" style={{ maxWidth: 220 }}>
            <label className="lbl" htmlFor={`${id}-min`}>
              {t('ui.session.revisit.custom')}
            </label>
            <input
              id={`${id}-min`}
              className="inp"
              inputMode="numeric"
              value={custom}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-err ${id}-hint` : `${id}-hint`}
              onChange={(e) => {
                setCustom(e.target.value);
                setError(false);
              }}
            />
          </div>
          <button type="submit" className="btn btn-ghost sm">
            {t('ui.session.revisit.customAdd')}
          </button>
        </form>
        {error && (
          <div className="err" id={`${id}-err`}>
            {t('ui.session.revisit.customError')}
          </div>
        )}
        <div className="hint small muted" id={`${id}-hint`}>
          {t('ui.session.revisit.customHint')}
        </div>
      </div>
      <div className="ctl">
        <button type="button" className="btn btn-ghost" onClick={onRestart}>
          <Icon name="restart" />
          {t('ui.session.restart')}
        </button>
        <button type="button" className="btn btn-primary" onClick={onContinue}>
          <Icon name="play" />
          {view.next ? t('ui.session.continueNext') : t('ui.session.finish')}
        </button>
      </div>
      <div className="ctl">
        <button type="button" className="btn btn-plain sm" onClick={onBack} disabled={view.session.currentIndex === 0}>
          <Icon name="back" />
          {t('ui.session.back')}
        </button>
      </div>
    </section>
  );
}

function Summary({ view }: { view: SessionView }) {
  const { t } = useTranslation();
  const sum = sessionSummary(view.session);
  return (
    <div className="body center">
      <div className="stack" style={{ alignItems: 'center' }}>
        <p className="eyebrow red">{sessionTitle(view, t('ui.session.untitled'))}</p>
        <h1 className="h1">{t(sum.endedEarly ? 'ui.session.summary.endedEarly' : 'ui.session.summary.completed')}</h1>
        {sum.endedEarly && <p className="lead">{t('ui.session.summary.endedEarlyNote')}</p>}
      </div>
      <div className="sum-tape">
        <Tape blocks={finishedBlocks(view.session)} showNames />
      </div>
      <div className="stats">
        <div>
          <span className="k">{t('ui.history.summary.focus')}</span>
          <span className="v">{formatFocusTotal(sum.focusMs)}</span>
        </div>
        <div>
          <span className="k">{t('ui.history.summary.actual')}</span>
          <span className="v">{formatElapsed(sum.actualMs)}</span>
        </div>
        <div>
          <span className="k">{t('ui.history.summary.planned')}</span>
          <span className="v">{formatElapsed(sum.plannedMs)}</span>
        </div>
        <div>
          <span className="k">{t('ui.history.summary.completed')}</span>
          <span className="v">
            {sum.completed}/{sum.total}
          </span>
        </div>
      </div>
      <div className="row center mstack">
        <Link className="btn btn-primary" to="/">
          {t('ui.session.summary.home')}
        </Link>
        <Link className="btn btn-ghost" to={`/history/${view.session.id}`}>
          {t('ui.session.summary.history')}
        </Link>
      </div>
    </div>
  );
}

/**
 * Mini tape in the recovery dialog (spec section 5): solid playhead where the
 * timer was saved, dashed playhead where the clock says it should be now.
 * Blocks are linear in time here, so both marks are exact.
 */
function RecoveryTape({ view, awayMs }: { view: SessionView; awayMs: number }) {
  const { t } = useTranslation();
  const acts = view.session.plan.activities;
  const total = acts.reduce((sum, a) => sum + a.durationSeconds, 0);
  if (total <= 0) return null;
  const before = acts.slice(0, view.session.currentIndex).reduce((sum, a) => sum + a.durationSeconds, 0);
  const saved = Math.min(total, before + Math.max(0, view.current.durationSeconds - view.remainingMs / 1000));
  const estimate = Math.min(total, saved + awayMs / 1000);
  const pct = (sec: number) => `${((sec / total) * 100).toFixed(2)}%`;
  return (
    <figure className="rtape">
      <div className="rtape-row" aria-hidden="true">
        {acts.map((a, i) => (
          <span key={a.id} className={`rtape-b${a.kind === 'break' ? ' tb-break' : ''}${i < view.session.currentIndex ? ' done' : ''}`} style={{ flex: `${a.durationSeconds} 1 0` }} />
        ))}
        <span className="rtape-ph saved" style={{ left: pct(saved) }} />
        <span className="rtape-ph est" style={{ left: pct(estimate) }} />
      </div>
      <figcaption className="rtape-key small">
        <span><span className="rtape-k saved" aria-hidden="true" />{t('ui.session.recovery.tapeSaved')}</span>
        <span><span className="rtape-k est" aria-hidden="true" />{t('ui.session.recovery.tapeNow')}</span>
      </figcaption>
    </figure>
  );
}

function RecoveryDialog({ view, awayMs, clockBack, onChoose }: { view: SessionView; awayMs: number; clockBack: boolean; onChoose: (c: 'apply-estimate' | 'resume-from-saved') => void }) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<'apply-estimate' | 'resume-from-saved'>('resume-from-saved');
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <div className="body narrow">
      <dialog
        ref={ref}
        className="dlg"
        aria-labelledby={`${id}-t`}
        onCancel={(e) => {
          // A choice is required: Escape does not dismiss the dialog.
          e.preventDefault();
        }}
      >
        <div className="stack lg">
          <h2 className="h2" id={`${id}-t`}>
            {t('ui.session.recovery.title')}
          </h2>
          <p>{t('ui.session.recovery.body', { name: view.current.name })}</p>
          <div className="ban warn" role="note">
            <Icon name="info" />
            <div>
              <p className="h3">{clockBack ? t('ui.session.recovery.clockBack') : t('ui.session.recovery.away', { time: formatElapsed(awayMs) })}</p>
              <p className="small">{t('ui.session.recovery.uncertain')}</p>
            </div>
          </div>
          {!clockBack && <RecoveryTape view={view} awayMs={awayMs} />}
          <div className="stack" role="radiogroup" aria-labelledby={`${id}-t`}>
            {(['apply-estimate', 'resume-from-saved'] as const).map((c) => (
              <button key={c} type="button" role="radio" aria-checked={choice === c} className={`opt${choice === c ? ' sel' : ''}`} onClick={() => { setChoice(c); }}>
                <span className="radio" aria-hidden="true" />
                <span>
                  <span className="ot">{t(c === 'apply-estimate' ? 'ui.session.recovery.apply' : 'ui.session.recovery.resume')}</span>
                  <span className="od">{t(c === 'apply-estimate' ? 'ui.session.recovery.applyHint' : 'ui.session.recovery.resumeHint')}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                ref.current?.close();
                onChoose(choice);
              }}
            >
              {t('ui.session.recovery.confirm')}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

