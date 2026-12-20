import { useI18n } from '@/i18n';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useTheme } from '@/hooks/use-theme';

/** Ads show to guests and free accounts; premium removes them. */
export function useShowsAds(): boolean {
  return !useAuth().user?.isPremium;
}

type AdBoxProps = {
  /** Tall fills the wait while plans are generated; the default sits between plans. */
  size?: 'default' | 'tall';
};

/**
 * Where an ad would go. LinkUp shows no real ads: this marks the space for the cost and income plan, and offers
 * premium to remove it.
 */
export function AdBox({ size = 'default' }: AdBoxProps) {
  const i18n = useI18n();
  const theme = useTheme();
  const { user } = useAuth();
  if (!useShowsAds()) return null;

  return (
    <View
      style={[
        styles.box,
        size === 'tall' && styles.tall,
        { borderColor: theme.border, backgroundColor: theme.inputFill },
      ]}>
      {/* Only the two lines are one element. The box itself is not, or the link inside would be unreachable. */}
      <View accessible accessibilityLabel={i18n.t('ads.adHint')} style={styles.text}>
        <ThemedText type="label" themeColor="textSecondary" style={styles.tag}>
          {i18n.t('ads.ad')}
        </ThemedText>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {i18n.t('ads.ads')}
        </ThemedText>
      </View>
      {user ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={i18n.t('ads.removeAds')}
          onPress={() => router.navigate('/account')}
          hitSlop={8}>
          <ThemedText type="small" style={{ color: theme.highlight }}>
            {i18n.t('ads.removeAds')}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    borderRadius: Radius.md,
    borderStyle: 'dashed',
    borderWidth: 1.5,
    gap: Spacing.one,
    justifyContent: 'center',
    minHeight: 88,
    padding: Spacing.three,
  },
  tall: {
    minHeight: 200,
  },
  text: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  tag: {
    letterSpacing: 1,
  },
});
