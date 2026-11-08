import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Draft } from '../../domain/schema';
import { useStorage } from '../../app/StorageContext';
import { sequenceFromDraft } from './planModel';

/** Mockup 2e: save the current plan as a reusable sequence. The plan on screen does not change. */
export function SaveSequenceDialog({ draft, onClose }: { draft: Draft; onClose: (message: string | null) => void }) {
  const { t } = useTranslation();
  const storage = useStorage();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [name, setName] = useState(draft.title);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const save = async () => {
    if (storage.status !== 'ready') return;
    const sequence = sequenceFromDraft(draft, name, Date.now(), () => crypto.randomUUID());
    if (!sequence) {
      setError(t(name.trim() === '' || name.trim().length > 120 ? 'ui.history.save.nameError' : 'ui.planning.saveSequence.invalid'));
      return;
    }
    setBusy(true);
    try {
      await storage.store.sequences.put(sequence);
      ref.current?.close();
      onClose(t('ui.planning.saveSequence.saved', { title: sequence.title }));
    } catch {
      setBusy(false);
      setError(t('ui.history.save.failed'));
    }
  };

  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={`${id}-title`}
      onClose={() => {
        onClose(null);
      }}
    >
      <form
        noValidate
        className="stack lg"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2 className="h2" id={`${id}-title`}>
          {t('ui.planning.saveSequence.title')}
        </h2>
        <div className="fld">
          <label className="lbl" htmlFor={`${id}-name`}>
            {t('ui.planning.saveSequence.name')}
          </label>
          <input
            id={`${id}-name`}
            className="inp"
            value={name}
            required
            maxLength={200}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err ${id}-hint` : `${id}-hint`}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <div className="err" id={`${id}-err`}>
              {error}
            </div>
          )}
          <div className="hint" id={`${id}-hint`}>
            {t('ui.planning.saveSequence.hint')}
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
