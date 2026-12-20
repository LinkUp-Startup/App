import { useI18n } from '@/i18n';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable } from 'react-native';

import { listGroups } from '@/api/groups';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/features/auth/auth-context';
import { describeGroupError } from '@/features/groups/errors';
import { groupSummaryLine } from '@/features/groups/format';
import { Row, Section } from '@/features/groups/group-row';
import type { GroupSummary } from '@/types/api';

/* Your groups: open one to see its members, or create a new one */
export default function GroupsScreen() {
  const i18n = useI18n();
  const { accessToken } = useAuth();
  const [groups, setGroups] = useState<GroupSummary[]>();
  const [error, setError] = useState<string>();

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!accessToken) return;
      setError(undefined);
      try {
        setGroups((await listGroups(accessToken, signal)).groups);
      } catch (caught) {
        if (!signal?.aborted) setError(describeGroupError(caught));
      }
    },
    [accessToken],
  );

  // Reload whenever the screen is shown, e.g. after creating a group
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      // Not awaited on purpose: load shows its own failures
      void load(controller.signal);
      return () => controller.abort();
    }, [load]),
  );

  if (!accessToken) {
    return (
      <Screen edges={['bottom']}>
        <ThemedText themeColor="textSecondary">{i18n.t('groups.loginPlan')}</ThemedText>
        <Button title={i18n.t('account.login')} onPress={() => router.push('/login')} />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']}>
      <Button title={i18n.t('groups.create')} onPress={() => router.push('/new-group')} />

      {error && (
        <>
          <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
          <Button title={i18n.t('common.retry')} variant="secondary" onPress={() => load()} />
        </>
      )}

      {!groups && !error && (
        <ThemedText themeColor="textSecondary">{i18n.t('common.loading')}</ThemedText>
      )}

      {groups && (
        <Section title={i18n.t('groups.yours')}>
          {groups.length === 0 ? (
            <ThemedText themeColor="textSecondary">{i18n.t('groups.none')}</ThemedText>
          ) : (
            groups.map((group) => (
              <Pressable
                key={group.id}
                accessibilityRole="button"
                accessibilityLabel={`${i18n.t('saved.open', { value: group.name })}, ${groupSummaryLine(group)}`}
                onPress={() => router.push({ pathname: '/group/[id]', params: { id: group.id } })}>
                <Row name={group.name} detail={groupSummaryLine(group)} />
              </Pressable>
            ))
          )}
        </Section>
      )}
    </Screen>
  );
}
