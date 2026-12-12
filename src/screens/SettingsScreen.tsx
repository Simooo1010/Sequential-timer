import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../app/PreferencesContext';
import type { LanguagePreference } from '../app/preferences';
import { useDocumentTitle } from '../app/useDocumentTitle';
import { Icon } from '../app/Icon';
import { appVersion } from '../platform/version';
import { currentRuntime } from '../platform/runtime';
import { DataSection } from '../features/backup/DataSection';
import { SoundsSection } from '../features/sounds/SoundsSection';

const languageOptions: readonly LanguagePreference[] = ['device', 'en', 'it'];

export function SettingsScreen() {
  const { t } = useTranslation();
  const { preferences, deviceLanguage, saved, update } = usePreferences();
  const title = t('ui.settings.title');
  useDocumentTitle(title);
  const languageLabel = useId();
  const soundLabel = useId();
  const notificationsLabel = useId();
  const aboutLabel = useId();

  return (
    <div className="body narrow">
      <div className="stack">
        <h1 className="h1">{title}</h1>
        <p className="lead">{t('ui.settings.lead')}</p>
      </div>

      {!saved && (
        <div className="ban warn" role="status">
          <Icon name="info" />
          <p>{t('ui.settings.storageError')}</p>
        </div>
      )}

      <section className="card stack" aria-labelledby={languageLabel}>
        <h2 className="h2" id={languageLabel}>
          {t('ui.settings.language.label')}
        </h2>
        <div className="seg" role="group" aria-labelledby={languageLabel}>
          {languageOptions.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={preferences.language === option}
              lang={option === 'device' ? undefined : option}
              onClick={() => {
                update({ language: option });
              }}
            >
              {t(`ui.settings.language.${option}`)}
            </button>
          ))}
        </div>
        <p className="small muted">
          {t('ui.settings.language.deviceHint', { language: t(`ui.settings.language.${deviceLanguage}`) })}
        </p>
      </section>

      <SoundsSection />

      <DataSection />

      <section className="card stack" aria-labelledby={aboutLabel}>
        <h2 className="h2" id={aboutLabel}>
          {t('ui.settings.about.label')}
        </h2>
        <p className="muted">
          {t(currentRuntime() === 'tauri' ? 'ui.settings.about.windows' : 'ui.settings.about.web')} · {t('ui.settings.about.version', { version: appVersion() })}
        </p>
      </section>

      <section className="card stack">
        <h2 className="h2">{t('ui.settings.theme.label')}</h2>
        <p className="muted">{t('ui.settings.theme.body')}</p>
      </section>

      <section className="card">
        <h2 className="h2">{t('ui.settings.alerts.label')}</h2>
        <div className="sw">
          <div>
            <div className="t" id={soundLabel}>
              {t('ui.settings.alerts.sound')}
            </div>
            <div className="d">{t('ui.settings.alerts.soundHint')}</div>
          </div>
          <button
            type="button"
            className="tg"
            role="switch"
            aria-checked={preferences.sound}
            aria-labelledby={soundLabel}
            onClick={() => {
              update({ sound: !preferences.sound });
            }}
          />
        </div>
        <div className="sw">
          <div>
            <div className="t" id={notificationsLabel}>
              {t('ui.settings.alerts.notifications')}
            </div>
            <div className="d">{t('ui.settings.alerts.notificationsHint')}</div>
          </div>
          <button
            type="button"
            className="tg"
            role="switch"
            aria-checked={preferences.notifications}
            aria-labelledby={notificationsLabel}
            onClick={() => {
              update({ notifications: !preferences.notifications });
            }}
          />
        </div>
      </section>
    </div>
  );
}
