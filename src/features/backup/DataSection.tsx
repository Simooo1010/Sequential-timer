import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStorage } from '../../app/StorageContext';
import { Icon } from '../../app/Icon';
import { downloadText } from '../../platform/download';
import {
  MAX_BACKUP_BYTES,
  backupFileName,
  createBackup,
  parseBackup,
  planImport,
  serializeBackup,
  type Backup,
  type ImportPlan,
} from '../../backup/backup';

type Message = { tone: 'ok' | 'error'; text: string; details?: string[] };

/**
 * Settings → Your data: export and import of saved sequences and history
 * (docs/SPEC.md section 5.4). Import shows a preview and changes nothing
 * until the user confirms; the write is one transaction.
 */
export function DataSection() {
  const { t } = useTranslation();
  const storage = useStorage();
  const headingId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [preview, setPreview] = useState<{ backup: Backup; plan: ImportPlan } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = storage.status === 'ready';

  const exportData = async () => {
    if (storage.status !== 'ready') return;
    setBusy(true);
    setMessage(null);
    try {
      const [sequences, history] = await Promise.all([storage.store.sequences.list(), storage.store.sessions.history()]);
      const now = new Date();
      const backup = createBackup(sequences.items, history.items, now.getTime());
      downloadText(backupFileName(now), serializeBackup(backup));
      const damaged = sequences.invalidIds.length + history.invalidIds.length;
      setMessage({
        tone: 'ok',
        text: t('ui.data.export.done', {
          sequences: backup.sequences.length,
          sessions: backup.history.length,
        }),
        details: damaged > 0 ? [t('ui.data.export.damaged', { count: damaged })] : [],
      });
    } catch {
      setMessage({ tone: 'error', text: t('ui.data.export.failed') });
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File) => {
    if (storage.status !== 'ready') return;
    setMessage(null);
    if (file.size > MAX_BACKUP_BYTES) {
      setMessage({ tone: 'error', text: t('ui.data.import.error.too-large') });
      return;
    }
    setBusy(true);
    try {
      const parsed = parseBackup(await file.text(), file.size);
      if (!parsed.ok) {
        setMessage({ tone: 'error', text: t(`ui.data.import.error.${parsed.error}`, { count: parsed.invalidCount }) });
        return;
      }
      const [sequences, sessions] = await Promise.all([storage.store.sequences.list(), storage.store.sessions.listAll()]);
      const plan = planImport(
        parsed.backup,
        {
          sequences: sequences.items,
          sessions: sessions.items,
          invalidIds: new Set([...sequences.invalidIds, ...sessions.invalidIds]),
        },
        () => crypto.randomUUID(),
      );
      setPreview({ backup: parsed.backup, plan });
    } catch {
      setMessage({ tone: 'error', text: t('ui.data.import.error.read') });
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async (backup: Backup): Promise<void> => {
    if (storage.status !== 'ready') return;
    try {
      // Decide again inside the write transaction, so data changed since the preview is respected.
      const plan = await storage.store.addRecords((stored) => {
        const p = planImport(backup, stored, () => crypto.randomUUID());
        return { sequences: p.sequences, sessions: p.sessions, result: p };
      });
      const details: string[] = [];
      const duplicates = plan.sequenceCounts.duplicates + plan.sessionCounts.duplicates;
      if (duplicates > 0) details.push(t('ui.data.import.result.duplicates', { count: duplicates }));
      const copies = plan.sequenceCounts.copies + plan.sessionCounts.copies;
      if (copies > 0) details.push(t('ui.data.import.result.copies', { count: copies }));
      for (const title of plan.copiedSequenceTitles) details.push(t('ui.data.import.result.copyTitle', { title }));
      setMessage({
        tone: 'ok',
        text: t('ui.data.import.result.done', {
          sequences: plan.sequenceCounts.added + plan.sequenceCounts.copies,
          sessions: plan.sessionCounts.added + plan.sessionCounts.copies,
        }),
        details,
      });
    } catch {
      setMessage({ tone: 'error', text: t('ui.data.import.error.write') });
    }
  };

  return (
    <section className="card stack" aria-labelledby={headingId}>
      <h2 className="h2" id={headingId}>
        {t('ui.data.title')}
      </h2>
      <p className="muted">{t('ui.data.body')}</p>
      <div className="row">
        <button type="button" className="btn btn-ghost" disabled={!ready || busy} onClick={() => void exportData()}>
          {t('ui.data.export.action')}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!ready || busy}
          onClick={() => {
            fileRef.current?.click();
          }}
        >
          {t('ui.data.import.action')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          // Not usable until local storage is ready: a file chosen earlier would be ignored.
          disabled={!ready || busy}
          data-testid="import-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void readFile(file);
          }}
        />
      </div>
      <p className="small muted">{t('ui.data.hint')}</p>
      {message && (
        <div className={`ban ${message.tone === 'ok' ? 'info' : 'warn'}`} role={message.tone === 'ok' ? 'status' : 'alert'}>
          <Icon name={message.tone === 'ok' ? 'check' : 'info'} />
          <div className="stack">
            <p>{message.text}</p>
            {message.details?.map((d) => (
              <p key={d} className="small">
                {d}
              </p>
            ))}
          </div>
        </div>
      )}
      {preview && (
        <ImportDialog
          plan={preview.plan}
          onConfirm={() => confirmImport(preview.backup)}
          onClose={() => {
            setPreview(null);
          }}
        />
      )}
    </section>
  );
}

function ImportDialog({ plan, onConfirm, onClose }: { plan: ImportPlan; onConfirm: () => Promise<void>; onClose: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const newSequences = plan.sequenceCounts.added + plan.sequenceCounts.copies;
  const newSessions = plan.sessionCounts.added + plan.sessionCounts.copies;
  const duplicates = plan.sequenceCounts.duplicates + plan.sessionCounts.duplicates;
  const copies = plan.sequenceCounts.copies + plan.sessionCounts.copies;
  const nothing = newSequences + newSessions === 0;

  return (
    <dialog ref={ref} className="dlg" aria-labelledby={`${id}-title`} onClose={onClose}>
      <div className="stack lg">
        <h2 className="h2" id={`${id}-title`}>
          {t('ui.data.import.preview.title')}
        </h2>
        <ul className="list-plain">
          <li>{t('ui.data.import.preview.sequences', { count: newSequences })}</li>
          <li>{t('ui.data.import.preview.sessions', { count: newSessions })}</li>
          {duplicates > 0 && <li>{t('ui.data.import.preview.duplicates', { count: duplicates })}</li>}
          {copies > 0 && <li>{t('ui.data.import.preview.copies', { count: copies })}</li>}
        </ul>
        <p className="muted">{t(nothing ? 'ui.data.import.preview.nothing' : 'ui.data.import.preview.keep')}</p>
        <div className="acts">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              ref.current?.close();
            }}
          >
            {t('ui.data.import.preview.cancel')}
          </button>
          {!nothing && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onConfirm().finally(() => {
                  ref.current?.close();
                });
              }}
            >
              {t('ui.data.import.preview.confirm')}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
