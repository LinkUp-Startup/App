import { useI18n } from '@/i18n';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { Colors, Radius } from '@/constants/theme';
import { distanceKm } from '@/features/preferences/location';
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
  /** Where the person is. With `headingIndex`, a line is drawn from here to that stop. */
  origin?: GeoPoint;
  /** The stop the person is walking to from `origin`. */
  headingIndex?: number;
  /** The walking path from `origin` to that stop; a dashed straight line when missing. */
  originPath?: readonly GeoPoint[];
};

/** A position farther than this from the stop is left out of the map's frame, so being far away doesn't shrink it. */
const FrameWithinKm = 5;

const point = (item: PlanItem): GeoPoint => ({
  latitude: item.venue.latitude,
  longitude: item.venue.longitude,
});

/** The stops of the night on a map, joined in order by the way to walk, or a dashed line when that isn't known (#353). */
export function NightMapView({
  stops,
  activeIndex,
  paths,
  origin,
  headingIndex,
  originPath,
}: NightMapViewProps) {
  const i18n = useI18n();
  const theme = useTheme();
  const dark = theme === Colors.dark;
  const map = useRef<MapView>(null);
  const heading = headingIndex === undefined ? undefined : stops[headingIndex];
  const walkingFrom = origin && heading ? origin : undefined;
  // The person is in the frame when they are near the stops; far away they are only a dot off the map.
  const framed =
    walkingFrom && heading && distanceKm(walkingFrom, point(heading)) <= FrameWithinKm
      ? walkingFrom
      : undefined;
  const points = [...stops.map(point), ...(framed ? [framed] : [])];
  const region = regionAround(points);
  // A new region object each render would move the map every time the countdown ticks: follow the stops, and
  // whether the person is in the frame, only. (Their exact position moves a little with every reading.)
  const key = `${stops.map((item) => `${item.venue.latitude},${item.venue.longitude}`).join('|')}${framed ? '+me' : ''}`;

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
        showsUserLocation={walkingFrom !== undefined}
        accessibilityLabel={i18n.t('tonight.map', { count: stops.length })}>
        {walkingFrom && heading && (
          <Polyline
            testID={originPath ? 'origin-route-line' : 'origin-straight-line'}
            coordinates={originPath ? [...originPath] : [walkingFrom, point(heading)]}
            strokeColor={theme.tint}
            strokeWidth={originPath ? 4 : 3}
            lineDashPattern={originPath ? undefined : [10, 8]}
          />
        )}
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
