import type { GeoPoint } from '@/types/api';

/**
 * Decodes the path the server sends: Google's encoded polyline format with 5 decimals. Each point is stored as the
 * change from the one before, in 5-bit chunks, which is why a long street fits in a short string.
 * Returns an empty list for text that is cut short or not a polyline, so a bad answer draws nothing wrong.
 */
export function decodePolyline(encoded: string): GeoPoint[] {
  const points: GeoPoint[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  // One signed number, or undefined when the text ends in the middle of it
  function next(): number | undefined {
    let result = 0;
    let shift = 0;
    let chunk: number;
    do {
      if (index >= encoded.length) return undefined;
      chunk = encoded.charCodeAt(index++) - 63;
      if (chunk < 0 || chunk > 63) return undefined;
      result |= (chunk & 0x1f) << shift;
      shift += 5;
    } while (chunk >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  }

  while (index < encoded.length) {
    const dLatitude = next();
    const dLongitude = next();
    if (dLatitude === undefined || dLongitude === undefined) return [];
    latitude += dLatitude;
    longitude += dLongitude;
    points.push({ latitude: latitude / 1e5, longitude: longitude / 1e5 });
  }
  return points;
}
