import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Venue } from '@/types/api';

/** For compact routes and controls that supply their own screen-reader description. */
export function venueLabel(venue: Venue) {
  return venue.isPromoted === true ? `${venue.name} (Sponsored)` : venue.name;
}

export function SponsoredLabel({ venue }: { venue: Venue }) {
  const theme = useTheme();
  if (venue.isPromoted !== true) return null;

  return (
    <View style={[styles.badge, { backgroundColor: theme.inputFill, borderColor: theme.border }]}>
      <ThemedText type="label">Sponsored</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
  },
});
