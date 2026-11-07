import { createI18n, detectLanguage } from './i18n';

// Step 2 placeholder entry. Product screens (React) start in step 3.
async function start(): Promise<void> {
  const language = detectLanguage(navigator.languages);
  const i18n = await createI18n(language);
  document.documentElement.lang = language;
  const root = document.getElementById('app');
  if (root) root.textContent = i18n.t('app.placeholder');
}

void start();
