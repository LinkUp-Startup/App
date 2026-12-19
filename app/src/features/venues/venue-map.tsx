import { useI18n } from '@/i18n';
import { StyleSheet } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { Colors, Radius } from '@/constants/theme';
import { DarkMapStyle } from '@/features/preferences/map-style';
import { useTheme } from '@/hooks/use-theme';

type Props = { name: string; latitude: number; longitude: number };

/** A small fixed map with the venue's pin (#372). For directions, the sheet has a button that opens Maps. */
export function VenueMap({ name, latitude, longitude }: Props) {
  const i18n = useI18n();
  const theme = useTheme();
  const dark = theme === Colors.dark;

  return (
    <MapView
      testID="venue-map"
      style={styles.map}
      userInterfaceStyle={dark ? 'dark' : 'light'}
      customMapStyle={dark ? DarkMapStyle : undefined}
      initialRegion={{ latitude, longitude, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
      scrollEnabled={false}
      zoomEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      accessibilityLabel={i18n.t('venue.map', { value: name })}>
      <Marker coordinate={{ latitude, longitude }} title={name} pinColor={theme.tint} />
    </MapView>
  );
}

const styles = StyleSheet.create({
  map: { borderRadius: Radius.md, height: 160, overflow: 'hidden' },
});
