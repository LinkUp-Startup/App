import { useEffect, useState } from 'react';

import { getWalkingRoute } from '@/api/routes';
import { decodePolyline } from '@/features/tonight/polyline';
import { getWalkingLegs, saveWalkingLegs } from '@/storage/walking-routes';
import type { GeoPoint, PlanItem, RouteLeg } from '@/types/api';

/** The server takes this many stops in one request (Routes__MaxStops). A longer night just gets straight lines. */
const MaxStops = 8;

type Paths = (GeoPoint[] | undefined)[];

const toPaths = (legs: readonly (RouteLeg | undefined)[]): Paths =>
  legs.map((leg) => {
    const path = leg ? decodePolyline(leg.encodedPolyline) : [];
    return path.length >= 2 ? path : undefined;
  });

/**
 * The walking path from each stop to the next, for the map in Tonight mode (#353). Starts from the routes kept on
 * the phone, so a plan seen before draws at once and with no connection; asks the server (which looks routes up
 * and keeps them) only when one is missing and the person is signed in. Any failure leaves that leg undefined,
 * which the map draws as a dashed straight line, so the map never waits on or breaks because of a route.
 */
export function useWalkingRoute(stops: readonly PlanItem[], accessToken: string | null): Paths {
  const venueIds = stops.map((stop) => Number(stop.venue.id));
  const key = venueIds.join(',');
  const [paths, setPaths] = useState<{ key: string; value: Paths }>();

  useEffect(() => {
    const ids = key.split(',').map(Number);
    if (ids.length < 2 || ids.length > MaxStops || ids.some((id) => !Number.isInteger(id))) return;
    const controller = new AbortController();

    async function load() {
      try {
        const kept = await getWalkingLegs(ids);
        if (controller.signal.aborted) return;
        setPaths({ key, value: toPaths(kept) });
        if (kept.every(Boolean) || !accessToken) return;

        const { legs } = await getWalkingRoute(accessToken, ids, controller.signal);
        if (controller.signal.aborted) return;
        // The answer is in stop order: one leg per pair.
        setPaths({ key, value: toPaths(legs) });
        await saveWalkingLegs(legs);
      } catch (error) {
        // Offline, no routes set up on the server, or a limit: the dashed line it is. Not worth telling the person.
        if (!controller.signal.aborted) console.warn('Could not get the walking route', error);
      }
    }
    void load();
    return () => controller.abort();
  }, [key, accessToken]);

  // The paths of another set of stops (a different plan) are not drawn on these.
  return paths?.key === key ? paths.value : [];
}
