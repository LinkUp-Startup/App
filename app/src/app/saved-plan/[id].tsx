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
 * One saved plan, opened from the Saved tab. Opens offline; deleting it also needs the account when signed in.
 * Sharing (#154) needs an account, because the link points at the plan on the server; so does sending it to a
 * friend (#207). Both start from the share popup.
 */
export default function SavedPlanScreen() {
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
      Alert.alert(
        'Log in to share',
        'Sharing sends your plan to a friend or opens it on the LinkUp website, so the plan needs to be in your account. Your saved plans move to your account when you log in.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Log in', onPress: () => router.push('/login') },
        ],
      );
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
        setShareFailed("Couldn't create a share link. Check your connection and try again.");
      })
      .finally(() => setSharing(false));
  }

  function addToCalendar(saved: SavedPlan) {
    setCalendarMessage(null);
    setAddingToCalendar(true);
    addPlanToCalendar(saved, format)
      .then((result) => {
        if (result.status === 'added')
          setCalendarMessage(
            `Added ${result.count} ${result.count === 1 ? 'event' : 'events'} to your calendar.`,
          );
        else if (result.status === 'no-calendar')
          setCalendarMessage('No calendar on this phone can take new events.');
        else
          Alert.alert(
            'Calendar access is off',
            'To add plans to your calendar, allow LinkUp to use your calendar in Settings.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => void Linking.openSettings() },
            ],
          );
      })
      .catch((error: unknown) => {
        console.warn('Could not add plan to calendar', error);
        setCalendarMessage("Couldn't add the plan to your calendar. Try again.");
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
        setSwapMessage({ text: name ? `Swapped to ${name}.` : 'Stop swapped.', failed: false });
      })
      .catch((error: unknown) => {
        console.warn('Could not save the swapped plan', error);
        setSwapMessage({
          text: `Couldn't save the change to "${saved.title}". Try again.`,
          failed: true,
        });
      });
  }

  function confirmStopSharing(saved: SavedPlan) {
    if (!accessToken) return;
    Alert.alert('Stop sharing this plan?', 'The link stops working for everyone who has it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop sharing',
        style: 'destructive',
        onPress: () => {
          setShareFailed(null);
          stopSharing(saved.id, accessToken)
            .then(reload)
            .catch((error: unknown) => {
              console.warn('Could not stop sharing plan', error);
              setShareFailed("Couldn't stop sharing. Check your connection and try again.");
            });
        },
      },
    ]);
  }

  function confirmDelete(saved: SavedPlan) {
    const where = accessToken ? 'your account and this device' : 'this device';
    Alert.alert('Delete this plan?', `"${saved.title}" will be removed from ${where}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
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
    ]);
  }

  if (plan === undefined) return <Screen edges={['bottom']}>{null}</Screen>;

  if (plan === null) {
    return (
      <Screen edges={['bottom']}>
        <ThemedText themeColor="textSecondary">This plan is no longer saved.</ThemedText>
        <Button title="Back to saved plans" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']} gap={Spacing.four}>
      <View style={[styles.savedPill, { backgroundColor: theme.inputFill }]}>
        <Icon name="bookmark" size={14} color="tint" />
        <ThemedText type="label" themeColor="textSecondary">
          Saved on {formatNightDate(plan.savedAt)}
        </ThemedText>
      </View>
      <PlanCard
        plan={plan}
        onSwapStop={setSwapIndex}
        footer={
          <>
            {isTonight(plan, now) && (
              <Button
                title="Open Tonight mode"
                onPress={() => router.push({ pathname: '/tonight/[id]', params: { id: plan.id } })}
              />
            )}
            <Button
              title={sharing ? 'Getting link…' : 'Share plan'}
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
                    Shared: anyone with the link can see this plan.
                  </ThemedText>
                </View>
                <Button
                  title="Stop sharing"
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
              title={addingToCalendar ? 'Adding to calendar…' : 'Add to calendar'}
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
              title="Delete plan"
              icon="trash-outline"
              variant="secondary"
              destructive
              onPress={() => confirmDelete(plan)}
            />
            {deleteFailed && (
              <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
                Couldn&apos;t delete this plan. Check your connection and try again.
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
