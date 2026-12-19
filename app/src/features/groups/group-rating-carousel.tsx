import { useI18n } from '@/i18n';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Spacing } from '@/constants/theme';
import { GroupRatingSummary } from '@/features/groups/group-rating-summary';
import { formatNightDate } from '@/features/plans/format';
import { useTheme } from '@/hooks/use-theme';
import type { GroupPlanRound, Plan } from '@/types/api';

type GroupRatingCarouselProps = {
  /** The group's past nights, the most recent first. */
  nights: { round: GroupPlanRound; plan: Plan }[];
  accessToken: string;
  groupId: string;
  memberCount: number;
  onOutdated: () => Promise<void>;
};

/**
 * How the group liked its nights, one night at a time (#417): the most recent first, and the arrows go to older
 * and newer ones.
 */
export function GroupRatingCarousel({
  nights,
  accessToken,
  groupId,
  memberCount,
  onOutdated,
}: GroupRatingCarouselProps) {
  const i18n = useI18n();
  // By round, so a night that is added or taken away on a refresh doesn't move the one being looked at
  const [shownId, setShownId] = useState<string>();
  const found = nights.findIndex(({ round }) => round.id === shownId);
  const index = found === -1 ? 0 : found;
  const night = nights[index];
  if (!night) return null;
  const { round, plan } = night;
  const show = (at: number) => setShownId(nights[at]?.round.id);

  return (
    <View style={styles.container}>
      <GroupRatingSummary
        key={round.id}
        heading={`${plan.title} · ${formatNightDate(plan.items[0]!.startTime)}`}
        accessToken={accessToken}
        groupId={groupId}
        roundId={round.id}
        planId={plan.id}
        memberCount={memberCount}
        onOutdated={onOutdated}
      />
      {nights.length > 1 && (
        <View style={styles.arrows}>
          <Arrow
            icon="chevron-back"
            label={i18n.t('ratings.newer')}
            disabled={index === 0}
            onPress={() => show(index - 1)}
          />
          <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
            {i18n.t('ratings.night', { index: index + 1, total: nights.length })}
          </ThemedText>
          <Arrow
            icon="chevron-forward"
            label={i18n.t('ratings.older')}
            disabled={index === nights.length - 1}
            onPress={() => show(index + 1)}
          />
        </View>
      )}
    </View>
  );
}

type ArrowProps = {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  disabled: boolean;
  onPress: () => void;
};

function Arrow({ icon, label, disabled, onPress }: ArrowProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={Spacing.one}
      onPress={onPress}
      style={({ pressed }) => [
        styles.arrow,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}>
      <Icon name={icon} size={22} color="tint" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  arrows: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  arrow: {
    alignItems: 'center',
    borderRadius: MinTapTarget / 2,
    borderWidth: 1,
    height: MinTapTarget,
    justifyContent: 'center',
    width: MinTapTarget,
  },
  disabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.7,
  },
});
