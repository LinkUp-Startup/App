import { translate, useI18n } from '@/i18n';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Venue } from '@/types/api';

/** For compact routes and controls that supply their own screen-reader description. */
export function venueLabel(venue: Venue) {
  return venue.isPromoted === true
    ? translate('venue.sponsoredName', { name: venue.name })
    : venue.name;
}

export function SponsoredLabel({ venue }: { venue: Venue }) {
  const i18n = useI18n();
  const theme = useTheme();
  if (venue.isPromoted !== true) return null;

  return (
    <View style={[styles.badge, { backgroundColor: theme.inputFill, borderColor: theme.border }]}>
      <ThemedText type="label">{i18n.t('venue.sponsored')}</ThemedText>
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
