import { I18n } from 'i18n-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import ca from './locales/ca.json';
import en from './locales/en.json';
import es from './locales/es.json';

export const english = new I18n({ en }, { locale: 'en' });
const TranslationContext = createContext(english);

function deviceTranslations(previous = english) {
  try {
    // Load inside the guard so an outdated native build can still start in English.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLocales } = require('expo-localization') as typeof import('expo-localization');
    const tag = getLocales()[0]?.languageTag?.replaceAll('_', '-');
    if (!tag) return english;
    // Reject malformed tags even on runtimes without Intl.getCanonicalLocales.
    // The device's number-format data doesn't determine which translations we ship.
    Intl.NumberFormat.supportedLocalesOf(tag);
    const locale = tag.split('-')[0].toLowerCase();
    if (locale !== 'es' && locale !== 'ca') return english;
    if (previous.locale === locale) return previous;
    return new I18n({ en, es, ca }, { defaultLocale: 'en', enableFallback: true, locale });
  } catch {
    return english;
  }
}

// Synchronous access for validators, calendar events and notifications outside React.
// The app has one root provider and follows the device, including on resume.
let current = english;
export function getI18n() {
  return current;
}
export function displayLocale() {
  return current.locale === 'en' ? 'en-GB' : current.locale;
}
/** Editable numeric fields accept either decimal separator and never grouping separators. */
export function formatInputNumber(value: number) {
  return value.toLocaleString(displayLocale(), { useGrouping: false, maximumFractionDigits: 20 });
}

export function translate(key: string, options?: Parameters<I18n['t']>[1]): string {
  return current.t(key, options);
}

function refreshLanguage() {
  current = deviceTranslations(current);
  return current;
}

export function LocalizationProvider({ children }: { children: ReactNode }) {
  const [i18n, setI18n] = useState(refreshLanguage);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setI18n(refreshLanguage());
    });
    return () => subscription.remove();
  }, []);

  return <TranslationContext.Provider value={i18n}>{children}</TranslationContext.Provider>;
}

export function useI18n() {
  return useContext(TranslationContext);
}
