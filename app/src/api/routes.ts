import { apiRequest } from '@/api/client';
import type { WalkingRouteResponse } from '@/types/api';

/**
 * The walking route from each stop to the next, for the map in Tonight mode (#353). Takes the venue ids of the
 * stops in order and needs the account's access token. The server keeps the routes it has looked up, so asking
 * again for the same stops is cheap. 503 means routes can't be looked up now; the map then draws a straight line.
 */
export function getWalkingRoute(accessToken: string, venueIds: number[], signal?: AbortSignal) {
  return apiRequest<WalkingRouteResponse>('/api/routes/walking', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: { venueIds },
    signal,
  });
}
