import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type CountBadgeProps = {
  count: number;
  /** What the number counts, for a screen reader: "3 plans". Without it the number is read on its own. */
  label?: string;
  /** For a badge on a filled (tint) background: the colours swap, so it stays visible. */
  inverted?: boolean;
};

/** A number in a round bubble, as next to the My plans title and on its tabs. */
export function CountBadge({ count, label, inverted = false }: CountBadgeProps) {
  const theme = useTheme();

  return (
    <View
      accessible={label ? true : undefined}
      accessibilityLabel={label}
      style={[styles.badge, { backgroundColor: inverted ? theme.onTint : theme.tint }]}>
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
    justifyContent: 'center',
    minHeight: 24,
    minWidth: 24,
    paddingHorizontal: Spacing.two,
  },
});
