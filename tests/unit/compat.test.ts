import { describe, expect, it } from 'vitest';
import { initReactI18next } from 'react-i18next';
import { createI18n, detectLanguage } from '../../src/i18n';
import { en, it as itMessages } from '../../src/i18n/messages';

describe('toolchain compatibility', () => {
  it('detects English or Italian from device languages, English by default', () => {
    expect(detectLanguage(['it-IT', 'en-US'])).toBe('it');
    expect(detectLanguage(['EN-gb'])).toBe('en');
    expect(detectLanguage(['fr-FR', 'de'])).toBe('en');
    expect(detectLanguage([])).toBe('en');
  });

  it('initialises i18next with both catalogs', async () => {
    const i18n = await createI18n('it');
    expect(i18n.t('app.placeholder')).toBe(itMessages.app.placeholder);
    await i18n.changeLanguage('en');
    expect(i18n.t('app.placeholder')).toBe(en.app.placeholder);
  });

  it('loads the react-i18next plugin together with i18next', () => {
    expect(initReactI18next.type).toBe('3rdParty');
  });
});
