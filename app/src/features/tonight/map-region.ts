import type { GeoPoint } from '@/types/api';

/** The smallest area shown, so a night with one stop (or two stops next to each other) isn't zoomed right in. */
const MinDelta = 0.006;
/** Room around the outermost stops, so their pins aren't cut off at the edge. */
const Margin = 1.5;

/** The map area that shows all the points with some room around them. */
export function regionAround(points: readonly GeoPoint[]) {
  const latitudes = points.map((p) => p.latitude);
  const longitudes = points.map((p) => p.longitude);
  const south = Math.min(...latitudes);
  const north = Math.max(...latitudes);
  const west = Math.min(...longitudes);
  const east = Math.max(...longitudes);
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: Math.max((north - south) * Margin, MinDelta),
    longitudeDelta: Math.max((east - west) * Margin, MinDelta),
  };
}
