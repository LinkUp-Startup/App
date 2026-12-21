import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { nightProgress, type NightMoment } from '@/features/tonight/night';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import type { Plan } from '@/types/api';

type Props = { plan: Plan; moment: NightMoment; now: Date };

/**
 * A bar across the night with one numbered dot per stop (#414): the stops behind you are filled, the one you are at or
 * heading to has a ring, and the bar fills as the night goes on. For a screen reader it is one sentence: a bar and
 * some dots say nothing on their own.
 */
export function NightProgress({ plan, moment, now }: Props) {
  const i18n = useI18n();
  const theme = useTheme();
  if (moment.phase === 'over') return null;

  const total = plan.items.length;
  const active = moment.phase === 'at' ? moment.current.index : moment.next.index;
  const fraction = nightProgress(plan, now);
  const label =
    moment.phase === 'before'
      ? i18n.t('tonight.progressBefore', { total })
      : i18n.t(moment.phase === 'at' ? 'tonight.progressAt' : 'tonight.progressBetween', {
          number: active + 1,
          total,
        });

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      testID="night-progress">
      <View style={[styles.track, { backgroundColor: theme.inputFill }]}>
        <View
          testID="night-progress-fill"
          style={[styles.fill, { backgroundColor: theme.tint, width: `${fraction * 100}%` }]}
        />
      </View>
      <View style={styles.dots}>
        {plan.items.map((item, index) => {
          const done = index < active;
          const here = index === active;
          return (
            <View
              key={`${item.venue.id}-${item.startTime}`}
              testID={`night-progress-dot-${index}`}
              style={[
                styles.dot,
                {
                  backgroundColor: done ? theme.tint : theme.inputFill,
                  borderColor: done || here ? theme.tint : theme.border,
                },
              ]}>
              <ThemedText
                type="label"
                style={{ color: done ? theme.onTint : here ? theme.tint : theme.textSecondary }}>
                {index + 1}
              </ThemedText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: Radius.full, height: 8, overflow: 'hidden' },
  fill: { borderRadius: Radius.full, height: 8 },
  // Equal space around equal dots puts each one in the middle of its part of the bar.
  dots: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: Spacing.two,
  },
  dot: {
    alignItems: 'center',
    borderRadius: Radius.full,
    borderWidth: 2,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
});
