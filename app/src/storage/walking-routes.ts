import AsyncStorage from '@react-native-async-storage/async-storage';

import type { RouteLeg } from '@/types/api';

const KEY = 'linkup.walkingRoutes.v1';
/** Streets change slowly; a route kept longer than this is asked for again. */
const KeepForMs = 30 * 24 * 60 * 60 * 1000;
/** The newest routes kept; a few plans a week come to far fewer. */
const MaxKept = 200;

type Stored = { leg: RouteLeg; savedAt: number };
type Store = Record<string, Stored>;

const keyOf = (fromVenueId: number, toVenueId: number) => `${fromVenueId}>${toVenueId}`;

async function read(): Promise<Store> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const store: unknown = raw ? JSON.parse(raw) : {};
    return store && typeof store === 'object' && !Array.isArray(store) ? (store as Store) : {};
  } catch {
    // Unreadable storage is the same as nothing kept: the routes are asked for again.
    return {};
  }
}

/**
 * The routes kept on this phone for the walk from each venue to the next (#353), in the order of the venues; a
 * pair that isn't kept, or is too old, is undefined. Lets Tonight mode draw the path with no connection.
 */
export async function getWalkingLegs(
  venueIds: readonly number[],
  now = Date.now(),
): Promise<(RouteLeg | undefined)[]> {
  const store = await read();
  return venueIds.slice(1).map((to, index) => {
    const found = store[keyOf(venueIds[index], to)];
    return found && now - found.savedAt < KeepForMs ? found.leg : undefined;
  });
}

/** Keeps these routes, replacing any kept for the same pair of venues. */
export async function saveWalkingLegs(legs: readonly RouteLeg[], now = Date.now()): Promise<void> {
  if (legs.length === 0) return;
  const store = await read();
  for (const leg of legs) store[keyOf(leg.fromVenueId, leg.toVenueId)] = { leg, savedAt: now };
  const newest = Object.entries(store)
    .sort(([, a], [, b]) => b.savedAt - a.savedAt)
    .slice(0, MaxKept);
  await AsyncStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)));
}
