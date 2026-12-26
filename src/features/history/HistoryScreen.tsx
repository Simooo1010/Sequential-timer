import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Session } from '../../domain/schema';
import { useSyncedDataVersion } from '../../sync/syncedData';
import { useStorage } from '../../app/StorageContext';
import { usePreferences } from '../../app/PreferencesContext';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { Icon } from '../../app/Icon';
import { formatDateTime, formatElapsed, formatFocusTotal, formatPlanned, formatShortDate, formatWeekday } from '../format';
import { localDateKey } from '../../engine/stats';
import { MiniTape, Tape } from '../tape/Tape';
import { finishedBlocks } from '../tape/tapeModel';
import { DeleteSessionDialog, EditSessionDialog } from './EditSessionDialog';
import { activityRows, sequenceFromSession, sessionSummary, type ActivityStatus } from './historyModel';

/** History list and detail (mockup 8a). The detail route is /history/:sessionId. */
export function HistoryScreen() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const storage = useStorage();
  const syncedVersion = useSyncedDataVersion();
  const { sessionId } = useParams();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [invalidCount, setInvalidCount] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  useDocumentTitle(t('ui.history.title'));
  const navigate = useNavigate();

  useEffect(() => {
    if (storage.status !== 'ready') return;
    let cancelled = false;
    storage.store.sessions.history().then(
      (result) => {
        if (cancelled) return;
        setSessions(result.items);
        setInvalidCount(result.invalidIds.length);
      },
      () => {
        if (!cancelled) setLoadFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [storage, syncedVersion]);

  if (storage.status === 'error' || loadFailed) {
    return (
      <div className="body">
        <h1 className="h1">{t('ui.history.title')}</h1>
        <div className="ban warn" role="alert">
          <Icon name="info" />
          <p>{t('ui.dashboard.storageError')}</p>
        </div>
      </div>
    );
  }

  const selected = sessionId ? (sessions?.find((s) => s.id === sessionId) ?? null) : null;
  const scale = Math.max(0, ...(sessions ?? []).map((x) => x.plan.activities.reduce((sum, a) => sum + a.durationSeconds, 0)));

  return (
    <div className="body">
      <div className="stack">
        <h1 className="h1">{t('ui.history.title')}</h1>
        <p className="lead">{t('ui.history.lead')}</p>
      </div>
      {invalidCount > 0 && (
        <div className="ban warn" role="status">
          <Icon name="info" />
          <p>{t('ui.dashboard.damaged', { count: invalidCount })}</p>
        </div>
      )}
      {sessions === null ? (
        <p className="muted" role="status">
          {t('ui.dashboard.loading')}
        </p>
      ) : sessions.length === 0 ? (
        <div className="empty">
          <Icon name="clock" />
          <strong>{t('ui.history.emptyTitle')}</strong>
          <span className="small">{t('ui.history.emptyBody')}</span>
        </div>
      ) : (
        <div className={`grid g-list${sessionId ? ' has-detail' : ''}`}>
          <nav className="hist-list" aria-label={t('ui.history.listLabel')}>
            {groupByDay(sessions).map((group) => (
              <div key={group.key} className="hist-day">
                <h2 className="lab hist-day-h">
                  {formatWeekday(group.dateMs, language)} {formatShortDate(group.dateMs, language)}
                </h2>
                <ul className="stack">
                  {group.items.map((s) => {
                    const sum = sessionSummary(s);
                    const current = s.id === sessionId;
                    return (
                      <li key={s.id}>
                        <Link className={`hist-item${current ? ' sel' : ''}`} to={`/history/${s.id}`} aria-current={current ? 'page' : undefined}>
                          <span className="small muted">{formatDateTime(s.startedAt, language)}</span>
                          <strong>{s.plan.title || t('ui.dashboard.recent.untitled')}</strong>
                          <MiniTape blocks={finishedBlocks(s)} scaleSeconds={scale} />
                          <span className="small muted">
                            {t('ui.history.itemLine', {
                              actual: formatFocusTotal(sum.actualMs),
                              focus: formatFocusTotal(sum.focusMs),
                              done: sum.completed,
                              total: sum.total,
                            })}
                          </span>
                          {sum.endedEarly && <span className="badge b-warn">{t('ui.history.endedEarly')}</span>}
                          {s.edit && <span className="badge b-neutral">{t('ui.history.edited')}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
          <div className="hist-detail">
            {sessionId && <BackToList />}
            {selected ? (
              <SessionDetail
                session={selected}
                onUpdated={(next) => {
                  setSessions((list) => {
                    if (!list) return list;
                    const updated = list.map((x) => (x.id === next.id ? next : x));
                    return updated.sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
                  });
                }}
                onDeleted={(id) => {
                  setSessions((list) => list?.filter((x) => x.id !== id) ?? list);
                  void navigate('/history');
                }}
              />
            ) : (
              <div className="card lg">
                <p className="muted">{sessionId ? t('ui.history.notFound') : t('ui.history.chooseSession')}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function BackToList() {
  const { t } = useTranslation();
  return (
    <Link className="hist-back small" to="/history">
      {t('ui.history.backToList')}
    </Link>
  );
}

const statusKey: Record<ActivityStatus, 'completed' | 'skipped' | 'notFinished'> = {
  completed: 'completed',
  skipped: 'skipped',
  'not-finished': 'notFinished',
};

function SessionDetail({
  session,
  onUpdated,
  onDeleted,
}: {
  session: Session;
  onUpdated: (next: Session) => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const titleId = useId();
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => {
      setMessage(null);
    }, 4000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [message]);
  const sum = sessionSummary(session);
  const rows = activityRows(session);
  const title = session.plan.title || t('ui.dashboard.recent.untitled');

  return (
    <section className="hist-sheet stack lg" aria-labelledby={titleId}>
      <div className="row between">
        <div className="stack" style={{ gap: 4 }}>
          <span className="eyebrow">{formatDateTime(session.startedAt, language)}</span>
          <h2 className="h2" id={titleId}>
            {title}
          </h2>
        </div>
        <div className="hist-actions">
          <button
            type="button"
            className="btn btn-ghost sm"
            onClick={() => {
              setMessage(null);
              setEditing(true);
            }}
          >
            {t('ui.history.edit.button')}
          </button>
          <button
            type="button"
            className="btn btn-ghost sm"
            onClick={() => {
              setMessage(null);
              setSaving(true);
            }}
          >
            <Icon name="plus" />
            {t('ui.history.saveAsSequence')}
          </button>
          <button
            type="button"
            className="btn btn-quiet sm"
            onClick={() => {
              setMessage(null);
              setDeleting(true);
            }}
          >
            {t('ui.history.delete.button')}
          </button>
        </div>
      </div>
      {sum.endedEarly && (
        <div className="ban warn" role="note">
          <Icon name="info" />
          <p>{t('ui.history.endedEarlyNote')}</p>
        </div>
      )}
      {session.edit && (
        <p className="small muted" role="note">
          {t('ui.history.editedNote', { when: formatDateTime(session.edit.editedAt, language) })}
        </p>
      )}
      {session.note && (
        <div className="hist-note-wrap">
          <span className="lab">{t('ui.history.noteLabel')}</span>
          <p className="hist-note">{session.note}</p>
        </div>
      )}
      {message && (
        <p className="small" role="status">
          {message}
        </p>
      )}
      <Tape blocks={finishedBlocks(session)} showNames />
      <div className="stats stats-l">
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
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">{t('ui.history.table.activity')}</th>
              <th scope="col">{t('ui.history.table.type')}</th>
              <th scope="col">{t('ui.history.table.planned')}</th>
              <th scope="col">{t('ui.history.table.actual')}</th>
              <th scope="col">{t('ui.history.table.status')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.activity.id}>
                <td>
                  <strong>{r.activity.name}</strong>
                </td>
                <td>
                  <span className={`badge ${r.activity.kind === 'work' ? 'b-work' : 'b-break'}`}>
                    {t(r.activity.kind === 'work' ? 'ui.history.table.work' : 'ui.history.table.break')}
                  </span>
                </td>
                <td className="n">{formatElapsed(r.plannedMs)}</td>
                <td className="n">{formatElapsed(r.actualMs)}</td>
                <td className={r.status === 'completed' ? 'st-ok' : 'st-skip'}>{t(`ui.history.table.${statusKey[r.status]}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <EditSessionDialog
          session={session}
          onClose={(saved) => {
            setEditing(false);
            if (saved) {
              onUpdated(saved);
              setMessage(t('ui.history.edit.saved'));
            }
          }}
        />
      )}
      {deleting && (
        <DeleteSessionDialog
          session={session}
          onClose={(deleted) => {
            setDeleting(false);
            if (deleted) onDeleted(session.id);
          }}
        />
      )}
      {saving && (
        <SaveSequenceDialog
          session={session}
          onClose={(result) => {
            setSaving(false);
            if (result) setMessage(result);
          }}
        />
      )}
    </section>
  );
}

/** Mockup 8b. A native <dialog> gives focus trapping and Escape handling. */
function SaveSequenceDialog({ session, onClose }: { session: Session; onClose: (message: string | null) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [name, setName] = useState(() => `${session.plan.title || t('ui.dashboard.recent.untitled')} ${t('ui.history.save.copySuffix')}`.slice(0, 120));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plannedSeconds = session.plan.activities.reduce((sum, a) => sum + a.durationSeconds, 0);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const save = useCallback(async () => {
    if (storage.status !== 'ready') return;
    const sequence = sequenceFromSession(session, name, Date.now(), () => crypto.randomUUID());
    if (!sequence) {
      setError(t('ui.history.save.nameError'));
      return;
    }
    setBusy(true);
    try {
      await storage.store.sequences.put(sequence);
      ref.current?.close();
      onClose(t('ui.history.save.saved', { title: sequence.title }));
    } catch {
      setBusy(false);
      setError(t('ui.history.save.failed'));
    }
  }, [storage, session, name, onClose, t]);

  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={titleId}
      onClose={() => {
        onClose(null);
      }}
    >
      <form
        className="stack lg"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 className="h2" id={titleId}>
          {t('ui.history.save.title')}
        </h2>
        <p className="small">
          {t('ui.history.save.body', { count: session.plan.activities.length, planned: formatPlanned(plannedSeconds) })}
        </p>
        <div className="fld">
          <label className="lbl" htmlFor={inputId}>
            {t('ui.history.save.name')}
          </label>
          <input
            id={inputId}
            className="inp"
            value={name}
            maxLength={200}
            aria-invalid={error !== null}
            aria-describedby={error ? `${errorId} ${hintId}` : hintId}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
          {error && (
            <div className="err" id={errorId}>
              {error}
            </div>
          )}
          <div className="hint" id={hintId}>
            {t('ui.history.save.nameHint')}
          </div>
        </div>
        <div className="acts">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              ref.current?.close();
            }}
          >
            {t('ui.history.save.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t('ui.history.save.confirm')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Sessions grouped by the local day they started, newest day first (input order kept inside a day). */
function groupByDay(sessions: readonly Session[]): { key: string; dateMs: number; items: Session[] }[] {
  // One group per start day, even when the list order (by end time) mixes days.
  // Groups keep the order in which their first session appears.
  const groups = new Map<string, { key: string; dateMs: number; items: Session[] }>();
  for (const s of sessions) {
    const key = localDateKey(s.startedAt);
    const group = groups.get(key);
    if (group) group.items.push(s);
    else groups.set(key, { key, dateMs: s.startedAt, items: [s] });
  }
  return [...groups.values()];
}
