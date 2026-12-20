import { translations, type Locale } from '@/i18n';
import en from '@/i18n/locales/en.json';

// The API stores a fixed PlanWeather snapshot. Preserve unrecognized and legacy content.
const { atPlanning, stale, unavailable, ...descriptions } = en.weather;
const conditions = new Map(Object.entries(descriptions).map(([key, text]) => [text, key]));
export function weatherText(summary: unknown, locale: Locale) {
  const t = translations(locale);
  if (typeof summary !== 'string' || !summary.trim() || summary === unavailable)
    return t('weather.unavailable');
  const parts = summary.split(' · ');
  const label = parts[0];
  const condition = conditions.get(parts[parts.length - 1]);
  if (!condition || (label !== atPlanning && label !== stale)) return summary;
  if (parts.length !== 2 && !(parts.length === 3 && /^-?\d+°C$/.test(parts[1]))) return summary;
  parts[0] = t(label === stale ? 'weather.stale' : 'weather.atPlanning');
  parts[parts.length - 1] = t('weather.' + condition);
  return parts.join(' · ');
}
