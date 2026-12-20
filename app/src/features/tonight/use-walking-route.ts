import { useEffect, useMemo, useState } from 'react';

import { ApiError } from '@/api/client';
import { getWalkingRoute } from '@/api/routes';
import { decodePolyline } from '@/features/tonight/polyline';
import { getWalkingLegs, saveWalkingLegs } from '@/storage/walking-routes';
import type { GeoPoint, OriginLeg, PlanItem, RouteLeg } from '@/types/api';

/** The server takes this many stops in one request (Routes__MaxStops). A longer night just gets straight lines. */
const MaxStops = 8;

type Paths = (GeoPoint[] | undefined)[];
type Legs = (RouteLeg | undefined)[];
export type WalkingRoute = {
  /** The path from each stop to the next, or undefined where it isn't known. */
  paths: Paths;
  legs: Legs;
  /** The walk from where the person is to the stop they head to, when the server could give it. */
  originLeg?: OriginLeg;
  originPath?: GeoPoint[];
};

const Nothing: WalkingRoute = { paths: [], legs: [] };

const toPath = (encoded: string | undefined) => {
  const path = encoded ? decodePolyline(encoded) : [];
  return path.length >= 2 ? path : undefined;
};

/**
 * The walking legs of the night, and their paths, for the map in Tonight mode (#353): from each stop to the next,
 * and from `origin` (where the person is) to the stop they are heading to, `headingIndex`.
 *
 * The stop-to-stop routes start from those kept on the phone, so a plan seen before draws at once and with no
 * connection. The server (which looks routes up and keeps them) is asked when one is missing, and whenever there is
 * a position to walk from, as that walk is never kept. Any failure leaves the leg undefined, which the map draws as
 * a dashed straight line, so the map never waits on or breaks because of a route.
 */
export function useWalkingRoute(
  stops: readonly PlanItem[],
  accessToken: string | null,
  origin?: GeoPoint,
  headingIndex?: number,
): WalkingRoute {
  const key = stops.map((stop) => Number(stop.venue.id)).join(',');
  // About 10 metres, like the server: a smaller move is the same walk and needs no new request.
  const originKey = origin ? `${origin.latitude.toFixed(4)},${origin.longitude.toFixed(4)}` : '';
  const heading = origin ? headingIndex : undefined;
  const [found, setFound] = useState<{
    key: string;
    legs: Legs;
    originLeg?: OriginLeg;
  }>();

  useEffect(() => {
    const ids = key.split(',').map(Number);
    if (ids.length < 2 || ids.length > MaxStops || ids.some((id) => !Number.isInteger(id))) return;
    const [latitude, longitude] = originKey ? originKey.split(',').map(Number) : [];
    const from = heading !== undefined && heading < ids.length ? heading : undefined;
    const controller = new AbortController();

    async function load() {
      try {
        const kept = await getWalkingLegs(ids);
        if (controller.signal.aborted) return;
        setFound({ key, legs: kept });
        if (!accessToken) return;

        // Only the legs still ahead matter; the ones behind are drawn from what is kept.
        const firstAhead = from ?? 0;
        const missingAhead = kept.slice(firstAhead).some((leg) => !leg);
        if (!missingAhead && from === undefined) return;

        const position = from !== undefined ? { latitude, longitude } : undefined;
        const stopsAsked = from !== undefined ? ids.slice(from) : ids;
        // Which stop the first leg of the answer starts at
        let offset = from ?? 0;
        let answer;
        try {
          answer = await getWalkingRoute(accessToken, stopsAsked, {
            origin: position,
            signal: controller.signal,
          });
        } catch (error) {
          // The position is too far from the stop to walk: draw the stops' own routes without it.
          if (!(position && error instanceof ApiError && error.status === 400 && missingAhead))
            throw error;
          answer = await getWalkingRoute(accessToken, ids, { signal: controller.signal });
          offset = 0;
        }
        if (controller.signal.aborted) return;

        // The answer is one leg per pair of the stops asked, in order: put them where they belong.
        const legs = [...kept];
        answer.legs.forEach((leg, index) => (legs[offset + index] = leg));
        setFound({ key, legs, originLeg: answer.originLeg ?? undefined });
        await saveWalkingLegs(answer.legs);
      } catch (error) {
        // Offline, no routes set up on the server, or a limit: the dashed line it is. Not worth telling the person.
        if (!controller.signal.aborted) console.warn('Could not get the walking route', error);
      }
    }
    void load();
    return () => controller.abort();
  }, [key, accessToken, originKey, heading]);

  // The legs of another set of stops (a different plan) are not drawn on these.
  const current = found?.key === key ? found : undefined;
  return useMemo(
    () =>
      current
        ? {
            paths: current.legs.map((leg) => toPath(leg?.encodedPolyline)),
            legs: current.legs,
            originLeg: current.originLeg,
            originPath: toPath(current.originLeg?.encodedPolyline),
          }
        : Nothing,
    [current],
  );
}
