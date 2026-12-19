import { ThemedText } from '@/components/themed-text';
import { getI18n, useI18n } from '@/i18n';
import en from '@/i18n/locales/en.json';
import type { Plan } from '@/types/api';

// PlanWeather snapshots have a fixed English label, optional integer °C and a condition.
// Keep unknown formats intact so older saved plans and future API data remain readable.
const { atPlanning, stale, unavailable, ...descriptions } = en.weather;
const conditions = new Map(Object.entries(descriptions).map(([key, text]) => [text, key]));
export function weatherText(summary: Plan['weatherSummary'], i18n = getI18n()) {
  if (typeof summary !== 'string' || !summary.trim() || summary === unavailable)
    return i18n.t('weather.unavailable');
  const parts = summary.split(' · ');
  const [label, condition] = [parts[0], parts[parts.length - 1]];
  const key = conditions.get(condition);
  if (!key || (label !== atPlanning && label !== stale)) return summary;
  if (parts.length !== 2 && !(parts.length === 3 && /^-?\d+°C$/.test(parts[1]))) return summary;
  parts[0] = i18n.t(label === stale ? 'weather.stale' : 'weather.atPlanning');
  parts[parts.length - 1] = i18n.t('weather.' + key);
  return parts.join(' · ');
}

export function WeatherLine({ plan }: { plan: Plan }) {
  const i18n = useI18n();
  return (
    <ThemedText type="smallBold" themeColor="accent">
      {weatherText(plan.weatherSummary, i18n)}
    </ThemedText>
  );
}
