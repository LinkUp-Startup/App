import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Config } from '@/config';
import { Radius } from '@/constants/theme';
import { ActivityIcons } from '@/features/plans/generating-night';
import { useI18n } from '@/i18n';
import { useTheme } from '@/hooks/use-theme';
import type { Activity } from '@/types/api';

type Props = {
  venueId: number | string;
  name: string;
  category: Activity;
  /** A small square for lists, or the wide picture at the top of the details (#412). */
  size: 'thumbnail' | 'banner';
};

/** Where the API sends the photo of a venue. It redirects to the picture, so it works as an image source. */
export function venuePhotoUrl(venueId: number | string) {
  return `${Config.apiUrl}/api/venues/${encodeURIComponent(String(venueId))}/photo`;
}

/**
 * The photo of a venue (#412). Until the picture is there, and for venues with no photo, a box with the icon of the
 * activity takes its place, so the layout never jumps. The picture is described by the venue's name; the box is
 * decoration and stays silent for a screen reader.
 */
export function VenuePhoto({ venueId, name, category, size }: Props) {
  const i18n = useI18n();
  const theme = useTheme();
  // The API answers 404 for a venue with no photo and 503 when Google can't be reached: both show the placeholder.
  const [failedFor, setFailedFor] = useState<number | string | null>(null);
  const failed = failedFor === venueId;

  return (
    <View
      style={[styles.box, size === 'thumbnail' ? styles.thumbnail : styles.banner]}
      testID={`venue-photo-${size}`}>
      <View
        style={[styles.placeholder, { backgroundColor: theme.inputFill }]}
        testID="venue-photo-placeholder">
        <Icon
          name={ActivityIcons[category]}
          size={size === 'thumbnail' ? 24 : 40}
          color="textSecondary"
        />
      </View>
      {!failed && (
        <Image
          testID="venue-photo-image"
          source={{ uri: venuePhotoUrl(venueId) }}
          alt={i18n.t('venue.photoAlt', { name })}
          contentFit="cover"
          transition={200}
          recyclingKey={String(venueId)}
          onError={() => setFailedFor(venueId)}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  thumbnail: { height: 64, width: 64 },
  banner: { aspectRatio: 16 / 9, width: '100%' },
  placeholder: {
    alignItems: 'center',
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
  },
});
