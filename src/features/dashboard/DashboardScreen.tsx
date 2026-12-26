import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Sequence, Session } from '../../domain/schema';
import { completedActivityCount, dashboardTotals, sessionFocusMs, workActivityCount } from '../../engine/stats';
import { useSyncedDataVersion } from '../../sync/syncedData';
import { useStorage } from '../../app/StorageContext';
import { usePreferences } from '../../app/PreferencesContext';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { Icon } from '../../app/Icon';
import { recoveryGate, subscribeRecoveryGate } from '../../app/recoveryGate';
import { formatDateTime, formatFocusTotal, formatPlanned, formatShortDate } from '../format';
import { chartBars, tapeRows, type ChartPeriod } from './chartModel';
import { FocusChart } from './FocusChart';
import { TemplatePicker } from '../starter/TemplatePicker';
import { MiniTape } from '../tape/Tape';
import { finishedBlocks, type TapeBlockData } from '../tape/tapeModel';

const RECENT_COUNT = 3;

interface DashboardData {
  history: Session[];
  sequences: Sequence[];
  invalidCount: number;
  /** Name of the session in progress on this device, if any. */
  activeTitle: string | null;
}

export function DashboardScreen() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const storage = useStorage();
  const syncedVersion = useSyncedDataVersion();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [period, setPeriod] = useState<ChartPeriod>('day');
  // #25 review nit 2: while a recovery choice is open, say so on Home.
  const recoveryPending = useSyncExternalStore(subscribeRecoveryGate, () => recoveryGate() === 'pending');
  const periodLabel = useId();
  // "now" for the chart is read once per load, so the chart does not move while open.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (storage.status !== 'ready') return;
    let cancelled = false;
    Promise.all([
      storage.store.sessions.history(),
      storage.store.sequences.list(),
      // A damaged active record must not hide the dashboard: treat it as no active session.
      storage.store.sessions.getActive().catch(() => null),
    ]).then(
      ([history, sequences, active]) => {
        if (cancelled) return;
        setNow(Date.now());
        setData({
          history: history.items,
          sequences: [...sequences.items].sort((a, b) => b.updatedAt - a.updatedAt),
          invalidCount: history.invalidIds.length + sequences.invalidIds.length,
          activeTitle: active ? active.session.plan.title : null,
        });
      },
      () => {
        // A read can fail (for example a transaction error or a full disk): show a message, not endless "Loading".
        if (!cancelled) setLoadFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [storage, syncedVersion]);

  const empty = data !== null && data.history.length === 0;
  const title = t(empty ? 'ui.dashboard.titleEmpty' : 'ui.dashboard.title');
  useDocumentTitle(t('ui.home.title'));

  if (storage.status === 'error' || loadFailed) {
    return (
      <div className="body">
        <h1 className="h1">{t('ui.home.title')}</h1>
        <div className="ban warn" role="alert">
          <Icon name="info" />
          <p>{t('ui.dashboard.storageError')}</p>
        </div>
      </div>
    );
  }

  const totals = dashboardTotals(data?.history ?? []);
  const bars = chartBars(data?.history ?? [], period, now);
  const hasFocus = bars.some((b) => b.focusMs > 0);
  const first = bars[0];
  const last = bars.at(-1);
  const total = (items: readonly { durationSeconds: number }[]) => items.reduce((sum, a) => sum + a.durationSeconds, 0);
  const seqScale = Math.max(0, ...(data?.sequences ?? []).map((s) => total(s.activities)));
  const recentScale = Math.max(0, ...(data?.history ?? []).slice(0, RECENT_COUNT).map((s) => total(s.plan.activities)));

  return (
    <div className="body dash">
      <div className="row between mstack">
        <div className="stack">
          <p className="lab">{t('ui.dashboard.eyebrow')}</p>
          <h1 className="h1">{data === null ? t('ui.home.title') : title}</h1>
        </div>
        <Link className="btn btn-primary btn-hero" to="/plan">
          <Icon name="plus" />
          {t('ui.dashboard.newSession')}
        </Link>
      </div>

      {data === null ? (
        <p className="muted" role="status">
          {t('ui.dashboard.loading')}
        </p>
      ) : (
        <>
          {data.activeTitle !== null && (
            <div className="ban info" role="status">
              <Icon name="clock" />
              <div className="stack" style={{ gap: 8 }}>
                <p className="h3">{t('ui.dashboard.active.title', { title: data.activeTitle || t('ui.session.untitled') })}</p>
                {recoveryPending && <p>{t('ui.dashboard.active.recoveryPending')}</p>}
                <div>
                  <Link className="btn btn-primary sm" to="/session">
                    {t('ui.dashboard.active.continue')}
                  </Link>
                </div>
              </div>
            </div>
          )}
          {data.invalidCount > 0 && (
            <div className="ban warn" role="status">
              <Icon name="info" />
              <p>{t('ui.dashboard.damaged', { count: data.invalidCount })}</p>
            </div>
          )}

          {empty && data.sequences.length === 0 && <TemplatePicker />}

          <div className="grid g3">
            <Metric label={t('ui.dashboard.metrics.focus')} value={formatFocusTotal(totals.focusMs)} hint={t('ui.dashboard.metrics.focusHint')} />
            <Metric label={t('ui.dashboard.metrics.sessions')} value={String(totals.completedSessions)} hint={t('ui.dashboard.metrics.sessionsHint')} />
            <Metric
              label={t('ui.dashboard.metrics.activities')}
              value={String(totals.completedActivities)}
              hint={t('ui.dashboard.metrics.activitiesHint')}
            />
          </div>

          <div className="grid g-main">
            <section className="card lg stack" aria-labelledby={`${periodLabel}-title`}>
              <div className="row between">
                <div>
                  <h2 className="h3" id={`${periodLabel}-title`}>
                    {t('ui.dashboard.chart.title')}
                  </h2>
                  {first && last && (
                    <p className="small muted">
                      {period === 'day'
                        ? t('ui.dashboard.chart.dailyCaption', {
                            from: formatShortDate(first.dateMs, language),
                            to: formatShortDate(last.dateMs, language),
                          })
                        : t('ui.dashboard.chart.weeklyCaption', { from: formatShortDate(first.dateMs, language) })}
                    </p>
                  )}
                </div>
                <div className="seg" role="group" aria-label={t('ui.dashboard.chart.period')}>
                  {(['day', 'week'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={period === p}
                      onClick={() => {
                        setPeriod(p);
                      }}
                    >
                      {t(p === 'day' ? 'ui.dashboard.chart.daily' : 'ui.dashboard.chart.weekly')}
                    </button>
                  ))}
                </div>
              </div>
              {hasFocus ? (
                <FocusChart bars={bars} rows={tapeRows(data.history, bars, period)} period={period} />
              ) : (
                <EmptyBox title={t('ui.dashboard.chart.emptyTitle')} body={t('ui.dashboard.chart.emptyBody')} />
              )}
            </section>

            <section className="card lg stack">
              <h2 className="h3">{t('ui.dashboard.sequences.title')}</h2>
              {data.sequences.length === 0 ? (
                <EmptyBox title={t('ui.dashboard.sequences.emptyTitle')} body={t('ui.dashboard.sequences.emptyBody')} />
              ) : (
                <ul className="list-plain">
                  {data.sequences.map((s) => (
                    <li key={s.id}>
                      <div className="li-main">
                        <div className="h3">{s.title}</div>
                        <MiniTape blocks={sequenceBlocks(s)} scaleSeconds={seqScale} />
                        <div className="small muted">
                          {t('ui.dashboard.sequences.line', {
                            count: s.activities.length,
                            duration: formatPlanned(s.activities.reduce((sum, a) => sum + a.durationSeconds, 0)),
                          })}
                        </div>
                      </div>
                      <Link className="go" to={`/plan?sequence=${s.id}`} aria-label={t('ui.dashboard.sequences.open', { title: s.title })}>
                        <Icon name="arrow" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="card lg stack">
            <div className="row between">
              <h2 className="h3">{t('ui.dashboard.recent.title')}</h2>
              {!empty && (
                <Link className="small" to="/history">
                  {t('ui.dashboard.recent.viewAll')}
                </Link>
              )}
            </div>
            {empty ? (
              <EmptyBox title={t('ui.dashboard.recent.emptyTitle')} body={t('ui.dashboard.recent.emptyBody')} />
            ) : (
              <ul className="list-plain">
                {data.history.slice(0, RECENT_COUNT).map((s) => {
                  const name = s.plan.title || t('ui.dashboard.recent.untitled');
                  return (
                    <li key={s.id}>
                      <div className="li-main">
                        <div className="h3">{name}</div>
                        <MiniTape blocks={finishedBlocks(s)} scaleSeconds={recentScale} />
                        <div className="small muted">
                          {t('ui.dashboard.recent.line', {
                            date: formatDateTime(s.startedAt, language),
                            focus: formatFocusTotal(sessionFocusMs(s)),
                            done: completedActivityCount(s),
                            total: workActivityCount(s),
                          })}
                        </div>
                      </div>
                      <Link className="go" to={`/history/${s.id}`} aria-label={t('ui.dashboard.recent.view', { title: name })}>
                        <Icon name="arrow" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card metric">
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      <div className="s">{hint}</div>
    </div>
  );
}

function EmptyBox({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty">
      <Icon name="clock" />
      <strong>{title}</strong>
      <span className="small">{body}</span>
    </div>
  );
}

/** A saved sequence as a tape: every step still to do (outline), breaks hatched. */
function sequenceBlocks(s: Sequence): TapeBlockData[] {
  return s.activities.map((a, i) => ({ id: `${s.id}:${String(i)}`, name: a.name, seconds: a.durationSeconds, kind: a.kind, state: 'upcoming' }));
}
