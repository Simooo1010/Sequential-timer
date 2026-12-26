import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AiPlanDialog } from '../ai/AiPlanDialog';
import { currentRuntime } from '../../platform/runtime';
import { accountBackend, deviceBackend, signedInBackend } from '../ai/aiPlanner';
import { useAccount } from '../../app/AccountContext';
import { LIMITS } from '../../domain/schema';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { emptyDraft, planFromDraft } from '../../domain/validation';
import { endEarly, startSession } from '../../engine/session';
import { StorageError, commitResult, startAndStore, type VersionedSession } from '../../storage';
import { ReplaceSessionDialog } from './ReplaceSessionDialog';
import { primeAudio, requestNotificationPermission } from '../session/alerts';
import { usePreferences } from '../../app/PreferencesContext';
import type { Draft, DraftActivity, TransitionMode } from '../../domain/schema';
import { useStorage } from '../../app/StorageContext';
import { liveBridge, sessionNow } from '../../sync/live/bridge';
import { onDraftCopy, onDraftsApplied, registerDraftBusy } from '../../sync/draftBus';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { Icon } from '../../app/Icon';
import { formatFocusTotal, formatPlanned, formatTime } from '../format';
import { useWallClock } from '../../app/useWallClock';
import { PlanTape } from './PlanTape';
import { ActivityEditor } from './ActivityEditor';
import {
  addStep,
  canAddStep,
  insertStep,
  moveStepTo,
  canStart,
  draftFromSequence,
  moveStep,
  planTotals,
  removeStep,
  replaceStep,
  restoreStep,
} from './planModel';
import { ShareButton } from '../starter/ShareButton';
import { SaveSequenceDialog } from './SaveSequenceDialog';

const AUTOSAVE_DELAY_MS = 400;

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
  const [loadFailed, setLoadFailed] = useState(false);
  // True after the first load. Clearing "?sequence" from the address must not load again
  // (that would drop the notice and could replace an edit made meanwhile).
  const loadedOnce = useRef(false);
  // The draft on screen now, for a load that happens while the screen is open.
  const shownDraft = useRef<Draft | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  // The id of the step being edited, 'new' for the add-step editor (ids are UUIDs, so no clash), or null.
  const [editing, setEditing] = useState<string | null>(null);
  // Where a new step goes: null = at the end, a number = a seam on the tape.
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [undo, setUndo] = useState<{ activity: DraftActivity; index: number } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const account = useAccount();
  // The key sealing runs on the website's server, which the Windows app does not call: there the key stays on this PC.
  const aiService = account.status === 'signed-in' && currentRuntime() !== 'tauri' ? account.service : null;
  const aiBackend = useMemo(() => (aiService ? signedInBackend(accountBackend(aiService), deviceBackend()) : deviceBackend()), [aiService]);
  const [flash, setFlash] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  // A running session found at Start: ask before replacing it.
  const [replace, setReplace] = useState<VersionedSession | null>(null);
  const replaceConfirmed = useRef(false);
  const navigate = useNavigate();
  const { preferences, language } = usePreferences();
  const wallNow = useWallClock();
  const dirty = useRef(false);
  // When the person last changed the plan on this screen, for draft sync (it never writes while they type).
  const lastEdit = useRef(0);
  // A second version of this plan, kept when two devices changed it at the same time.
  const [copy, setCopy] = useState<string | null>(null);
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
    if (loadedOnce.current && !sequenceId) return;
    let cancelled = false;
    const load = async (): Promise<Loaded> => {
      const now = Date.now();
      // Write an edit that autosave has not written yet before anything else.
      const p = pending.current;
      pending.current = null;
      if (p) await p.write(p.draft).catch(() => undefined);
      const stored = latest((await storage.store.drafts.list()).items);
      // While the screen is open, the plan on screen is the current one.
      const current = shownDraft.current ?? stored ?? emptyDraft(newId(), now);
      if (sequenceId) {
        const sequence = await storage.store.sequences.get(sequenceId).catch(() => null);
        if (sequence) {
          const draft = draftFromSequence(emptyDraft(newId(), now), sequence, now, newId);
          await storage.store.drafts.put(draft);
          // An untouched empty draft is replaced, not kept, so empty drafts do not pile up.
          if (stored && stored.activities.length === 0 && stored.title.trim() === '') {
            await storage.store.drafts.delete(stored.id).catch(() => undefined);
          }
          return { status: 'ready', draft, notice: null };
        }
        return { status: 'ready', draft: current, notice: t('ui.planning.sequenceMissing') };
      }
      return { status: 'ready', draft: current, notice: null };
    };
    void load().then(
      (result) => {
        if (cancelled) return;
        loadedOnce.current = true;
        setLoaded(result);
        if (sequenceId) setParams({}, { replace: true });
      },
      () => {
        // Never fall back to an empty draft silently: that would hide the saved one.
        if (!cancelled) setLoadFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
    // Load only when storage opens or another sequence is requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, sequenceId]);

  const draft = loaded.status === 'ready' ? loaded.draft : null;
  useEffect(() => {
    shownDraft.current = draft;
  }, [draft]);

  // Draft sync from other devices. While the person edits this plan, sync leaves it alone:
  // `registerDraftBusy` says so. When they pause, a change from another device is loaded here.
  useEffect(() => {
    if (storage.status !== 'ready') return;
    const store = storage.store;
    const isEditing = () => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
    };
    const offBusy = registerDraftBusy((id) => {
      const shown = shownDraft.current;
      if (!shown || shown.id !== id) return false;
      return pending.current !== null || (dirty.current && Date.now() - lastEdit.current < 4000) || isEditing();
    });
    const offApplied = onDraftsApplied((ids) => {
      const shown = shownDraft.current;
      if (!shown) return;
      void (async () => {
        const stored = await store.drafts.get(shown.id).catch(() => null);
        if (ids.includes(shown.id) && stored && stored.updatedAt !== shown.updatedAt) {
          dirty.current = false;
          setLoaded((l) => (l.status === 'ready' ? { ...l, draft: stored } : l));
          setSaveState('saved');
          return;
        }
        // An untouched empty plan on this screen gives way to a plan written on another device.
        if (!dirty.current && shown.activities.length === 0 && shown.title.trim() === '') {
          const newest = latest((await store.drafts.list()).items);
          if (newest && newest.id !== shown.id && ids.includes(newest.id)) {
            setLoaded((l) => (l.status === 'ready' ? { ...l, draft: newest } : l));
          }
        }
      })();
    });
    const offCopy = onDraftCopy((c) => {
      if (shownDraft.current?.id === c.ofId) setCopy(c.copyId);
    });
    return () => {
      offBusy();
      offApplied();
      offCopy();
    };
  }, [storage]);

  const openCopy = useCallback(() => {
    if (storage.status !== 'ready' || !copy) return;
    const store = storage.store;
    const id = copy;
    setCopy(null);
    void (async () => {
      const p = pending.current;
      pending.current = null;
      if (p) await p.write(p.draft).catch(() => undefined);
      const stored = await store.drafts.get(id).catch(() => null);
      if (!stored) return;
      const opened = { ...stored, updatedAt: Date.now() };
      await store.drafts.put(opened).catch(() => undefined);
      dirty.current = false;
      setLoaded((l) => (l.status === 'ready' ? { ...l, draft: opened } : l));
    })();
  }, [storage, copy]);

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

  // Write a pending change when the screen closes (for example, a click on Home)
  // or when the page is hidden or closed (tab switch, tab close).
  useEffect(() => {
    const flush = () => {
      const p = pending.current;
      pending.current = null;
      if (p) void p.write(p.draft).catch(() => undefined);
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, []);

  // Undo of a delete stays available until the next change to the plan, with
  // no time limit (WCAG 2.2.1 Timing Adjustable).
  const change = useCallback((next: Draft, keepUndo = false) => {
    dirty.current = true;
    lastEdit.current = Date.now();
    setSaveState('saving');
    if (!keepUndo) setUndo(null);
    setLoaded((l) => (l.status === 'ready' ? { ...l, draft: next } : l));
  }, []);

  if (storage.status === 'error' || loadFailed) {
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

  const startNow = () => {
    if (storage.status !== 'ready') return;
    const plan = planFromDraft(draft);
    if (!plan.ok) return;
    setStarting(true);
    setStartError(null);
    // Ask for notification permission in context (this click). The answer never blocks the start.
    if (preferences.notifications) void requestNotificationPermission();
    // Start audio inside this click, so the end tone can play on iPhone Safari.
    if (preferences.sound) primeAudio();
    // Store first, then show: the session screen opens only after the session is stored.
    const begin = async () => {
      // A session is already running: ask before replacing it (the user may go back to it).
      const running = await storage.store.sessions.getActive();
      if (running && !replaceConfirmed.current) {
        setReplace(running);
        return false;
      }
      if (running) {
        const ended = await commitResult(storage.store.sessions, running, endEarly(running.session, { now: sessionNow(running.session.id), newId }));
        if (!ended.ok) throw new Error(ended.error);
        liveBridge().afterCommit(ended.stored.session);
      }
      const deviceId = await storage.storage.deviceId(newId);
      const result = await startAndStore(
        storage.store.sessions,
        startSession(plan.value, { sequenceId: draft.sequenceId, deviceId }, { now: Date.now(), newId }),
      );
      if (!result.ok) throw new Error(result.error);
      liveBridge().afterCommit(result.stored.session);
      return true;
    };
    begin().then(
      (started) => {
        if (!started) {
          setStarting(false);
          return;
        }
        replaceConfirmed.current = false;
        void navigate('/session');
      },
      (error: unknown) => {
        setStarting(false);
        if (error instanceof StorageError && error.code === 'active-session-exists') {
          void navigate('/session');
          return;
        }
        setStartError(t('ui.session.commandFailed'));
      },
    );
  };


  const selectedIndex = editing && editing !== 'new' ? draft.activities.findIndex((x) => x.id === editing) : -1;
  const selectedStep = selectedIndex >= 0 ? draft.activities[selectedIndex] : undefined;

  return (
    <div className="body center">
      <div className="plan-w">
        <div className="plan-top">
          <div className="stack plan-head">
            <p className="lab">{t('ui.planning.eyebrow')}</p>
            <h1 className="h1 plan-h1" id={titleId}>
              {t('ui.planning.title')}
            </h1>
            <div className="fld plan-name">
              <label className="lbl visually-hidden" htmlFor={`${titleId}-name`}>
                {t('ui.planning.planTitle')}
              </label>
              <input
                id={`${titleId}-name`}
                className="inp inp-title"
                value={draft.title}
                maxLength={120}
                placeholder={t('ui.planning.planTitlePlaceholder')}
                aria-describedby={`${titleId}-name-hint`}
                onChange={(e) => {
                  change({ ...draft, title: e.target.value, updatedAt: now() });
                }}
              />
              <div className="hint visually-hidden" id={`${titleId}-name-hint`}>
                {t('ui.planning.planTitleHint')}
              </div>
            </div>
            <p className="lead visually-hidden">{t('ui.planning.lead')}</p>
          </div>
          <div className="plan-totals" aria-live="off">
            <div>
              <span className="pt-v">{formatFocusTotal(totals.plannedSeconds * 1000)}</span>
              <span className="pt-k">{t('ui.planning.totals', { count: totals.count, planned: formatFocusTotal(totals.plannedSeconds * 1000) })}</span>
            </div>
            {totals.plannedSeconds > 0 && (
              <div>
                <span className="pt-v red">{formatTime(wallNow + totals.plannedSeconds * 1000, language)}</span>
                <span className="pt-k">{t('ui.planning.endsIfNow')}</span>
              </div>
            )}
          </div>
        </div>

        {loaded.status === 'ready' && loaded.notice && (
          <div className="ban warn" role="status">
            <Icon name="info" />
            <p>{loaded.notice}</p>
          </div>
        )}

        {copy && (
          <div className="ban info" role="status">
            <Icon name="info" />
            <div className="stack" style={{ gap: 12 }}>
              <p>{t('ui.planning.otherVersion')}</p>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="btn btn-primary sm" onClick={openCopy}>
                  {t('ui.planning.otherVersionOpen')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost sm"
                  onClick={() => {
                    setCopy(null);
                  }}
                >
                  {t('ui.planning.otherVersionKeep')}
                </button>
              </div>
            </div>
          </div>
        )}

        {draft.activities.length === 0 && editing !== 'new' && <p className="empty ghost-block">{t('ui.planning.empty')}</p>}

        {draft.activities.length > 0 && (
          <PlanTape
            activities={draft.activities}
            selectedId={editing}
            label={label}
            onSelect={(id) => {
              setEditing(id);
            }}
            onResize={(id, seconds) => {
              const a = draft.activities.find((x) => x.id === id);
              if (a) change(replaceStep(draft, { ...a, durationSeconds: seconds }, now()));
            }}
            onMove={(id, to) => {
              const a = draft.activities.find((x) => x.id === id);
              change(moveStepTo(draft, id, to, now()));
              if (a) setAnnouncement(t('ui.planning.move.moved', { name: label(a), position: to + 1, count: draft.activities.length }));
            }}
            onInsert={(index) => {
              if (!canAddStep(draft)) return;
              setInsertAt(index);
              setEditing('new');
            }}
          />
        )}
        {draft.activities.length > 0 && <p className="small muted plan-hint">{t('ui.planning.tapeHint')}</p>}

        <div className="plan-mid">
          <section className="plan-sel" aria-label={t('ui.planning.selected')}>
            {editing === 'new' ? (
              <ActivityEditor
                activity={null}
                newId={newId}
                position={(insertAt ?? draft.activities.length) + 1}
                count={draft.activities.length + 1}
                onCancel={() => {
                  setEditing(null);
                  setInsertAt(null);
                  addButtonRef.current?.focus();
                }}
                onSave={(created) => {
                  const position = insertAt ?? draft.activities.length;
                  change(insertAt === null ? addStep(draft, created, now()) : insertStep(draft, created, insertAt, now()));
                  setEditing(null);
                  setInsertAt(null);
                  setAnnouncement(t('ui.planning.added', { name: label(created), position: position + 1 }));
                  addButtonRef.current?.focus();
                }}
              />
            ) : selectedStep ? (
              <ActivityEditor
                key={selectedStep.id}
                activity={selectedStep}
                newId={newId}
                position={selectedIndex + 1}
                count={draft.activities.length}
                onCancel={() => {
                  setEditing(null);
                }}
                onSave={(updated) => {
                  change(replaceStep(draft, updated, now()));
                  setEditing(null);
                }}
              />
            ) : (
              <p className="plan-sel-empty">{t('ui.planning.selectHint')}</p>
            )}
          </section>
        <div className="ai-panel">
          <p className="lab">{t('ui.planning.ai.label')}</p>
          <p className="small" id={`${titleId}-ai`}>
            {t('ui.planning.ai.intro')}
          </p>
          <div>
            <button
              type="button"
              className="btn btn-ghost sm"
              aria-describedby={`${titleId}-ai`}
              onClick={() => {
                setAiOpen(true);
              }}
            >
              <Icon name="spark" />
              {t('ui.planning.ai.button')}
            </button>
          </div>
        </div>

        </div>

        {draft.activities.length > 0 && (
          <ol className="alist" aria-label={t('ui.planning.listLabel')}>
            {draft.activities.map((a, i) => (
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
                        change(r.draft, true);
                        setUndo(r.removed);
                        setAnnouncement(t('ui.planning.deleted', { name: label(a) }));
                        // Keep keyboard focus on a stable control, but do not scroll the page to it.
                        addButtonRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </li>
            ))}
          </ol>
        )}

        <div className="live" role="status" aria-live="polite">
          {announcement}
        </div>

        <div className="plan-add">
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
            disabled={!canAddStep(draft) || editing === 'new'}
            onClick={() => {
              setInsertAt(null);
              setEditing('new');
            }}
          >
            <Icon name="plus" />
            {t('ui.planning.addStep')}
          </button>
        </div>

        <div className="totals">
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
            <Icon name={saveState === 'failed' ? 'alert' : 'check'} />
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
            <ShareButton draft={draft} disabled={!startable} />
            <button
              type="button"
              className="btn btn-primary"
              disabled={!startable || starting}
              aria-describedby={startable ? undefined : `${titleId}-start`}
              onClick={() => {
                replaceConfirmed.current = false;
                startNow();
              }}
            >
              <Icon name="play" />
              {t('ui.planning.start')}
            </button>
          </div>
        </div>
        {!startable && (
          <p className="small muted" id={`${titleId}-start`}>
            {t('ui.planning.startNeedsSteps')}
          </p>
        )}
        {startError && (
          <p className="err" role="alert">
            {startError}
          </p>
        )}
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

      {replace && (
        <ReplaceSessionDialog
          name={replace.session.plan.activities[replace.session.currentIndex]?.name ?? ''}
          onKeep={() => {
            setReplace(null);
            void navigate('/session');
          }}
          onConfirm={() => {
            setReplace(null);
            replaceConfirmed.current = true;
            startNow();
          }}
          onCancel={() => {
            setReplace(null);
          }}
        />
      )}

      {aiOpen && (
        <AiPlanDialog
          backend={aiBackend}
          hasSteps={draft.activities.length > 0}
          onClose={() => {
            setAiOpen(false);
          }}
          onApply={(plan, mode) => {
            const base = mode === 'replace' ? [] : draft.activities;
            const activities = [...base, ...plan.activities].slice(0, LIMITS.maxActivities);
            change({ ...draft, title: draft.title.trim() ? draft.title : plan.title, activities, updatedAt: Date.now() });
            setAnnouncement(t('ui.planning.ai.applied', { count: plan.activities.length }));
          }}
        />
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
