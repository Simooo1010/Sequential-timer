import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** Asked at Start when a session is already running: keep it, or end it early and start the new one. */
export function ReplaceSessionDialog({
  name,
  onKeep,
  onConfirm,
  onCancel,
}: {
  name: string;
  onKeep: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dlg" role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} onCancel={onCancel}>
      <div className="stack lg">
        <h2 className="h2" id={`${id}-title`}>
          {t('ui.planning.replace.title')}
        </h2>
        <p id={`${id}-body`}>{t('ui.planning.replace.body', { name })}</p>
        <div className="acts">
          <button type="button" className="btn btn-ghost" onClick={onKeep}>
            {t('ui.planning.replace.keep')}
          </button>
          <button type="button" className="btn btn-primary" onClick={onConfirm}>
            {t('ui.planning.replace.confirm')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
