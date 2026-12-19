import { I18n } from 'i18n-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import ca from './locales/ca.json';
import en from './locales/en.json';
import es from './locales/es.json';

const english = new I18n({ en }, { locale: 'en' });
const TranslationContext = createContext(english);

function deviceTranslations(previous = english) {
  try {
    // Load inside the guard so an outdated native build can still start in English.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLocales } = require('expo-localization') as typeof import('expo-localization');
    const tag = getLocales()[0]?.languageTag;
    const locale = tag?.match(/^(ca|es)(?:[-_][a-z0-9]{1,8})*$/i)?.[1].toLowerCase();
    if (!locale) return english;
    if (previous.locale === locale) return previous;
    return new I18n({ en, es, ca }, { defaultLocale: 'en', enableFallback: true, locale });
  } catch {
    return english;
  }
}

export function LocalizationProvider({ children }: { children: ReactNode }) {
  const [i18n, setI18n] = useState(deviceTranslations);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setI18n(deviceTranslations(i18n));
    });
    return () => subscription.remove();
  }, [i18n]);

  return <TranslationContext.Provider value={i18n}>{children}</TranslationContext.Provider>;
}

export function useI18n() {
  return useContext(TranslationContext);
}
