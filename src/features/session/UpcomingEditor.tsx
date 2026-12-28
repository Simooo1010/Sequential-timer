import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Activity, Session } from '../../domain/schema';
import { editUpcoming, type EngineContext, type EngineResult } from '../../engine/session';
import { Icon } from '../../app/Icon';
import { useShortcuts } from '../../app/useShortcuts';
import { formatPlanned } from '../format';
import { ActivityEditor } from '../planning/ActivityEditor';
import { canAddUpcoming, insertUpcoming, moveUpcoming, removeUpcoming, replaceUpcoming, upcomingOf } from './upcomingModel';

type Commit = (compute: (s: Session, ctx: EngineContext) => EngineResult, afterStored?: () => void) => Promise<void>;

const newId = () => crypto.randomUUID();

/** Turns a list change into an engine command. A change that is no longer possible fails (no silent change). */
function change(fn: (s: Session) => Activity[] | null) {
  return (s: Session, ctx: EngineContext): EngineResult => {
    const list = fn(s);
    return list ? editUpcoming(s, list, ctx) : { ok: false, error: 'invalid-edit' };
  };
}

/**
 * Edit and reorder the activities after the current one during a session
 * (sub-step 3f). Each change is stored before it is shown. The current and
 * earlier activities are not listed and do not change.
 */
export function UpcomingEditor({ session, commit, onClose }: { session: Session; commit: Commit; onClose: () => void }) {
  useShortcuts({ close: onClose });
  const { t } = useTranslation();
  const id = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [undo, setUndo] = useState<{ activity: Activity; at: number } | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const items = upcomingOf(session);
  const total = session.plan.activities.length;

  const run = (fn: (s: Session) => Activity[] | null, message: string, after?: () => void) => {
    void commit(change(fn), () => {
      setAnnouncement(message);
      after?.();
    });
  };

  return (
    <section className="card lg stack upc" aria-labelledby={`${id}-t`}>
      <div className="row between">
        <h2 className="h2" id={`${id}-t`}>
          {t('ui.session.upcoming.title')}
        </h2>
        <button type="button" className="btn btn-ghost sm" data-tv-back onClick={onClose}>
          {t('ui.session.upcoming.close')}
        </button>
      </div>
      <p className="small muted">{t('ui.session.upcoming.intro')}</p>

      {items.length === 0 ? (
        <p className="muted">{t('ui.session.upcoming.empty')}</p>
      ) : (
        <ol className="alist" aria-label={t('ui.session.upcoming.title')}>
          {items.map(({ activity: a, index, done }, i) =>
            editing === a.id ? (
              <li key={a.id}>
                <ActivityEditor
                  activity={a}
                  newId={newId}
                  position={index + 1}
                  count={total}
                  onCancel={() => { setEditing(null); }}
                  onSave={(updated) => {
                    run((s) => replaceUpcoming(s, updated), t('ui.session.upcoming.saved', { name: updated.name }), () => { setEditing(null); });
                  }}
                />
              </li>
            ) : (
              <li key={a.id} className={`arow${a.kind === 'break' ? ' is-break' : ''}`}>
                <span className="num" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="amain">
                  <div className="aname">{a.name}</div>
                  <div className="ameta">
                    <span className={`badge ${a.kind === 'work' ? 'b-work' : 'b-break'}`}>
                      {t(a.kind === 'work' ? 'ui.planning.editor.work' : 'ui.planning.editor.break')}
                    </span>
                    {done && <span className="badge b-solid">{t('ui.session.upcoming.done')}</span>}
                    {a.note && <span className="anote">{a.note}</span>}
                  </div>
                </div>
                <span className="adur">{formatPlanned(a.durationSeconds)}</span>
                <div className="aact">
                  <button
                    type="button"
                    className="ibtn"
                    aria-label={t('ui.planning.move.up', { name: a.name })}
                    disabled={i === 0}
                    onClick={() => {
                      run((s) => moveUpcoming(s, a.id, -1), t('ui.planning.move.moved', { name: a.name, position: index, count: total }));
                    }}
                  >
                    <Icon name="up" />
                  </button>
                  <button
                    type="button"
                    className="ibtn"
                    aria-label={t('ui.planning.move.down', { name: a.name })}
                    disabled={i === items.length - 1}
                    onClick={() => {
                      run((s) => moveUpcoming(s, a.id, 1), t('ui.planning.move.moved', { name: a.name, position: index + 2, count: total }));
                    }}
                  >
                    <Icon name="down" />
                  </button>
                  <button
                    type="button"
                    className="ibtn"
                    aria-label={t('ui.planning.edit', { name: a.name })}
                    title={done ? t('ui.session.upcoming.doneHint') : undefined}
                    disabled={done}
                    onClick={() => { setEditing(a.id); }}
                  >
                    <Icon name="edit" />
                  </button>
                  <button
                    type="button"
                    className="ibtn"
                    aria-label={t('ui.planning.delete', { name: a.name })}
                    title={done ? t('ui.session.upcoming.doneHint') : undefined}
                    disabled={done}
                    onClick={() => {
                      const at = i;
                      run((s) => removeUpcoming(s, a.id)?.list ?? null, t('ui.planning.deleted', { name: a.name }), () => {
                        setUndo({ activity: a, at });
                        addRef.current?.focus();
                      });
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </li>
            ),
          )}
        </ol>
      )}

      {items.some((u) => u.done) && <p className="small muted">{t('ui.session.upcoming.doneHint')}</p>}

      <div className="live" role="status" aria-live="polite">
        {announcement}
      </div>

      {editing === 'new' ? (
        <ActivityEditor
          activity={null}
          newId={newId}
          position={total + 1}
          count={total + 1}
          onCancel={() => { setEditing(null); }}
          onSave={(added) => {
            run((s) => insertUpcoming(s, added), t('ui.planning.added', { name: added.name, position: total + 1 }), () => { setEditing(null); });
          }}
        />
      ) : canAddUpcoming(session) ? (
        <button ref={addRef} type="button" className="btn btn-ghost" onClick={() => { setEditing('new'); }}>
          <Icon name="plus" />
          {t('ui.session.upcoming.add')}
        </button>
      ) : (
        <p className="small muted">{t('ui.planning.fullBody')}</p>
      )}

      {undo && (
        <div className="toast" role="status">
          <span>{t('ui.planning.deleted', { name: undo.activity.name })}</span>
          <button
            type="button"
            className="btn btn-ghost sm"
            onClick={() => {
              const { activity, at } = undo;
              setUndo(null);
              run((s) => insertUpcoming(s, activity, at), t('ui.planning.restored', { name: activity.name }));
            }}
          >
            {t('ui.planning.undo')}
          </button>
        </div>
      )}
    </section>
  );
}
