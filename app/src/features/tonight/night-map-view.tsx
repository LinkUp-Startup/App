import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { Colors, Radius } from '@/constants/theme';
import { regionAround } from '@/features/tonight/map-region';
import { DarkMapStyle } from '@/features/preferences/map-style';
import { useTheme } from '@/hooks/use-theme';
import type { GeoPoint, PlanItem } from '@/types/api';

type NightMapViewProps = {
  stops: readonly PlanItem[];
  /** The stop to point out: the one the person is at, or heads to next. */
  activeIndex: number | undefined;
  /**
   * The walking path from each stop to the next (path 0 goes from stop 0 to stop 1). A missing path is drawn as a
   * dashed straight line instead.
   */
  paths?: readonly (readonly GeoPoint[] | undefined)[];
};

const point = (item: PlanItem): GeoPoint => ({
  latitude: item.venue.latitude,
  longitude: item.venue.longitude,
});

/** The stops of the night on a map, joined in order by the way to walk, or a dashed line when that isn't known (#353). */
export function NightMapView({ stops, activeIndex, paths }: NightMapViewProps) {
  const theme = useTheme();
  const dark = theme === Colors.dark;
  const map = useRef<MapView>(null);
  const points = stops.map(point);
  const region = regionAround(points);
  // A new region object each render would move the map every time the countdown ticks: follow the stops only.
  const key = points.map((p) => `${p.latitude},${p.longitude}`).join('|');

  useEffect(() => {
    map.current?.animateToRegion(regionAround(points), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the points
  }, [key]);

  return (
    <View style={[styles.frame, { borderColor: theme.border }]}>
      <MapView
        ref={map}
        testID="night-map"
        style={styles.map}
        userInterfaceStyle={dark ? 'dark' : 'light'}
        customMapStyle={dark ? DarkMapStyle : undefined}
        initialRegion={region}
        accessibilityLabel={`Map of tonight's ${stops.length} ${stops.length === 1 ? 'stop' : 'stops'}`}>
        {stops.slice(1).map((item, index) => {
          const path = paths?.[index];
          return (
            <Polyline
              key={`leg-${stops[index].venue.id}-${item.venue.id}`}
              testID={path ? 'route-line' : 'straight-line'}
              coordinates={path ? [...path] : [point(stops[index]), point(item)]}
              strokeColor={theme.tint}
              strokeWidth={path ? 4 : 3}
              lineDashPattern={path ? undefined : [10, 8]}
            />
          );
        })}
        {stops.map((item, index) => (
          <Marker
            key={`${item.venue.id}-${item.startTime}`}
            coordinate={point(item)}
            title={`${index + 1}. ${item.venue.name}`}
            pinColor={index === activeIndex ? theme.tint : theme.accent}
          />
        ))}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: Radius.lg, borderWidth: 1, height: 220, overflow: 'hidden' },
  map: { flex: 1 },
});
