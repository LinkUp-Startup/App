import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type CountBadgeProps = {
  count: number;
  /** For a badge on a filled (tint) background: the colours swap, so it stays visible. */
  inverted?: boolean;
};

/** A number in a round bubble, as next to the My plans title and on its tabs. */
export function CountBadge({ count, inverted = false }: CountBadgeProps) {
  const theme = useTheme();

  return (
    <View style={[styles.badge, { backgroundColor: inverted ? theme.onTint : theme.tint }]}>
      <ThemedText type="label" style={{ color: inverted ? theme.tint : theme.onTint }}>
        {count}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 24,
    justifyContent: 'center',
    minWidth: 24,
    paddingHorizontal: Spacing.two,
  },
});
