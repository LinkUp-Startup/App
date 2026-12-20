import { useI18n } from '@/i18n';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { savedPlanLimitMessage } from '@/features/plans/saved-plan-limit';
import { useTheme } from '@/hooks/use-theme';

/** Under a plan that couldn't go to a full free account (#308): why, and a way to premium. */
export function SavedPlanLimitNote() {
  const i18n = useI18n();
  const theme = useTheme();

  return (
    <View style={styles.note} accessibilityLiveRegion="polite">
      <ThemedText type="small" themeColor="textSecondary">
        {savedPlanLimitMessage()}
      </ThemedText>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={i18n.t('savedTabs.upgrade')}
        onPress={() => router.navigate('/account')}
        // A line of small text: more room above and below makes the touch area 48px.
        hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}>
        <ThemedText type="small" style={{ color: theme.highlight }}>
          {i18n.t('common.upgrade')}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    gap: Spacing.one,
  },
});
