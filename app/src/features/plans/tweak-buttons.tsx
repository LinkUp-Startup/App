import { useI18n } from '@/i18n';
import { Pressable, StyleSheet, View } from 'react-native';

import type { PlanTweak } from '@/api/plans';
import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type TweakKind = NonNullable<PlanTweak['tweak']>;

const Tweaks: { kind: TweakKind; icon: IconName }[] = [
  { kind: 'lessWalking', icon: 'walk-outline' },
  { kind: 'cheaper', icon: 'cash-outline' },
  { kind: 'different', icon: 'shuffle-outline' },
];

/**
 * Makes the plans again with a change, when they are not quite right (#361): less walking, cheaper or something
 * different. All three stay in view, side by side with the icon above the name, and drop to the next line when
 * larger text leaves no room.
 */
export function TweakButtons({ onTweak }: { onTweak: (tweak: TweakKind) => void }) {
  const i18n = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.container}>
      <ThemedText type="smallBold" accessibilityRole="header">
        {i18n.t('results.tweak.title')}
      </ThemedText>
      <View style={styles.row}>
        {Tweaks.map(({ kind, icon }) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={i18n.t(`results.tweak.${kind}`)}
            accessibilityHint={i18n.t('results.tweak.hint')}
            onPress={() => onTweak(kind)}
            style={({ pressed }) => [
              styles.button,
              { borderColor: theme.outline, opacity: pressed ? 0.8 : 1 },
            ]}>
            <Icon name={icon} color="highlight" />
            <ThemedText type="label" themeColor="highlight" style={styles.label}>
              {i18n.t(`results.tweak.${kind}`)}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.two },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  button: {
    alignItems: 'center',
    borderRadius: Radius.default,
    borderWidth: 2,
    flexBasis: 96,
    flexGrow: 1,
    gap: Spacing.one,
    justifyContent: 'center',
    minHeight: MinTapTarget,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  label: { textAlign: 'center' },
});
