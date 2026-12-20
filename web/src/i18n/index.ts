import { I18n } from 'i18n-js';
import en from './locales/en.json';
import es from './locales/es.json';
import ca from './locales/ca.json';

export type Locale = 'en' | 'es' | 'ca';

// Keep instances immutable across simultaneous server requests.
function translator(locale: Locale) {
  const i18n = new I18n({ en, es, ca }, { locale, defaultLocale: 'en', enableFallback: true });
  return i18n.t.bind(i18n);
}
const translators = { en: translator('en'), es: translator('es'), ca: translator('ca') };
export const translations = (locale: Locale) => translators[locale];
export const displayLocale = (locale: Locale) => (locale === 'en' ? 'en-GB' : locale);

// Stable sort preserves browser order for equally preferred languages.
export function browserLocale(header?: string | null): Locale {
  const choices: { locale: Locale; weight: number }[] = [];
  for (const entry of header?.split(',') ?? []) {
    const match = /^([^;]+?)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(entry.trim());
    if (!match) continue;
    const weight = Number(match[2] ?? 1);
    if (!weight) continue;
    try {
      const locale = new Intl.Locale(match[1]).language;
      if (locale === 'en' || locale === 'es' || locale === 'ca') choices.push({ locale, weight });
    } catch {
      // Ignore malformed tags and wildcards without losing later preferences.
      continue;
    }
  }
  return choices.sort((a, b) => b.weight - a.weight)[0]?.locale ?? 'en';
}
