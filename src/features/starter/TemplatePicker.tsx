import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useStorage } from '../../app/StorageContext';
import { usePreferences } from '../../app/PreferencesContext';
import { formatPlanned } from '../format';
import type { Language } from '../../i18n/messages';
import { STARTER_TEMPLATES, draftFromTemplate, templateTotalMinutes, type StarterTemplate } from './templates';

type Store = Extract<ReturnType<typeof useStorage>, { status: 'ready' }>['store'];

/** A NEW draft: the planner opens the most recently changed draft, and older ones stay as they are. */
function saveTemplateDraft(store: Store, template: StarterTemplate, language: Language): Promise<void> {
  return store.drafts.put(draftFromTemplate(template, language, Date.now(), () => crypto.randomUUID())).then(() => undefined);
}

/** First-run shortcut: pick a ready-made sequence and land in the planner with it. */
export function TemplatePicker() {
  const { t } = useTranslation();
  const storage = useStorage();
  const { language } = usePreferences();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);

  const choose = (id: string) => {
    if (storage.status !== 'ready') return;
    const template = STARTER_TEMPLATES.find((x) => x.id === id);
    if (!template) return;
    saveTemplateDraft(storage.store, template, language).then(
      () => {
        void navigate('/plan');
      },
      () => {
        setFailed(true);
      },
    );
  };

  return (
    <section className="card lg stack" aria-labelledby="starter-title">
      <div>
        <h2 className="h3" id="starter-title">
          {t('ui.starter.title')}
        </h2>
        <p className="small muted">{t('ui.starter.lead')}</p>
      </div>
      <ul className="list-plain">
        {STARTER_TEMPLATES.map((template) => (
          <li key={template.id}>
            <div className="li-main">
              <div className="h3">{template.title[language]}</div>
              <div className="small muted">
                {template.blurb[language]} · {formatPlanned(templateTotalMinutes(template) * 60)}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost sm"
              disabled={storage.status !== 'ready'}
              onClick={() => {
                choose(template.id);
              }}
            >
              {t('ui.starter.use')}
              <span className="sr-only"> {template.title[language]}</span>
            </button>
          </li>
        ))}
      </ul>
      {failed && (
        <p className="small" role="alert">
          {t('ui.starter.failed')}
        </p>
      )}
    </section>
  );
}
