import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import { getGroupRating } from '@/api/groups';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorNote } from '@/components/error-note';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { likedPercent, ratedLine } from '@/features/groups/group-rating';
import { GroupRefreshIntervalMs } from '@/features/groups/use-group';
import type { GroupRating } from '@/types/api';

type GroupRatingSummaryProps = {
  /** What the card is about: the night's plan and date. */
  heading: string;
  accessToken: string;
  groupId: string;
  roundId: string;
  /** The plan the group chose: a rating of another plan is not shown. */
  planId: string;
  /** How many members the group has; a change loads the rating again. */
  memberCount: number;
  /** The group has another chosen plan now, or the account no longer owns it: loads the group again. */
  onOutdated: () => Promise<void>;
};

/**
 * One of the group's past nights, on the group's page for its owner: how the members rated the stops of the plan
 * the group chose (#417). Refreshed like the group itself, so new ratings appear on their own.
 */
export function GroupRatingSummary({
  heading,
  accessToken,
  groupId,
  roundId,
  planId,
  memberCount,
  onOutdated,
}: GroupRatingSummaryProps) {
  const [rating, setRating] = useState<GroupRating>();
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const latest = await getGroupRating(accessToken, groupId, roundId, signal);
        if (signal?.aborted) return;
        setRating(latest);
        setLoadFailed(false);
      } catch (caught) {
        if (signal?.aborted) return;
        // No chosen plan any more, or no longer the owner: the group shows how it stands now
        if (caught instanceof ApiError && (caught.status === 409 || caught.status === 403)) {
          await onOutdated();
          return;
        }
        // A rating that is already shown stays; the next refresh tries again
        console.warn("Could not load the group's rating", caught);
        setLoadFailed(true);
      }
    },
    [accessToken, groupId, roundId, onOutdated],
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
      // planId and memberCount: the rating is different once the chosen plan or the members change
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, planId, memberCount]),
  );

  // The chosen plan just changed and the rating of the new one is not here yet
  const current = rating?.planId === planId ? rating : undefined;

  return (
    <Card>
      <ThemedText type="smallBold" accessibilityRole="header">
        {heading}
      </ThemedText>
      {current ? (
        // Read out when new ratings come in
        <View accessibilityLiveRegion="polite" style={styles.lines}>
          {current.averageLiked === null ? (
            <ThemedText type="small" themeColor="textSecondary">
              Nobody has rated it yet. Members rate the stops from their home screen after the
              night.
            </ThemedText>
          ) : (
            <>
              <ThemedText type="small">
                {`They liked ${likedPercent(current.averageLiked)} of the stops, on average`}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {ratedLine(current)}
              </ThemedText>
            </>
          )}
        </View>
      ) : loadFailed ? (
        <>
          <ErrorNote>Couldn&apos;t load how the group rated it.</ErrorNote>
          <Button title="Try again" variant="secondary" onPress={() => load()} />
        </>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          Loading…
        </ThemedText>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  lines: {
    gap: Spacing.one,
  },
});
