import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { charLength, type DraftActivity } from '../../domain/schema';
import { editorFieldsFor, validateEditor, type EditorErrorKey, type EditorFields } from './planModel';

/**
 * Inline editor for one activity (mockups 2b, 2c). It opens in place of the
 * row (edit) or below the list (add). Errors show as text next to the field.
 */
export function ActivityEditor({
  activity,
  newId,
  position,
  count,
  onSave,
  onCancel,
}: {
  activity: DraftActivity | null;
  newId: () => string;
  position: number;
  count: number;
  onSave: (activity: DraftActivity) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [fields, setFields] = useState<EditorFields>(() => editorFieldsFor(activity));
  const [errors, setErrors] = useState<Partial<Record<EditorErrorKey, string>>>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const typeLabel = `${id}-type`;
  const durLabel = `${id}-dur`;

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const set = (change: Partial<EditorFields>) => {
    setFields((f) => ({ ...f, ...change }));
  };

  const submit = () => {
    const result = validateEditor(fields, activity?.id ?? newId());
    if (result.ok) {
      onSave(result.activity);
      return;
    }
    setErrors(result.errors);
    if (result.errors.name) nameRef.current?.focus();
    else document.getElementById(result.errors.duration ? `${id}-h` : `${id}-note`)?.focus();
  };

  const err = (key: EditorErrorKey) => errors[key];
  const durationInput = (part: 'hours' | 'minutes' | 'seconds', suffix: string) => (
    <div className="fld">
      <label className="lbl" htmlFor={`${id}-${suffix}`}>
        {t(`ui.planning.editor.${part}`)}
      </label>
      <input
        id={`${id}-${suffix}`}
        className="inp"
        inputMode="numeric"
        value={fields[part]}
        aria-invalid={err('duration') ? true : undefined}
        aria-describedby={err('duration') ? `${id}-dur-err ${id}-dur-hint` : `${id}-dur-hint`}
        onChange={(e) => {
          set({ [part]: e.target.value });
        }}
      />
    </div>
  );

  return (
    <form
      noValidate
      className="card lg stack lg editor"
      aria-labelledby={`${id}-title`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <div className="row between">
        <h2 className="h2" id={`${id}-title`}>
          {t(activity ? 'ui.planning.editor.editTitle' : 'ui.planning.editor.addTitle')}
        </h2>
        <p className="small muted">{t('ui.planning.editor.position', { position, count })}</p>
      </div>

      <div className="fld">
        <label className="lbl" htmlFor={`${id}-name`}>
          {t('ui.planning.editor.name')}
        </label>
        <input
          ref={nameRef}
          id={`${id}-name`}
          className="inp"
          value={fields.name}
          required
          aria-invalid={err('name') ? true : undefined}
          aria-describedby={err('name') ? `${id}-name-err ${id}-name-hint` : `${id}-name-hint`}
          onChange={(e) => {
            set({ name: e.target.value });
          }}
        />
        {err('name') && (
          <div className="err" id={`${id}-name-err`}>
            {t(err('name') ?? '')}
          </div>
        )}
        <div className="hint" id={`${id}-name-hint`}>
          {t('ui.planning.editor.nameHint')}
        </div>
      </div>

      <div className="fld">
        <span className="lbl" id={typeLabel}>
          {t('ui.planning.editor.type')}
        </span>
        <div className="seg" role="group" aria-labelledby={typeLabel}>
          {(['work', 'break'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={fields.kind === kind}
              onClick={() => {
                set({ kind });
              }}
            >
              {t(kind === 'work' ? 'ui.planning.editor.work' : 'ui.planning.editor.break')}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="fld dur-set" aria-labelledby={durLabel}>
        <legend className="lbl" id={durLabel}>
          {t('ui.planning.editor.duration')}
        </legend>
        <div className="dur">
          {durationInput('hours', 'h')}
          {durationInput('minutes', 'm')}
          {durationInput('seconds', 's')}
        </div>
        {err('duration') && (
          <div className="err" id={`${id}-dur-err`}>
            {t(err('duration') ?? '')}
          </div>
        )}
        <div className="hint" id={`${id}-dur-hint`}>
          {t('ui.planning.editor.durationHint')}
        </div>
      </fieldset>

      <div className="fld">
        <label className="lbl" htmlFor={`${id}-note`}>
          {t('ui.planning.editor.note')}
        </label>
        <textarea
          id={`${id}-note`}
          className="inp"
          value={fields.note}
          aria-invalid={err('note') ? true : undefined}
          aria-describedby={err('note') ? `${id}-note-err ${id}-note-count` : `${id}-note-count`}
          onChange={(e) => {
            set({ note: e.target.value });
          }}
        />
        {err('note') && (
          <div className="err" id={`${id}-note-err`}>
            {t(err('note') ?? '')}
          </div>
        )}
        <div className="hint" id={`${id}-note-count`}>
          {t('ui.planning.editor.noteCount', { count: charLength(fields.note) })}
        </div>
      </div>

      <div className="row end mstack">
        <button type="button" className="btn btn-ghost" data-tv-back onClick={onCancel}>
          {t('ui.planning.editor.cancel')}
        </button>
        <button type="submit" className="btn btn-primary">
          {t(activity ? 'ui.planning.editor.save' : 'ui.planning.editor.add')}
        </button>
      </div>
    </form>
  );
}
