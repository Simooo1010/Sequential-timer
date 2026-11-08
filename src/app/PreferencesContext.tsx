import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { i18n as I18n } from 'i18next';
import { detectLanguage } from '../i18n';
import type { Language } from '../i18n/messages';
import { browserStore, readPreferences, writePreferences, type Preferences } from './preferences';

interface PreferencesValue {
  preferences: Preferences;
  /** The language in use now (device language or the manual override). */
  language: Language;
  deviceLanguage: Language;
  /** False after a save failed; the value still applies in memory. */
  saved: boolean;
  update: (change: Partial<Preferences>) => void;
}

const PreferencesContext = createContext<PreferencesValue | null>(null);

export function resolveLanguage(preferences: Preferences, deviceLanguage: Language): Language {
  return preferences.language === 'device' ? deviceLanguage : preferences.language;
}

export function PreferencesProvider({
  i18n,
  deviceLanguages,
  children,
}: {
  i18n: I18n;
  deviceLanguages: readonly string[];
  children: ReactNode;
}) {
  const [preferences, setPreferences] = useState<Preferences>(() => readPreferences(browserStore()));
  const [saved, setSaved] = useState(true);
  const deviceLanguage = useMemo(() => detectLanguage(deviceLanguages), [deviceLanguages]);
  const language = resolveLanguage(preferences, deviceLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }, [i18n, language]);

  // The write happens outside the state updater, so the updater stays pure.
  const update = useCallback(
    (change: Partial<Preferences>) => {
      const next = { ...preferences, ...change };
      setSaved(writePreferences(browserStore(), next));
      setPreferences(next);
    },
    [preferences],
  );

  const value = useMemo(
    () => ({ preferences, language, deviceLanguage, saved, update }),
    [preferences, language, deviceLanguage, saved, update],
  );
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesValue {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('usePreferences must be used inside PreferencesProvider');
  return value;
}
