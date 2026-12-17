import { ThemedText } from '@/components/themed-text';
import type { Plan } from '@/types/api';

export function WeatherLine({ plan }: { plan: Plan }) {
  const summary = plan.weatherSummary;
  return (
    <ThemedText type="smallBold" themeColor="accent">
      {typeof summary === 'string' && summary.trim() ? summary : 'Weather forecast unavailable'}
    </ThemedText>
  );
}
