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
    // "tag" or "tag;q=0.8"; split first so the regex only ever sees the short weight.
    const [tag, q, ...rest] = entry.split(';').map((part) => part.trim());
    if (!tag || rest.length > 0) continue;
    const weightText = q === undefined ? '1' : /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i.exec(q)?.[1];
    if (weightText === undefined) continue;
    const weight = Number(weightText);
    if (!weight) continue;
    try {
      const locale = new Intl.Locale(tag).language;
      if (locale === 'en' || locale === 'es' || locale === 'ca') choices.push({ locale, weight });
    } catch {
      // Ignore malformed tags and wildcards without losing later preferences.
      continue;
    }
  }
  return choices.sort((a, b) => b.weight - a.weight)[0]?.locale ?? 'en';
}
