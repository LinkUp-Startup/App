import { useI18n } from '@/i18n';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import { answerPlan, getGroupAnswers } from '@/api/groups';
import { Button } from '@/components/button';
import { ErrorNote } from '@/components/error-note';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { describeGroupError } from '@/features/groups/errors';
import { GroupRefreshIntervalMs } from '@/features/groups/use-group';
import type { GroupAnswers } from '@/types/api';

type WhosComingProps = {
  accessToken: string;
  groupId: string;
  roundId: string;
  /** The plan the group chose: answers about another plan are not shown. */
  planId: string;
  /** How many members the group has; a change loads the answers again. */
  memberCount: number;
  myUserId: string | undefined;
  /** The group has another chosen plan now, or none: loads the group again. */
  onOutdated: () => Promise<void>;
};

/**
 * Under the plan the group chose: say whether you are going, and see who is (#358). Refreshed like the group itself,
 * so the answers of other members appear on their own.
 */
export function WhosComing({
  accessToken,
  groupId,
  roundId,
  planId,
  memberCount,
  myUserId,
  onOutdated,
}: WhosComingProps) {
  const i18n = useI18n();
  const [answers, setAnswers] = useState<GroupAnswers>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  // Goes up when an answer is sent and when it is stored. A refresh that started before that is out of date and is
  // dropped, so it can't put the earlier answer back.
  const version = useRef(0);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const started = version.current;
      try {
        const latest = await getGroupAnswers(accessToken, groupId, roundId, signal);
        if (signal?.aborted || version.current !== started) return;
        setAnswers(latest);
        setLoadFailed(false);
      } catch (caught) {
        if (signal?.aborted) return;
        // Answers that are already shown stay; the next refresh tries again
        console.warn('Could not load who is coming', caught);
        setLoadFailed(true);
      }
    },
    [accessToken, groupId, roundId],
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      // Not awaited on purpose: load handles its own failures
      void load(controller.signal);
      const timer = setInterval(() => load(controller.signal), GroupRefreshIntervalMs);
      return () => {
        clearInterval(timer);
        controller.abort();
      };
      // planId and memberCount: the answers are different once the chosen plan or the members change
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, planId, memberCount]),
  );

  async function answer(going: boolean) {
    version.current += 1;
    setSaving(true);
    setSaveError(undefined);
    try {
      const latest = await answerPlan(accessToken, groupId, roundId, going);
      version.current += 1;
      setAnswers(latest);
    } catch (caught) {
      setSaveError(describeGroupError(caught));
      // The group has no chosen plan any more: show how it stands now, the plans included
      if (caught instanceof ApiError && caught.status === 409) {
        await Promise.all([load(), onOutdated()]);
      }
    } finally {
      setSaving(false);
    }
  }

  // The chosen plan just changed and the answers about the new one are not here yet
  const current = answers?.chosenPlanId === planId ? answers : undefined;

  return (
    <View style={styles.container}>
      <ThemedText type="smallBold" accessibilityRole="header">
        {i18n.t('attendance.title')}
      </ThemedText>
      {saveError && <ErrorNote>{saveError}</ErrorNote>}
      {current ? (
        <>
          <Answers answers={current} myUserId={myUserId} />
          <View style={styles.buttons}>
            <AnswerButton
              title={i18n.t('attendance.yes')}
              selected={current.myAnswer === true}
              disabled={saving}
              onPress={() => answer(true)}
            />
            <AnswerButton
              title={i18n.t('attendance.no')}
              selected={current.myAnswer === false}
              disabled={saving}
              onPress={() => answer(false)}
            />
          </View>
        </>
      ) : loadFailed ? (
        <>
          <ErrorNote>{i18n.t('attendance.failed')}</ErrorNote>
          <Button title={i18n.t('common.retry')} variant="secondary" onPress={() => load()} />
        </>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          {i18n.t('common.loading')}
        </ThemedText>
      )}
    </View>
  );
}

/** "2 of 4 going", then the names per answer. An answer nobody gave is left out. */
function Answers({ answers, myUserId }: { answers: GroupAnswers; myUserId: string | undefined }) {
  const i18n = useI18n();
  const names = (going: boolean | null) =>
    answers.members
      .filter((member) => member.going === going)
      .map((member) =>
        member.userId === myUserId
          ? i18n.t('groups.you', { name: member.displayName })
          : member.displayName,
      )
      .join(', ');
  const lines = [
    { label: i18n.t('attendance.going'), names: names(true) },
    { label: i18n.t('attendance.absent'), names: names(false) },
    { label: i18n.t('attendance.pending'), names: names(null) },
  ].filter((line) => line.names !== '');

  return (
    // Read out when someone's answer changes
    <View accessibilityLiveRegion="polite" style={styles.answers}>
      <ThemedText type="small">
        {i18n.t('attendance.count', { going: answers.goingCount, total: answers.members.length })}
      </ThemedText>
      {lines.map((line) => (
        <ThemedText key={line.label} type="small" themeColor="textSecondary">
          {`${line.label}: ${line.names}`}
        </ThemedText>
      ))}
    </View>
  );
}

type AnswerButtonProps = {
  title: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
};

/** Filled with a check mark when it is your answer. Pressing your own answer again does nothing. */
function AnswerButton({ title, selected, disabled, onPress }: AnswerButtonProps) {
  return (
    <Button
      title={title}
      variant={selected ? 'primary' : 'secondary'}
      icon={selected ? 'checkmark' : undefined}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      style={styles.button}
      onPress={selected ? undefined : onPress}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  answers: {
    gap: Spacing.one,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  button: {
    flexGrow: 1,
  },
});
