import { useI18n } from '@/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { TonightView } from '@/features/tonight/tonight-view';
import { useNow } from '@/features/tonight/use-now';
import { getSavedPlan, type SavedPlan } from '@/storage/saved-plans';

/**
 * Tonight mode (#228): on the night itself, where you should be now, what's next and how long until then.
 * Reads the plan saved on the phone, so it keeps working without a connection.
 */
export default function TonightScreen() {
  const i18n = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  // undefined while loading, null when the plan isn't saved (anymore).
  const [plan, setPlan] = useState<SavedPlan | null>();
  const now = useNow();

  useEffect(() => {
    getSavedPlan(id)
      .then((found) => setPlan(found ?? null))
      .catch((error: unknown) => {
        console.warn('Could not load saved plan', error);
        setPlan(null);
      });
  }, [id]);

  if (plan === undefined) return <Screen edges={['bottom']}>{null}</Screen>;
  if (plan === null)
    return (
      <Screen edges={['bottom']}>
        <ThemedText themeColor="textSecondary">{i18n.t('savedPlan.gone')}</ThemedText>
        <Button
          title={i18n.t('navigation.back')}
          variant="secondary"
          onPress={() => router.back()}
        />
      </Screen>
    );

  return (
    <Screen edges={['bottom']}>
      <TonightView plan={plan} now={now} />
    </Screen>
  );
}
