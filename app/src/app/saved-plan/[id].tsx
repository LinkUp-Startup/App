import { useI18n } from '@/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useMoney } from '@/features/currency/money-context';
import { addPlanToCalendar } from '@/features/plans/add-to-calendar';
import { formatNightDate } from '@/features/plans/format';
import { PlanCard } from '@/features/plans/plan-card';
import { removePlanFor, savePlanFor } from '@/features/plans/saved-plans-sync';
import { getShareLink, openShareSheet, stopSharing } from '@/features/plans/share-plan';
import { ShareSheet } from '@/features/plans/share-sheet';
import { SwapStopSheet } from '@/features/plans/swap-stop';
import { isTonight } from '@/features/tonight/night';
import { ReminderSwitch } from '@/features/tonight/reminder-switch';
import { remindersOn, turnOffReminders, turnOnReminders } from '@/features/tonight/reminders';
import { useNow } from '@/features/tonight/use-now';
import { useTheme } from '@/hooks/use-theme';
import { getSavedPlan, type SavedPlan } from '@/storage/saved-plans';
import type { Plan } from '@/types/api';

/**
 * One saved plan, opened from My plans. Opens offline; deleting it also needs the account when signed in.
 * Sharing (#154) needs an account, because the link points at the plan on the server; so does sending it to a
 * friend (#207). Both start from the share popup.
 */
export default function SavedPlanScreen() {
  const i18n = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  // undefined while loading, null when the plan isn't saved (anymore).
  const [plan, setPlan] = useState<SavedPlan | null>();
  const { accessToken } = useAuth();
  const { format } = useMoney();
  const theme = useTheme();
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareFailed, setShareFailed] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [addingToCalendar, setAddingToCalendar] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);
  const now = useNow(60_000);
  const [swapIndex, setSwapIndex] = useState<number | null>(null);
  const [swapMessage, setSwapMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const reload = () =>
    getSavedPlan(id)
      .then((found) => setPlan(found ?? null))
      .catch((error: unknown) => console.warn('Could not reload saved plan', error));

  useEffect(() => {
    getSavedPlan(id)
      .then((found) => setPlan(found ?? null))
      .catch((error: unknown) => {
        console.warn('Could not load saved plan', error);
        setPlan(null);
      });
  }, [id]);

  function share() {
    if (!accessToken) {
      Alert.alert(i18n.t('savedPlan.login'), i18n.t('savedPlan.hint'), [
        { text: i18n.t('common.cancel'), style: 'cancel' },
        { text: i18n.t('account.login'), onPress: () => router.push('/login') },
      ]);
      return;
    }
    setShareFailed(null);
    setSheetOpen(true);
  }

  function shareLink(saved: SavedPlan, token: string) {
    setShareFailed(null);
    setSharing(true);
    getShareLink(saved, token)
      .then(async (url) => {
        await reload();
        await openShareSheet(saved, url);
      })
      .catch((error: unknown) => {
        console.warn('Could not share plan', error);
        setShareFailed(i18n.t('savedPlan.failed'));
      })
      .finally(() => setSharing(false));
  }

  function addToCalendar(saved: SavedPlan) {
    setCalendarMessage(null);
    setAddingToCalendar(true);
    addPlanToCalendar(saved, format)
      .then((result) => {
        if (result.status === 'added')
          setCalendarMessage(i18n.t('savedPlan.calendar', { count: result.count }));
        else if (result.status === 'no-calendar')
          setCalendarMessage(i18n.t('savedPlan.noCalendar'));
        else
          Alert.alert(i18n.t('savedPlan.access'), i18n.t('savedPlan.permission'), [
            { text: i18n.t('common.cancel'), style: 'cancel' },
            { text: i18n.t('savedPlan.settings'), onPress: () => void Linking.openSettings() },
          ]);
      })
      .catch((error: unknown) => {
        console.warn('Could not add plan to calendar', error);
        setCalendarMessage(i18n.t('savedPlan.calendarFailed'));
      })
      .finally(() => setAddingToCalendar(false));
  }

  /** Keeps the swapped plan where the plan was saved, and moves its reminders to the new times. */
  function chooseSwap(saved: SavedPlan, option: Plan) {
    const index = swapIndex;
    setSwapIndex(null);
    setSwapMessage(null);
    savePlanFor(option, accessToken)
      .then(async () => {
        if (await remindersOn(option.id)) await turnOnReminders(option);
        await reload();
        const name = index === null ? undefined : option.items[index]?.venue.name;
        setSwapMessage({
          text: name ? i18n.t('savedPlan.swapped', { venue: name }) : i18n.t('savedPlan.changed'),
          failed: false,
        });
      })
      .catch((error: unknown) => {
        console.warn('Could not save the swapped plan', error);
        setSwapMessage({
          text: i18n.t('savedPlan.swapFailed', { venue: saved.title }),
          failed: true,
        });
      });
  }

  function confirmStopSharing(saved: SavedPlan) {
    if (!accessToken) return;
    Alert.alert(i18n.t('savedPlan.stopQuestion'), i18n.t('savedPlan.warning'), [
      { text: i18n.t('common.cancel'), style: 'cancel' },
      {
        text: i18n.t('savedPlan.stop'),
        style: 'destructive',
        onPress: () => {
          setShareFailed(null);
          stopSharing(saved.id, accessToken)
            .then(reload)
            .catch((error: unknown) => {
              console.warn('Could not stop sharing plan', error);
              setShareFailed(i18n.t('savedPlan.stopFailed'));
            });
        },
      },
    ]);
  }

  function confirmDelete(saved: SavedPlan) {
    const where = accessToken ? i18n.t('savedPlan.both') : i18n.t('savedPlan.device');
    Alert.alert(
      i18n.t('savedPlan.deleteQuestion'),
      i18n.t('savedPlan.deleteHint', { title: saved.title, location: where }),
      [
        { text: i18n.t('common.cancel'), style: 'cancel' },
        {
          text: i18n.t('savedPlan.delete'),
          style: 'destructive',
          onPress: () => {
            setDeleteFailed(false);
            removePlanFor(saved.id, accessToken)
              .then(() => {
                // The reminders of a deleted plan would point at nothing.
                turnOffReminders(saved.id).catch((error: unknown) =>
                  console.warn('Could not cancel reminders', error),
                );
                router.back();
              })
              .catch((error: unknown) => {
                console.warn('Could not delete saved plan', error);
                setDeleteFailed(true);
              });
          },
        },
      ],
    );
  }

  if (plan === undefined) return <Screen edges={['bottom']}>{null}</Screen>;

  if (plan === null) {
    return (
      <Screen edges={['bottom']}>
        <ThemedText themeColor="textSecondary">{i18n.t('savedPlan.gone')}</ThemedText>
        <Button
          title={i18n.t('savedPlan.back')}
          variant="secondary"
          onPress={() => router.back()}
        />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']} gap={Spacing.four}>
      <View style={[styles.savedPill, { backgroundColor: theme.inputFill }]}>
        <Icon name="bookmark" size={14} color="tint" />
        <ThemedText type="label" themeColor="textSecondary">
          {i18n.t('savedPlan.date', { date: formatNightDate(plan.savedAt) })}
        </ThemedText>
      </View>
      <PlanCard
        plan={plan}
        onSwapStop={setSwapIndex}
        footer={
          <>
            {isTonight(plan, now) && (
              <Button
                title={i18n.t('savedPlan.tonight')}
                onPress={() => router.push({ pathname: '/tonight/[id]', params: { id: plan.id } })}
              />
            )}
            <Button
              title={sharing ? i18n.t('savedPlan.getting') : i18n.t('savedPlan.share')}
              icon="share-outline"
              disabled={sharing}
              onPress={share}
            />
            {plan.shareUrl && accessToken && (
              <>
                <View
                  style={[
                    styles.sharedNote,
                    { backgroundColor: theme.inputFill, borderColor: theme.border },
                  ]}>
                  <Icon name="link-outline" size={18} color="accent" />
                  <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
                    {i18n.t('savedPlan.public')}
                  </ThemedText>
                </View>
                <Button
                  title={i18n.t('savedPlan.stop')}
                  icon="close-circle-outline"
                  variant="secondary"
                  onPress={() => confirmStopSharing(plan)}
                />
              </>
            )}
            {shareFailed && (
              <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
                {shareFailed}
              </ThemedText>
            )}
            <ReminderSwitch plan={plan} now={now} />
            <Button
              title={addingToCalendar ? i18n.t('savedPlan.adding') : i18n.t('savedPlan.add')}
              icon="calendar-outline"
              variant="secondary"
              disabled={addingToCalendar}
              onPress={() => addToCalendar(plan)}
            />
            {calendarMessage && (
              <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
                {calendarMessage}
              </ThemedText>
            )}
            {swapMessage && (
              <ThemedText
                type="small"
                themeColor={swapMessage.failed ? 'danger' : 'textSecondary'}
                accessibilityLiveRegion="polite">
                {swapMessage.text}
              </ThemedText>
            )}
            <Button
              title={i18n.t('savedPlan.deletePlan')}
              icon="trash-outline"
              variant="secondary"
              destructive
              onPress={() => confirmDelete(plan)}
            />
            {deleteFailed && (
              <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
                {i18n.t('savedPlan.deleteFailed')}
              </ThemedText>
            )}
          </>
        }
      />
      {accessToken && (
        <ShareSheet
          key={sheetOpen ? 'share-open' : 'share-closed'}
          plan={plan}
          accessToken={accessToken}
          visible={sheetOpen}
          onShareLink={() => shareLink(plan, accessToken)}
          onClose={() => setSheetOpen(false)}
        />
      )}
      <SwapStopSheet
        key={swapIndex ?? 'closed'}
        plan={plan}
        stopIndex={swapIndex}
        onChoose={(option) => chooseSwap(plan, option)}
        onClose={() => setSwapIndex(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  savedPill: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    flexDirection: 'row',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  sharedNote: {
    alignItems: 'center',
    borderRadius: Radius.default,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  flex: {
    flex: 1,
  },
});
