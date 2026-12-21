import { useI18n } from '@/i18n';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import type { PlanTweak } from '@/api/plans';
import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type TweakKind = NonNullable<PlanTweak['tweak']>;

/**
 * The change tokens of an account each month (#449): 1 for a free account, 15 for a premium one. Mirrors
 * ChangeTokens on the server, which spends them and refuses a change when none are left. A guest has no account to keep
 * tokens: the one free change per set of plans is counted here and the server only checks that count.
 */
export const FreeChangeTokens = 1;
export const PremiumChangeTokens = 15;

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
export function TweakButtons({
  onTweak,
  tokensLeft,
}: {
  onTweak: (tweak: TweakKind) => void;
  /** The changes the person can still make, shown under the buttons (#450). */
  tokensLeft: number;
}) {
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
      <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
        {i18n.t('results.tweak.left', { count: tokensLeft })}
      </ThemedText>
    </View>
  );
}

/**
 * In place of the buttons when no change is left (#450): a free account or a guest is offered premium, a premium
 * account is told its tokens come back next month.
 */
export function TweakLimitNote({ isPremium }: { isPremium: boolean }) {
  const i18n = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      <ThemedText type="small" themeColor="textSecondary">
        {i18n.t('results.tweak.left', { count: 0 })}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {isPremium
          ? i18n.t('results.tweak.usedUp')
          : i18n.t('results.tweak.limit', { count: PremiumChangeTokens })}
      </ThemedText>
      {!isPremium && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={i18n.t('common.upgrade')}
          onPress={() => router.navigate('/account')}
          // A line of small text: more room above and below makes the touch area 48px.
          hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}>
          <ThemedText type="small" style={{ color: theme.highlight }}>
            {i18n.t('common.upgrade')}
          </ThemedText>
        </Pressable>
      )}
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
