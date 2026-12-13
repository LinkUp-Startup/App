import { renderHook, waitFor } from '@testing-library/react-native';

import { getWalkingRoute } from '@/api/routes';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { useWalkingRoute } from '@/features/tonight/use-walking-route';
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
  it('asks the server for the route and draws it', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(result.current).toEqual([decoded]));
    expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [22, 6], expect.any(AbortSignal));
  });

  it('keeps the route on the phone, so the next time it needs no server', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });
    const first = await renderHook(() => useWalkingRoute(stops, 'token-1'));
    await waitFor(() => expect(first.result.current).toEqual([decoded]));
    await waitFor(async () => expect(await getWalkingLegs([22, 6])).toEqual([leg]));
    jest.mocked(getWalkingRoute).mockClear();

    const second = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(second.result.current).toEqual([decoded]));
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('draws a route kept on the phone with no account at all', async () => {
    await saveWalkingLegs([leg]);

    const { result } = await renderHook(() => useWalkingRoute(stops, null));

    await waitFor(() => expect(result.current).toEqual([decoded]));
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('does not ask the server without an account, and draws no path', async () => {
    const { result } = await renderHook(() => useWalkingRoute(stops, null));

    // Once the phone's own routes have been looked at, and found nothing
    await waitFor(() => expect(result.current).toEqual([undefined]));
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('draws no path when the server cannot give routes, and says nothing to the person', async () => {
    jest.mocked(getWalkingRoute).mockRejectedValue(new Error('503'));

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current).toEqual([undefined]);
  });

  it('keeps the routes it has when the server fails for the others', async () => {
    const three = [...stops, withVenue(stops[0], '9')];
    await saveWalkingLegs([leg]);
    jest.mocked(getWalkingRoute).mockRejectedValue(new Error('offline'));

    const { result } = await renderHook(() => useWalkingRoute(three, 'token-1'));

    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current).toEqual([decoded, undefined]);
  });

  it('does not draw a path that is not a path', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({
      legs: [{ ...leg, encodedPolyline: 'not a polyline!' }],
    });

    const { result } = await renderHook(() => useWalkingRoute(stops, 'token-1'));

    await waitFor(() => expect(getWalkingRoute).toHaveBeenCalled());
    await waitFor(() => expect(result.current).toEqual([undefined]));
  });

  it('asks nothing for one stop', async () => {
    const { result } = await renderHook(() => useWalkingRoute([stops[0]], 'token-1'));

    expect(result.current).toEqual([]);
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
    await waitFor(() => expect(result.current).toEqual([decoded]));
    jest.mocked(getWalkingRoute).mockReturnValue(new Promise(() => undefined));

    await rerender({ items: other });

    expect(result.current).toEqual([]);
  });
});
