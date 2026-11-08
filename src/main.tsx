import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider } from 'react-router/dom';
import { createI18n, detectLanguage } from './i18n';
import { PreferencesProvider, resolveLanguage } from './app/PreferencesContext';
import { browserStore, readPreferences } from './app/preferences';
import { createAppRouter } from './app/router';
import { StorageProvider } from './app/StorageContext';
import { SessionHeartbeat } from './app/SessionHeartbeat';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';

async function start(): Promise<void> {
  const deviceLanguages = navigator.languages;
  const language = resolveLanguage(readPreferences(browserStore()), detectLanguage(deviceLanguages));
  const i18n = await createI18n(language);
  document.documentElement.lang = language;
  const root = document.getElementById('app');
  if (!root) return;
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <PreferencesProvider i18n={i18n} deviceLanguages={deviceLanguages}>
          <StorageProvider>
            <SessionHeartbeat />
            <RouterProvider router={createAppRouter()} />
          </StorageProvider>
        </PreferencesProvider>
      </I18nextProvider>
    </StrictMode>,
  );
}

void start();
