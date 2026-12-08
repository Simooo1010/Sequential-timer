import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../app/PreferencesContext';
import { formatDateTime } from '../features/format';
import type { Sequence, Session } from '../domain/schema';
import { resolutionsFor, type Conflict, type SyncRecord } from './plan';
import { useSync } from './SyncContext';

/** Account → Sync: opt-in switch, status, Sync now and the conflicts to resolve (step 5d). */
export function SyncSection({ verified }: { verified: boolean }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const sync = useSync();
  const id = useId();

  let statusText: string | null = null;
  if (sync.enabled) {
    switch (sync.status.kind) {
      case 'running':
        statusText = t('ui.sync.status.running');
        break;
      case 'done':
        statusText = t('ui.sync.status.done', { time: formatDateTime(sync.status.at, language) });
        break;
      case 'error':
        statusText = t(`ui.sync.status.error.${sync.status.code}`);
        break;
      case 'idle':
        statusText = null;
    }
  }

  return (
    <section className="card stack" aria-labelledby={`${id}-h`}>
      <h2 className="h2" id={`${id}-h`}>
        {t('ui.sync.title')}
      </h2>
      <div className="sw">
        <div>
          <div className="t" id={`${id}-sw`}>
            {t('ui.sync.switch')}
          </div>
          <div className="d">{t(verified ? 'ui.sync.hint' : 'ui.sync.needsVerified')}</div>
        </div>
        <button
          type="button"
          className="tg"
          role="switch"
          aria-checked={sync.enabled}
          aria-labelledby={`${id}-sw`}
          disabled={!verified}
          onClick={() => {
            sync.setEnabled(!sync.enabled);
          }}
        />
      </div>
      {statusText && (
        <p className="small" role={sync.status.kind === 'error' ? 'alert' : 'status'}>
          {statusText}
        </p>
      )}
      {sync.enabled && sync.status.kind === 'done' && sync.status.summary.invalidRemote > 0 && (
        <p className="small muted">{t('ui.sync.invalidRemote', { count: sync.status.summary.invalidRemote })}</p>
      )}
      {sync.enabled && sync.status.kind === 'done' && sync.status.summary.damagedLocal > 0 && (
        <p className="small muted">{t('ui.sync.damagedLocal', { count: sync.status.summary.damagedLocal })}</p>
      )}
      {sync.enabled && sync.status.kind === 'done' && sync.status.summary.failed > 0 && (
        <p className="small muted">{t('ui.sync.failed', { count: sync.status.summary.failed })}</p>
      )}
      {sync.enabled && (
        <div className="row">
          <button type="button" className="btn btn-ghost" disabled={!sync.available || sync.status.kind === 'running'} onClick={() => void sync.syncNow()}>
            {t('ui.sync.now')}
          </button>
        </div>
      )}
      {sync.conflicts.length > 0 && (
        <div className="stack">
          <h3 className="h3">{t('ui.sync.conflicts.title', { count: sync.conflicts.length })}</h3>
          <p className="small muted">{t('ui.sync.conflicts.body')}</p>
          {sync.conflicts.map((c) => (
            <ConflictCard key={`${c.collection}:${c.id}`} conflict={c} />
          ))}
        </div>
      )}
    </section>
  );
}

function recordTitle(collection: Conflict['collection'], record: SyncRecord): string {
  return collection === 'sequences' ? (record as Sequence).title : (record as Session).plan.title;
}

function ConflictCard({ conflict }: { conflict: Conflict }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const sync = useSync();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const id = useId();
  const sample = conflict.local ?? conflict.remote;
  const name = sample ? recordTitle(conflict.collection, sample) || t('ui.sync.conflicts.untitled') : '';
  const describe = (record: SyncRecord | null) => {
    if (!record) return t('ui.sync.conflicts.deleted');
    if (conflict.collection === 'sequences') {
      const s = record as Sequence;
      return t('ui.sync.conflicts.sequenceVersion', {
        title: s.title,
        count: s.activities.length,
        time: formatDateTime(s.updatedAt, language),
      });
    }
    const s = record as Session;
    return t('ui.sync.conflicts.sessionVersion', { time: formatDateTime(s.startedAt, language), count: s.visits.length });
  };
  return (
    <div className="card stack" role="group" aria-labelledby={`${id}-n`}>
      <p id={`${id}-n`}>
        <strong>{t(`ui.sync.conflicts.kind.${conflict.collection}`, { name })}</strong>
      </p>
      <ul className="list-plain">
        <li>{t('ui.sync.conflicts.here', { version: describe(conflict.local) })}</li>
        <li>{t('ui.sync.conflicts.there', { version: describe(conflict.remote) })}</li>
      </ul>
      {notice && (
        <p className="small" role="status">
          {notice}
        </p>
      )}
      <div className="row">
        {resolutionsFor(conflict).map((choice) => (
          <button
            key={choice}
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setNotice(null);
              void sync
                .resolve(conflict, choice)
                .then((result) => {
                  if (result === 'local-changed' || result === 'remote-changed') setNotice(t(`ui.sync.conflicts.${result}`));
                })
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            {t(`ui.sync.conflicts.choice.${choice}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
