import { renderHook, waitFor } from '@testing-library/react-native';

import { getWalkingRoute } from '@/api/routes';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { useWalkingRoute } from '@/features/tonight/use-walking-route';
import { ApiError } from '@/api/client';
import { getWalkingLegs, saveWalkingLegs } from '@/storage/walking-routes';
import type { PlanItem, RouteLeg } from '@/types/api';

jest.mock('@/api/routes');

// Teresa Carles (22) then Pub Legend (6)
const stops = tapasPlan.items;
const leg: RouteLeg = {
  fromVenueId: 22,
  toVenueId: 6,
  distanceMeters: 640,
  durationSeconds: 480,
  encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
};
const decoded = [
  { latitude: 38.5, longitude: -120.2 },
  { latitude: 40.7, longitude: -120.95 },
  { latitude: 43.252, longitude: -126.453 },
];

const withVenue = (item: PlanItem, id: string): PlanItem => ({
  ...item,
  venue: { ...item.venue, id },
});

let warn: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('useWalkingRoute', () => {
  it('gives the legs too, for the distance and time of each walk', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(result.current.legs).toEqual([leg]));
  });

  it('gives nothing for a plan with no route yet', async () => {
    const { result } = await renderHook(() => useWalkingRoute([stops[0]], 'token-1'));

    expect(result.current).toEqual({ paths: [], legs: [] });
  });

  it('asks the server for the route and draws it', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(result.current.paths).toEqual([decoded]));
    expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [22, 6], {
      origin: undefined,
      signal: expect.any(AbortSignal),
    });
  });

  it('keeps the route on the phone, so the next time it needs no server', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });
    const first = await renderHook(() => useWalkingRoute(stops, 'token-1'));
    await waitFor(() => expect(first.result.current.paths).toEqual([decoded]));
    await waitFor(async () => expect(await getWalkingLegs([22, 6])).toEqual([leg]));
    jest.mocked(getWalkingRoute).mockClear();

    const second = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(second.result.current.paths).toEqual([decoded]));
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('draws a route kept on the phone with no account at all', async () => {
    await saveWalkingLegs([leg]);

    const { result } = await renderHook(() => useWalkingRoute(stops, null));

    await waitFor(() => expect(result.current.paths).toEqual([decoded]));
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('does not ask the server without an account, and draws no path', async () => {
    const { result } = await renderHook(() => useWalkingRoute(stops, null));

    // Once the phone's own routes have been looked at, and found nothing
    await waitFor(() => expect(result.current.paths).toEqual([undefined]));
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('draws no path when the server cannot give routes, and says nothing to the person', async () => {
    jest.mocked(getWalkingRoute).mockRejectedValue(new Error('503'));

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current.paths).toEqual([undefined]);
  });

  it('keeps the routes it has when the server fails for the others', async () => {
    const three = [...stops, withVenue(stops[0], '9')];
    await saveWalkingLegs([leg]);
    jest.mocked(getWalkingRoute).mockRejectedValue(new Error('offline'));

    const { result } = await renderHook(() => useWalkingRoute(three, 'token-1'));

    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current.paths).toEqual([decoded, undefined]);
  });

  it('does not draw a path that is not a path', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({
      legs: [{ ...leg, encodedPolyline: 'not a polyline!' }],
    });

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(getWalkingRoute).toHaveBeenCalled());
    await waitFor(() => expect(result.current.paths).toEqual([undefined]));
  });

  it('asks nothing for one stop', async () => {
    const { result } = await renderHook(() => useWalkingRoute([stops[0]], 'token-1'));

    expect(result.current.paths).toEqual([]);
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('asks nothing for a night longer than the server takes', async () => {
    const long = Array.from({ length: 9 }, (_, i) => withVenue(stops[0], String(i + 1)));

    await renderHook(() => useWalkingRoute(long, 'token-1'));

    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('asks nothing for a venue that has no number', async () => {
    const odd = [stops[0], withVenue(stops[1], 'abc')];

    await renderHook(() => useWalkingRoute(odd, 'token-1'));

    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('does not draw the paths of one plan on the stops of another', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });
    const other = [withVenue(stops[0], '31'), withVenue(stops[1], '32')];
    const { result, rerender } = await renderHook(
      ({ items }: { items: PlanItem[] }) => useWalkingRoute(items, 'token-1'),
      { initialProps: { items: stops } },
    );
    await waitFor(() => expect(result.current.paths).toEqual([decoded]));
    jest.mocked(getWalkingRoute).mockReturnValue(new Promise(() => undefined));

    await rerender({ items: other });

    expect(result.current.paths).toEqual([]);
  });

  describe('from where the person is', () => {
    const here = { latitude: 41.61, longitude: 0.62 };
    const walk = {
      toVenueId: 22,
      distanceMeters: 300,
      durationSeconds: 240,
      encodedPolyline: '_p~iF~ps|U_ulLnnqC',
    };

    it('asks for the walk from the position to the stop being walked to, and on from there', async () => {
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg], originLeg: walk });

      const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1', here, 0));

      await waitFor(() => expect(result.current.originLeg).toEqual(walk));
      expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [22, 6], {
        origin: here,
        signal: expect.any(AbortSignal),
      });
      expect(result.current.originPath).toEqual([
        { latitude: 38.5, longitude: -120.2 },
        { latitude: 40.7, longitude: -120.95 },
      ]);
      expect(result.current.paths).toEqual([decoded]);
    });

    it('asks only for the stops from the one being walked to, and keeps the legs behind it', async () => {
      const three = [...stops, withVenue(stops[0], '9')];
      const second: RouteLeg = { ...leg, fromVenueId: 6, toVenueId: 9 };
      await saveWalkingLegs([leg]);
      jest.mocked(getWalkingRoute).mockResolvedValue({
        legs: [second],
        originLeg: { ...walk, toVenueId: 6 },
      });

      const { result } = await renderHook(() => useWalkingRoute(three, 'token-1', here, 1));

      await waitFor(() => expect(result.current.legs).toEqual([leg, second]));
      expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [6, 9], {
        origin: here,
        signal: expect.any(AbortSignal),
      });
    });

    it('asks for the walk to the last stop alone', async () => {
      await saveWalkingLegs([leg]);
      jest.mocked(getWalkingRoute).mockResolvedValue({
        legs: [],
        originLeg: { ...walk, toVenueId: 6 },
      });

      const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1', here, 1));

      await waitFor(() => expect(result.current.originLeg).toBeDefined());
      expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [6], {
        origin: here,
        signal: expect.any(AbortSignal),
      });
    });

    it('asks again for the walk even when every leg between the stops is kept, as the walk is not kept', async () => {
      await saveWalkingLegs([leg]);
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg], originLeg: walk });

      const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1', here, 0));

      await waitFor(() => expect(result.current.originLeg).toEqual(walk));
    });

    it('asks nothing when no stop is being walked to', async () => {
      await saveWalkingLegs([leg]);

      const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1', here, undefined));

      await waitFor(() => expect(result.current.paths).toEqual([decoded]));
      expect(getWalkingRoute).not.toHaveBeenCalled();
      expect(result.current.originLeg).toBeUndefined();
    });

    it('does not ask again for a few metres of walking, but does for a real move', async () => {
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg], originLeg: walk });
      const { result, rerender } = await renderHook(
        ({ at }: { at: typeof here }) => useWalkingRoute(stops, 'token-1', at, 0),
        { initialProps: { at: here } },
      );
      await waitFor(() => expect(result.current.originLeg).toEqual(walk));
      expect(getWalkingRoute).toHaveBeenCalledTimes(1);

      await rerender({ at: { latitude: 41.61002, longitude: 0.62 } });
      expect(getWalkingRoute).toHaveBeenCalledTimes(1);

      await rerender({ at: { latitude: 41.615, longitude: 0.62 } });
      await waitFor(() => expect(getWalkingRoute).toHaveBeenCalledTimes(2));
    });

    it('draws the routes between the stops when the position is too far to walk from', async () => {
      jest
        .mocked(getWalkingRoute)
        .mockRejectedValueOnce(new ApiError(400, 'too far'))
        .mockResolvedValueOnce({ legs: [leg] });

      const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1', here, 0));

      await waitFor(() => expect(result.current.paths).toEqual([decoded]));
      expect(result.current.originLeg).toBeUndefined();
      expect(jest.mocked(getWalkingRoute).mock.calls[1]).toEqual([
        'token-1',
        [22, 6],
        { signal: expect.any(AbortSignal) },
      ]);
    });

    it('keeps the routes it has when the server cannot give the walk from the position', async () => {
      await saveWalkingLegs([leg]);
      jest.mocked(getWalkingRoute).mockRejectedValue(new Error('503'));

      const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1', here, 0));

      await waitFor(() => expect(warn).toHaveBeenCalled());
      expect(result.current.paths).toEqual([decoded]);
      expect(result.current.originLeg).toBeUndefined();
    });

    it('asks nothing without an account, even with a position', async () => {
      await renderHook(() => useWalkingRoute(stops, null, here, 0));

      expect(getWalkingRoute).not.toHaveBeenCalled();
    });
  });
});
