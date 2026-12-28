import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider } from 'react-router/dom';
import { createI18n, detectLanguage } from './i18n';
import { PreferencesProvider, resolveLanguage } from './app/PreferencesContext';
import { browserStore, readPreferences } from './app/preferences';
import { createAppRouter } from './app/router';
import { StorageProvider } from './app/StorageContext';
import { AccountProvider } from './app/AccountContext';
import { PrefsSync } from './sync/PrefsSync';
import { SyncProvider } from './sync/SyncContext';
import { LiveProvider } from './sync/live/LiveContext';
import { SessionHeartbeat } from './app/SessionHeartbeat';
import { SessionProtection } from './app/SessionProtection';
import { currentRuntime, removeServiceWorkers, serviceWorkerAllowed } from './platform/runtime';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/align.css';
import './tv/tv.css';
import { isTv } from './tv/detect';
import { startTvRemote } from './tv/remote';

async function start(): Promise<void> {
  const runtime = currentRuntime();
  document.documentElement.dataset['runtime'] = runtime;
  if (!serviceWorkerAllowed(runtime)) {
    // Navigator.serviceWorker is undefined in some WebViews; the types say it always exists.
    void removeServiceWorkers((navigator as { serviceWorker?: ServiceWorkerContainer }).serviceWorker).catch(() => undefined);
  }
  if (isTv()) {
    document.documentElement.dataset['tv'] = '';
    startTvRemote();
  }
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
          <AccountProvider>
            <StorageProvider>
              <SyncProvider>
                <LiveProvider>
                  <PrefsSync />
                  <SessionHeartbeat />
                  <SessionProtection />
                  <RouterProvider router={createAppRouter()} />
                </LiveProvider>
              </SyncProvider>
            </StorageProvider>
          </AccountProvider>
        </PreferencesProvider>
      </I18nextProvider>
    </StrictMode>,
  );
}

void start();
