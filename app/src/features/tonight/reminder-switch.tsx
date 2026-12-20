import { useI18n } from '@/i18n';
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { nightMoment } from '@/features/tonight/night';
import {
  LEAD_MINUTES,
  remindersOn,
  turnOffReminders,
  turnOnReminders,
} from '@/features/tonight/reminders';
import type { Plan } from '@/types/api';

/** "Remind me before each stop", for a plan that isn't over yet. */
export function ReminderSwitch({ plan, now }: { plan: Plan; now: Date }) {
  const i18n = useI18n();
  const [on, setOn] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    remindersOn(plan.id)
      .then(setOn)
      .catch((error: unknown) => {
        console.warn('Could not read reminders', error);
        setOn(false);
      });
  }, [plan.id]);

  // Reminders are notifications on the phone, so the browser does not offer them.
  if (Platform.OS === 'web' || nightMoment(plan, now).phase === 'over' || on === undefined)
    return null;

  function change(value: boolean) {
    setMessage(null);
    setBusy(true);
    const done = value
      ? turnOnReminders(plan).then((result) => {
          if (result === 'on') {
            setOn(true);
            setMessage(i18n.t('tonight.reminder', { value: LEAD_MINUTES }));
          } else if (result === 'nothing-left') {
            setMessage(i18n.t('tonight.started'));
          } else {
            Alert.alert(i18n.t('tonight.disabled'), i18n.t('tonight.permission'), [
              { text: i18n.t('common.cancel'), style: 'cancel' },
              { text: i18n.t('savedPlan.settings'), onPress: () => void Linking.openSettings() },
            ]);
          }
        })
      : turnOffReminders(plan.id).then(() => setOn(false));
    done
      .catch((error: unknown) => {
        console.warn('Could not change reminders', error);
        setMessage(i18n.t('tonight.failed'));
      })
      .finally(() => setBusy(false));
  }

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {/* The switch below has the same name; hidden here so a reader does not say it twice. */}
        <ThemedText style={styles.label} accessibilityElementsHidden importantForAccessibility="no">
          {i18n.t('tonight.toggle')}
        </ThemedText>
        <Switch
          accessibilityLabel={i18n.t('tonight.toggle')}
          value={on}
          disabled={busy}
          onValueChange={change}
        />
      </View>
      {message && (
        <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
          {message}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  label: { flex: 1 },
});
