import { router } from 'expo-router';
import { useState } from 'react';

import { ApiStatus } from '@/components/api-status';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/features/auth/auth-context';
import { PlanForm } from '@/features/preferences/plan-form';
import { RateLastNightCard } from '@/features/ratings/rate-last-night-card';
import { useI18n } from '@/i18n';

export default function PreferencesScreen() {
  const i18n = useI18n();
  const { status, user, accessToken } = useAuth();
  const [planNumber, setPlanNumber] = useState(0);
  if (status === 'loading')
    return (
      <Screen>
        <ThemedText>{i18n.t('common.loadingSession')}</ThemedText>
      </Screen>
    );
  return (
    <PlanForm
      key={`${user?.id ?? 'guest'}:${planNumber}`}
      accessToken={accessToken}
      title={i18n.t('planner.title')}
      intro={i18n.t('planner.intro')}
      submitLabel={i18n.t('planner.generate')}
      banner={<RateLastNightCard />}
      onSubmit={(preferences) =>
        // The results screen sends the request, so it can show loading and errors.
        router.push({ pathname: '/plans', params: { preferences: JSON.stringify(preferences) } })
      }>
      <Button
        title={i18n.t('planner.startNew')}
        variant="secondary"
        onPress={() => setPlanNumber((value) => value + 1)}
      />
      {__DEV__ && <ApiStatus />}
    </PlanForm>
  );
}
