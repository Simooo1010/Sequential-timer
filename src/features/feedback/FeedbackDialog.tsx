import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { usePreferences } from '../../app/PreferencesContext';
import { appVersion } from '../../platform/version';
import { currentRuntime } from '../../platform/runtime';
import { CONTACT_MAX, FEEDBACK_MAX, submitFeedback, type FeedbackResult } from './submitFeedback';

/** "Send feedback": a short form that works without an account. See submitFeedback.ts for where it goes. */
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { pathname } = useLocation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FeedbackResult | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const send = async () => {
    setBusy(true);
    setError(null);
    const result = await submitFeedback({ message, contact, lang: language, screen: pathname });
    setBusy(false);
    if (result === 'sent') setDone(true);
    else setError(result);
  };

  const errorKey = error === 'too-short' ? 'tooShort' : error === 'too-soon' ? 'tooSoon' : error === 'unavailable' ? 'unavailable' : 'failed';

  return (
    <dialog ref={ref} className="dlg" aria-labelledby={`${id}-title`} onClose={onClose}>
      {done ? (
        <div className="stack lg">
          <h2 className="h2" id={`${id}-title`}>
            {t('ui.feedback.title')}
          </h2>
          <p role="status">{t('ui.feedback.sent')}</p>
          <div className="acts">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                ref.current?.close();
              }}
            >
              {t('ui.feedback.close')}
            </button>
          </div>
        </div>
      ) : (
        <form
          noValidate
          className="stack lg"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <h2 className="h2" id={`${id}-title`}>
            {t('ui.feedback.title')}
          </h2>
          <p className="muted">{t('ui.feedback.lead')}</p>
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-msg`}>
              {t('ui.feedback.message')}
            </label>
            <textarea
              id={`${id}-msg`}
              className="inp"
              rows={5}
              maxLength={FEEDBACK_MAX}
              value={message}
              aria-invalid={error === 'too-short' ? true : undefined}
              aria-describedby={`${id}-mh${error ? ` ${id}-err` : ''}`}
              onChange={(e) => {
                setMessage(e.target.value);
                setError(null);
              }}
            />
            <div className="hint" id={`${id}-mh`}>
              {t('ui.feedback.messageHint')}
            </div>
          </div>
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-contact`}>
              {t('ui.feedback.contact')}
            </label>
            <input
              id={`${id}-contact`}
              className="inp"
              type="text"
              inputMode="email"
              autoComplete="email"
              maxLength={CONTACT_MAX}
              value={contact}
              aria-describedby={`${id}-ch`}
              onChange={(e) => {
                setContact(e.target.value);
              }}
            />
            <div className="hint" id={`${id}-ch`}>
              {t('ui.feedback.contactHint')}
            </div>
          </div>
          {error && (
            <div className="err" id={`${id}-err`} role="alert">
              {t(`ui.feedback.${errorKey}`)}
            </div>
          )}
          <p className="small muted">
            {t('ui.feedback.details', { version: appVersion() })}{' '}
            {currentRuntime() !== 'tauri' && (
              <a href="/privacy/" target="_blank" rel="noreferrer">
                {t('ui.feedback.privacy')}
              </a>
            )}
          </p>
          <div className="acts">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                ref.current?.close();
              }}
            >
              {t('ui.feedback.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t('ui.feedback.sending') : t('ui.feedback.send')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
