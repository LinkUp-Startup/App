import AsyncStorage from '@react-native-async-storage/async-storage';

import { getWalkingLegs, saveWalkingLegs } from '@/storage/walking-routes';
import type { RouteLeg } from '@/types/api';

const leg = (from: number, to: number, meters = 600): RouteLeg => ({
  fromVenueId: from,
  toVenueId: to,
  distanceMeters: meters,
  durationSeconds: 450,
  encodedPolyline: '_p~iF~ps|U_ulLnnqC',
});

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => AsyncStorage.clear());

describe('kept walking routes', () => {
  it('has nothing kept at first', async () => {
    await expect(getWalkingLegs([1, 2, 3])).resolves.toEqual([undefined, undefined]);
  });

  it('gives the kept route for each pair of stops, in order', async () => {
    await saveWalkingLegs([leg(1, 2), leg(2, 3, 900)]);

    await expect(getWalkingLegs([1, 2, 3])).resolves.toEqual([leg(1, 2), leg(2, 3, 900)]);
  });

  it('keeps a route for the pair of venues, whichever plan it came from', async () => {
    await saveWalkingLegs([leg(1, 2)]);

    await expect(getWalkingLegs([5, 1, 2, 7])).resolves.toEqual([undefined, leg(1, 2), undefined]);
  });

  it('keeps each direction apart', async () => {
    await saveWalkingLegs([leg(1, 2)]);

    await expect(getWalkingLegs([2, 1])).resolves.toEqual([undefined]);
  });

  it('replaces the route of a pair that is kept again', async () => {
    await saveWalkingLegs([leg(1, 2, 600)], 1000);
    await saveWalkingLegs([leg(1, 2, 700)], 2000);

    await expect(getWalkingLegs([1, 2], 3000)).resolves.toEqual([leg(1, 2, 700)]);
  });

  it('asks for a route again after 30 days', async () => {
    await saveWalkingLegs([leg(1, 2)], 0);

    await expect(getWalkingLegs([1, 2], 29 * DAY)).resolves.toEqual([leg(1, 2)]);
    await expect(getWalkingLegs([1, 2], 31 * DAY)).resolves.toEqual([undefined]);
  });

  it('only keeps the newest 200 routes', async () => {
    for (let i = 0; i < 205; i++) await saveWalkingLegs([leg(i, i + 1000)], i);

    const kept = await getWalkingLegs([0, 1000], 300);
    const newest = await getWalkingLegs([204, 1204], 300);
    expect(kept).toEqual([undefined]);
    expect(newest).toEqual([leg(204, 1204)]);
    expect(Object.keys(JSON.parse((await AsyncStorage.getItem('linkup.walkingRoutes.v1'))!))).toHaveLength(200);
  });

  it('keeps nothing for an empty answer', async () => {
    await saveWalkingLegs([]);

    await expect(AsyncStorage.getItem('linkup.walkingRoutes.v1')).resolves.toBeNull();
  });

  it.each(['{not json', '[]', '"text"', 'null'])('treats unreadable storage (%s) as nothing kept', async (raw) => {
    await AsyncStorage.setItem('linkup.walkingRoutes.v1', raw);

    await expect(getWalkingLegs([1, 2])).resolves.toEqual([undefined]);
    await saveWalkingLegs([leg(1, 2)]);
    await expect(getWalkingLegs([1, 2])).resolves.toEqual([leg(1, 2)]);
  });
});
