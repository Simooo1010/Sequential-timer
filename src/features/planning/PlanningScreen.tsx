import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { emptyDraft } from '../../domain/validation';
import type { Draft, DraftActivity, TransitionMode } from '../../domain/schema';
import { useStorage } from '../../app/StorageContext';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { Icon } from '../../app/Icon';
import { formatFocusTotal, formatPlanned } from '../format';
import { ActivityEditor } from './ActivityEditor';
import {
  addStep,
  canAddStep,
  canStart,
  draftFromSequence,
  moveStep,
  planTotals,
  removeStep,
  replaceStep,
  restoreStep,
} from './planModel';
import { SaveSequenceDialog } from './SaveSequenceDialog';

const AUTOSAVE_DELAY_MS = 400;
const UNDO_MS = 8000;

type SaveState = 'saved' | 'saving' | 'failed';
type Loaded = { status: 'loading' } | { status: 'ready'; draft: Draft; notice: string | null };

const newId = () => crypto.randomUUID();

/** Pick the draft to edit: the most recently changed one, or a new empty draft. */
function latest(drafts: readonly Draft[]): Draft | null {
  return drafts.reduce<Draft | null>((best, d) => (best === null || d.updatedAt > best.updatedAt ? d : best), null);
}

export function PlanningScreen() {
  const { t } = useTranslation();
  const storage = useStorage();
  const [params, setParams] = useSearchParams();
  const sequenceId = params.get('sequence');
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [saveState, setSaveState] = useState<SaveState>('saved');
  // The id of the step being edited, 'new' for the add-step editor (ids are UUIDs, so no clash), or null.
  const [editing, setEditing] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [undo, setUndo] = useState<{ activity: DraftActivity; index: number } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const dirty = useRef(false);
  // The change that autosave has not written yet, and the store to write it to.
  // Leaving the screen writes it at once, so the last edit is never lost.
  const pending = useRef<{ draft: Draft; write: (d: Draft) => Promise<void> } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const modeLabel = useId();
  useDocumentTitle(t('ui.planning.eyebrow'));

  // Load the draft once storage is ready. "?sequence=<id>" opens a saved
  // sequence in a NEW draft, so the earlier draft is kept, not overwritten.
  useEffect(() => {
    if (storage.status !== 'ready') return;
    let cancelled = false;
    const load = async (): Promise<Loaded> => {
      const now = Date.now();
      const current = latest((await storage.store.drafts.list()).items) ?? emptyDraft(newId(), now);
      if (sequenceId) {
        const sequence = await storage.store.sequences.get(sequenceId).catch(() => null);
        if (sequence) {
          const draft = draftFromSequence(emptyDraft(newId(), now), sequence, now, newId);
          await storage.store.drafts.put(draft);
          return { status: 'ready', draft, notice: null };
        }
        return { status: 'ready', draft: current, notice: t('ui.planning.sequenceMissing') };
      }
      return { status: 'ready', draft: current, notice: null };
    };
    void load().then(
      (result) => {
        if (cancelled) return;
        setLoaded(result);
        if (sequenceId) setParams({}, { replace: true });
      },
      () => {
        if (!cancelled) setLoaded({ status: 'ready', draft: emptyDraft(newId(), Date.now()), notice: null });
      },
    );
    return () => {
      cancelled = true;
    };
    // Load only when storage opens or another sequence is requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, sequenceId]);

  const draft = loaded.status === 'ready' ? loaded.draft : null;

  // Autosave: a short delay after the last change, then one write.
  useEffect(() => {
    if (!draft || storage.status !== 'ready' || !dirty.current) return;
    const drafts = storage.store.drafts;
    pending.current = { draft, write: (d) => drafts.put(d) };
    const timer = window.setTimeout(() => {
      pending.current = null;
      drafts.put(draft).then(
        () => {
          setSaveState('saved');
        },
        () => {
          setSaveState('failed');
        },
      );
    }, AUTOSAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft, storage]);

  // Write a pending change when the screen closes (for example, a click on Home).
  useEffect(
    () => () => {
      const p = pending.current;
      pending.current = null;
      if (p) void p.write(p.draft).catch(() => undefined);
    },
    [],
  );

  // The Undo offer disappears after a few seconds.
  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => {
      setUndo(null);
    }, UNDO_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [undo]);

  const change = useCallback((next: Draft) => {
    dirty.current = true;
    setSaveState('saving');
    setLoaded((l) => (l.status === 'ready' ? { ...l, draft: next } : l));
  }, []);

  if (storage.status === 'error') {
    return (
      <div className="body narrow">
        <h1 className="h1">{t('ui.planning.title')}</h1>
        <div className="ban warn" role="alert">
          <Icon name="info" />
          <p>{t('ui.dashboard.storageError')}</p>
        </div>
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="body narrow">
        <p className="muted" role="status">
          {t('ui.dashboard.loading')}
        </p>
      </div>
    );
  }

  const totals = planTotals(draft.activities);
  const label = (a: DraftActivity) => a.name.trim() || t('ui.planning.unnamed');
  const startable = canStart(draft);
  const now = () => Date.now();

  return (
    <div className="body center">
      <div className="plan-w">
        <div className="stack plan-head">
          <p className="eyebrow red">{t('ui.planning.eyebrow')}</p>
          <h1 className="h1" id={titleId}>
            {t('ui.planning.title')}
          </h1>
          <p className="lead">{t('ui.planning.lead')}</p>
          <div className="stack ai-area">
            <button type="button" className="btn btn-ghost sm" disabled aria-describedby={`${titleId}-ai`}>
              <Icon name="spark" />
              {t('ui.planning.ai.button')}
            </button>
            <p className="small muted" id={`${titleId}-ai`}>
              {t('ui.planning.ai.unavailable')}
            </p>
          </div>
        </div>

        {loaded.status === 'ready' && loaded.notice && (
          <div className="ban warn" role="status">
            <Icon name="info" />
            <p>{loaded.notice}</p>
          </div>
        )}

        <div className="fld">
          <label className="lbl" htmlFor={`${titleId}-name`}>
            {t('ui.planning.planTitle')}
          </label>
          <input
            id={`${titleId}-name`}
            className="inp"
            value={draft.title}
            maxLength={120}
            aria-describedby={`${titleId}-name-hint`}
            onChange={(e) => {
              change({ ...draft, title: e.target.value, updatedAt: now() });
            }}
          />
          <div className="hint" id={`${titleId}-name-hint`}>
            {t('ui.planning.planTitleHint')}
          </div>
        </div>

        {draft.activities.length === 0 && editing !== 'new' && <p className="empty">{t('ui.planning.empty')}</p>}

        {draft.activities.length > 0 && (
          <ol className="alist" aria-label={t('ui.planning.listLabel')}>
            {draft.activities.map((a, i) =>
              editing === a.id ? (
                <li key={a.id} className="alist-editor">
                  <ActivityEditor
                    activity={a}
                    newId={newId}
                    position={i + 1}
                    count={draft.activities.length}
                    onCancel={() => {
                      setEditing(null);
                    }}
                    onSave={(updated) => {
                      change(replaceStep(draft, updated, now()));
                      setEditing(null);
                    }}
                  />
                </li>
              ) : (
                <li key={a.id} className={`arow${a.kind === 'break' ? ' is-break' : ''}`}>
                  <span className="num" aria-hidden="true">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="amain">
                    <div className="aname">{label(a)}</div>
                    <div className="ameta">
                      <span className={`badge ${a.kind === 'work' ? 'b-work' : 'b-break'}`}>
                        {t(a.kind === 'work' ? 'ui.planning.editor.work' : 'ui.planning.editor.break')}
                      </span>
                      {a.note && <span className="anote">{a.note}</span>}
                    </div>
                  </div>
                  <span className="adur">{formatPlanned(a.durationSeconds)}</span>
                  <div className="aact">
                    <button
                      type="button"
                      className="ibtn"
                      aria-label={t('ui.planning.move.up', { name: label(a) })}
                      disabled={i === 0}
                      onClick={() => {
                        const r = moveStep(draft, a.id, -1, now());
                        if (!r) return;
                        change(r.draft);
                        setAnnouncement(t('ui.planning.move.moved', { name: label(a), position: r.index + 1, count: draft.activities.length }));
                      }}
                    >
                      <Icon name="up" />
                    </button>
                    <button
                      type="button"
                      className="ibtn"
                      aria-label={t('ui.planning.move.down', { name: label(a) })}
                      disabled={i === draft.activities.length - 1}
                      onClick={() => {
                        const r = moveStep(draft, a.id, 1, now());
                        if (!r) return;
                        change(r.draft);
                        setAnnouncement(t('ui.planning.move.moved', { name: label(a), position: r.index + 1, count: draft.activities.length }));
                      }}
                    >
                      <Icon name="down" />
                    </button>
                    <button
                      type="button"
                      className="ibtn"
                      aria-label={t('ui.planning.edit', { name: label(a) })}
                      onClick={() => {
                        setEditing(a.id);
                      }}
                    >
                      <Icon name="edit" />
                    </button>
                    <button
                      type="button"
                      className="ibtn"
                      aria-label={t('ui.planning.delete', { name: label(a) })}
                      onClick={() => {
                        const r = removeStep(draft, a.id, now());
                        if (!r.removed) return;
                        change(r.draft);
                        setUndo(r.removed);
                        setAnnouncement(t('ui.planning.deleted', { name: label(a) }));
                        addButtonRef.current?.focus();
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

        <div className="live" role="status" aria-live="polite">
          {announcement}
        </div>

        {editing === 'new' ? (
          <ActivityEditor
            activity={null}
            newId={newId}
            position={draft.activities.length + 1}
            count={draft.activities.length + 1}
            onCancel={() => {
              setEditing(null);
              addButtonRef.current?.focus();
            }}
            onSave={(created) => {
              change(addStep(draft, created, now()));
              setEditing(null);
              setAnnouncement(t('ui.planning.added', { name: label(created), position: draft.activities.length + 1 }));
              addButtonRef.current?.focus();
            }}
          />
        ) : (
          <>
            {!canAddStep(draft) && (
              <div className="ban warn" role="status">
                <Icon name="info" />
                <div>
                  <p className="h3">{t('ui.planning.full')}</p>
                  <p className="small">{t('ui.planning.fullBody')}</p>
                </div>
              </div>
            )}
            <button
              ref={addButtonRef}
              type="button"
              className="btn btn-ghost block"
              disabled={!canAddStep(draft)}
              onClick={() => {
                setEditing('new');
              }}
            >
              <Icon name="plus" />
              {t('ui.planning.addStep')}
            </button>
          </>
        )}

        <div className="totals">
          <span>{t('ui.planning.totals', { count: totals.count, planned: formatFocusTotal(totals.plannedSeconds * 1000) })}</span>
          <span>
            {t('ui.planning.split', {
              focus: formatFocusTotal(totals.focusSeconds * 1000),
              break: formatFocusTotal(totals.breakSeconds * 1000),
            })}
          </span>
        </div>

        <div className="card stack">
          <span className="lbl" id={modeLabel}>
            {t('ui.planning.mode.label')}
          </span>
          <div className="seg" role="group" aria-labelledby={modeLabel}>
            {(['manual', 'automatic'] as const satisfies readonly TransitionMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={draft.transitionMode === mode}
                onClick={() => {
                  change({ ...draft, transitionMode: mode, updatedAt: now() });
                }}
              >
                {t(`ui.planning.mode.${mode}`)}
              </button>
            ))}
          </div>
          <p className="small muted">
            <strong>{t('ui.planning.mode.manual')}:</strong> {t('ui.planning.mode.manualHelp')}
          </p>
          <p className="small muted">
            <strong>{t('ui.planning.mode.automatic')}:</strong> {t('ui.planning.mode.automaticHelp')}
          </p>
        </div>

        {flash && (
          <p className="small" role="status">
            {flash}
          </p>
        )}

        <div className="row between mstack plan-actions">
          <span className={`save-st${saveState === 'failed' ? ' failed' : ''}`} role="status">
            {saveState !== 'failed' && <Icon name="check" />}
            {t(saveState === 'saved' ? 'ui.planning.save.status' : saveState === 'saving' ? 'ui.planning.save.saving' : 'ui.planning.save.failed')}
          </span>
          <div className="row mstack">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!startable}
              onClick={() => {
                setFlash(null);
                setSaveOpen(true);
              }}
            >
              {t('ui.planning.saveSequence.button')}
            </button>
            <button type="button" className="btn btn-primary" disabled aria-describedby={`${titleId}-start`}>
              <Icon name="play" />
              {t('ui.planning.start')}
            </button>
          </div>
        </div>
        <p className="small muted" id={`${titleId}-start`}>
          {startable ? t('ui.planning.startLater') : t('ui.planning.startNeedsSteps')}
        </p>
      </div>

      {undo && (
        <div className="toast" role="status">
          <span>{t('ui.planning.deleted', { name: label(undo.activity) })}</span>
          <button
            type="button"
            className="btn btn-ghost sm"
            onClick={() => {
              change(restoreStep(draft, undo.activity, undo.index, now()));
              setAnnouncement(t('ui.planning.restored', { name: label(undo.activity) }));
              setUndo(null);
            }}
          >
            {t('ui.planning.undo')}
          </button>
        </div>
      )}

      {saveOpen && (
        <SaveSequenceDialog
          draft={draft}
          onClose={(message) => {
            setSaveOpen(false);
            if (message) setFlash(message);
          }}
        />
      )}
    </div>
  );
}
