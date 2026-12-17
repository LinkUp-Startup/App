import { apiRequest } from '@/api/client';
import type { GeoPoint, WalkingRouteResponse } from '@/types/api';

/**
 * The walking route from each stop to the next, for the map in Tonight mode (#353). Takes the venue ids of the
 * stops in order and needs the account's access token. The server keeps the routes it has looked up, so asking
 * again for the same stops is cheap. With `origin` (where the person is) the answer also has the walk from there to
 * the first stop, and one stop is enough; the server doesn't keep that position. 503 means routes can't be looked
 * up now; the map then draws a straight line.
 */
export function getWalkingRoute(
  accessToken: string,
  venueIds: number[],
  { origin, signal }: { origin?: GeoPoint; signal?: AbortSignal } = {},
) {
  return apiRequest<WalkingRouteResponse>('/api/routes/walking', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: origin ? { venueIds, origin } : { venueIds },
    signal,
  });
}
