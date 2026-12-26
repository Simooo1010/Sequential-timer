import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIMITS, type Session } from '../../domain/schema';
import { useStorage } from '../../app/StorageContext';
import { formatElapsed } from '../format';
import { applySessionEdit, editInputFromSession, restoreOriginalSession, type ActivityStatus, type EditErrors } from './historyModel';

const pad = (n: number) => String(n).padStart(2, '0');

/** Value for <input type="datetime-local">: local time, minute precision. */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** An untouched field keeps its exact original time (the input drops seconds). */
function fromLocalInput(value: string, originalMs: number): number {
  if (value === toLocalInput(originalMs)) return originalMs;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? Number.NaN : ms;
}

function toInt(text: string): number {
  return /^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
}

/** Edit a finished session: name, start, end, each step's time and status, a note. Native <dialog>. */
export function EditSessionDialog({ session, onClose }: { session: Session; onClose: (saved: Session | null) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const ref = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const initial = useMemo(() => editInputFromSession(session), [session]);
  const [title, setTitle] = useState(initial.title);
  const [note, setNote] = useState(initial.note);
  const [start, setStart] = useState(toLocalInput(initial.startedAt));
  const [end, setEnd] = useState(toLocalInput(initial.endedAt));
  const [rows, setRows] = useState(() =>
    initial.rows.map((r) => ({
      id: r.activityId,
      min: String(Math.floor(r.actualSeconds / 60)),
      sec: String(r.actualSeconds % 60),
      status: r.status,
    })),
  );
  const [errors, setErrors] = useState<EditErrors>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const rowSeconds = (r: { min: string; sec: string }) => toInt(r.min) * 60 + toInt(r.sec);
  const startMs = fromLocalInput(start, initial.startedAt);
  const endMs = fromLocalInput(end, initial.endedAt);
  const sumMs = rows.reduce((sum, r) => sum + (Number.isNaN(rowSeconds(r)) ? 0 : rowSeconds(r) * 1000), 0);
  const spanMs = endMs - startMs;

  const save = async () => {
    if (storage.status !== 'ready') return;
    const result = applySessionEdit(
      session,
      {
        title,
        note,
        startedAt: startMs,
        endedAt: endMs,
        rows: rows.map((r) => ({ activityId: r.id, actualSeconds: rowSeconds(r), status: r.status })),
      },
      Date.now(),
      () => crypto.randomUUID(),
    );
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    if (result.session === session) {
      ref.current?.close();
      return;
    }
    setBusy(true);
    try {
      await storage.store.sessions.replaceFinished(result.session);
      onClose(result.session);
      ref.current?.close();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };

  const restore = async () => {
    if (storage.status !== 'ready') return;
    const back = restoreOriginalSession(session, Date.now());
    if (!back) return;
    setBusy(true);
    try {
      await storage.store.sessions.replaceFinished(back);
      onClose(back);
      ref.current?.close();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };

  const err = (key: string) => {
    const code = (errors as Record<string, string | undefined>)[key];
    return code ? t(`ui.history.edit.errors.${code}`, { limit: LIMITS.maxNameLength }) : null;
  };
  const statuses: ActivityStatus[] = ['completed', 'skipped', 'not-finished'];
  const statusLabel = (s: ActivityStatus) => t(`ui.history.table.${s === 'not-finished' ? 'notFinished' : s}`);

  return (
    <dialog
      ref={ref}
      className="dlg dlg-tall"
      aria-labelledby={`${uid}-h`}
      onClose={() => {
        onClose(null);
      }}
    >
      <form
        className="stack lg"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 className="h2" id={`${uid}-h`}>
          {t('ui.history.edit.title')}
        </h2>
        <p className="small">{t('ui.history.edit.intro')}</p>
        <div className="fld">
          <label className="lbl" htmlFor={`${uid}-name`}>
            {t('ui.history.edit.name')}
          </label>
          <input
            id={`${uid}-name`}
            className="inp"
            value={title}
            maxLength={200}
            aria-invalid={err('title') ? true : undefined}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
          />
          {err('title') && <div className="err">{err('title')}</div>}
        </div>
        <div className="ed-times">
          <div className="fld">
            <label className="lbl" htmlFor={`${uid}-start`}>
              {t('ui.history.edit.start')}
            </label>
            <input
              id={`${uid}-start`}
              type="datetime-local"
              className="inp"
              value={start}
              aria-invalid={err('time') ? true : undefined}
              aria-describedby={err('time') ? `${uid}-time-err` : undefined}
              onChange={(e) => {
                setStart(e.target.value);
              }}
            />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor={`${uid}-end`}>
              {t('ui.history.edit.end')}
            </label>
            <input
              id={`${uid}-end`}
              type="datetime-local"
              className="inp"
              value={end}
              aria-invalid={err('time') ? true : undefined}
              aria-describedby={err('time') ? `${uid}-time-err` : undefined}
              onChange={(e) => {
                setEnd(e.target.value);
              }}
            />
          </div>
        </div>
        {err('time') && (
          <div className="err" id={`${uid}-time-err`} role="alert">
            {err('time')}
          </div>
        )}
        <fieldset className="ed-steps">
          <legend className="lab">{t('ui.history.edit.steps')}</legend>
          <p className="hint">{t('ui.history.edit.stepsHint')}</p>
          {session.plan.activities.map((a, i) => {
            const row = rows[i];
            if (!row) return null;
            const rowErr = err(`row:${a.id}`);
            return (
              <div key={a.id} className="ed-row">
                <strong className="ed-name">{a.name}</strong>
                <div className="ed-dur">
                  <input
                    className="inp"
                    inputMode="numeric"
                    aria-label={`${a.name}: ${t('ui.history.edit.minutes')}`}
                    value={row.min}
                    aria-invalid={rowErr ? true : undefined}
                    onChange={(e) => {
                      setRows(rows.map((r, j) => (j === i ? { ...r, min: e.target.value } : r)));
                    }}
                  />
                  <span aria-hidden="true">{t('ui.history.edit.minShort')}</span>
                  <input
                    className="inp"
                    inputMode="numeric"
                    aria-label={`${a.name}: ${t('ui.history.edit.seconds')}`}
                    value={row.sec}
                    aria-invalid={rowErr ? true : undefined}
                    onChange={(e) => {
                      setRows(rows.map((r, j) => (j === i ? { ...r, sec: e.target.value } : r)));
                    }}
                  />
                  <span aria-hidden="true">{t('ui.history.edit.secShort')}</span>
                </div>
                <select
                  className="inp ed-status"
                  aria-label={`${a.name}: ${t('ui.history.table.status')}`}
                  value={row.status}
                  onChange={(e) => {
                    setRows(rows.map((r, j) => (j === i ? { ...r, status: e.target.value as ActivityStatus } : r)));
                  }}
                >
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {statusLabel(s)}
                    </option>
                  ))}
                </select>
                {rowErr && <div className="err ed-err">{rowErr}</div>}
              </div>
            );
          })}
          <p className={`small ed-total${err('steps') ? ' err' : ''}`} role={err('steps') ? 'alert' : undefined}>
            {err('steps') ??
              t('ui.history.edit.total', {
                steps: formatElapsed(sumMs),
                span: Number.isNaN(spanMs) ? '–' : formatElapsed(Math.max(0, spanMs)),
              })}
          </p>
        </fieldset>
        <div className="fld">
          <label className="lbl" htmlFor={`${uid}-note`}>
            {t('ui.history.edit.note')}
          </label>
          <textarea
            id={`${uid}-note`}
            className="inp"
            rows={3}
            value={note}
            aria-invalid={err('note') ? true : undefined}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
          {err('note') && <div className="err">{err('note')}</div>}
        </div>
        {failed && (
          <div className="err" role="alert">
            {t('ui.history.edit.failed')}
          </div>
        )}
        <div className="acts">
          {session.edit && (
            <button
              type="button"
              className="btn btn-quiet"
              disabled={busy}
              onClick={() => {
                void restore();
              }}
            >
              {t('ui.history.edit.restore')}
            </button>
          )}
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
            {t('ui.history.edit.confirm')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Confirmation before a single session is deleted for good (also on the other devices). */
export function DeleteSessionDialog({ session, onClose }: { session: Session; onClose: (deleted: boolean) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const ref = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const remove = async () => {
    if (storage.status !== 'ready') return;
    setBusy(true);
    try {
      await storage.store.sessions.delete(session.id);
      done.current = true;
      ref.current?.close();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };

  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={`${uid}-h`}
      onClose={() => {
        onClose(done.current);
      }}
    >
      <div className="stack lg">
        <h2 className="h2" id={`${uid}-h`}>
          {t('ui.history.delete.title')}
        </h2>
        <p className="small">{t('ui.history.delete.body', { name: session.plan.title || t('ui.dashboard.recent.untitled') })}</p>
        {failed && (
          <div className="err" role="alert">
            {t('ui.history.delete.failed')}
          </div>
        )}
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
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              void remove();
            }}
          >
            {t('ui.history.delete.confirm')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
