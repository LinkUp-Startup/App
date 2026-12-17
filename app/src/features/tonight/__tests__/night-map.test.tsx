import { act, render, screen, waitFor } from '@testing-library/react-native';

import { getWalkingRoute } from '@/api/routes';
import { getDeviceLocation } from '@/features/preferences/location';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { NightMap, walkCaption } from '@/features/tonight/night-map';
import type { WalkingRouteResponse } from '@/types/api';

jest.mock('@/api/routes');
jest.mock('@/features/preferences/location', () => ({
  ...jest.requireActual('@/features/preferences/location'),
  getDeviceLocation: jest.fn(),
}));
const mockAuth = { accessToken: 'token-1' as string | null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));

const stops = tapasPlan.items;

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.accessToken = 'token-1';
  // Without a position unless a test says where the person is
  jest.mocked(getDeviceLocation).mockResolvedValue({ error: 'no' });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

const leg = {
  fromVenueId: 22,
  toVenueId: 6,
  distanceMeters: 640,
  durationSeconds: 481,
  encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
};

describe('walkCaption', () => {
  it('says how long and how far the walk is', () => {
    expect(walkCaption(leg, 'Pub Legend')).toBe('8 min walk to Pub Legend, 640 m');
  });

  it('never says 0 min', () => {
    expect(walkCaption({ ...leg, durationSeconds: 10 }, 'Pub Legend')).toBe(
      '1 min walk to Pub Legend, 640 m',
    );
  });

  it('gives long walks in kilometres', () => {
    expect(walkCaption({ ...leg, distanceMeters: 1850, durationSeconds: 1380 }, 'Pub Legend')).toBe(
      '23 min walk to Pub Legend, 1.9 km',
    );
  });
});

describe('NightMap', () => {
  it('starts with dashed lines and draws the real path once the server has it', async () => {
    let answer!: (response: WalkingRouteResponse) => void;
    jest.mocked(getWalkingRoute).mockReturnValue(new Promise((resolve) => (answer = resolve)));

    await render(<NightMap stops={stops} activeIndex={0} />);
    expect(screen.getByTestId('straight-line')).toBeOnTheScreen();

    await act(async () =>
      answer({
        legs: [
          {
            fromVenueId: 22,
            toVenueId: 6,
            distanceMeters: 640,
            durationSeconds: 480,
            encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
          },
        ],
      }),
    );

    expect(await screen.findByTestId('route-line')).toBeOnTheScreen();
    expect(screen.getByTestId('route-line').props.coordinates).toHaveLength(3);
    expect(screen.queryByTestId('straight-line')).toBeNull();
    expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [22, 6], {
      origin: undefined,
      signal: expect.any(AbortSignal),
    });
  });

  it('keeps the dashed line when the route cannot be had', async () => {
    jest.mocked(getWalkingRoute).mockRejectedValue(new Error('503'));

    await render(<NightMap stops={stops} activeIndex={0} />);

    await waitFor(() => expect(getWalkingRoute).toHaveBeenCalled());
    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(screen.getByTestId('straight-line')).toBeOnTheScreen();
    expect(screen.getAllByTestId('map-marker')).toHaveLength(2);
  });

  it('asks the server for nothing when signed out', async () => {
    mockAuth.accessToken = null;

    await render(<NightMap stops={stops} activeIndex={0} />);

    expect(screen.getByTestId('straight-line')).toBeOnTheScreen();
    expect(getWalkingRoute).not.toHaveBeenCalled();
  });

  it('tells how long the walk to the next stop is', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

    await render(<NightMap stops={stops} activeIndex={0} nextIndex={1} />);

    expect(await screen.findByText('8 min walk to Pub Legend, 640 m')).toBeOnTheScreen();
  });

  it('has no caption before the walk is known', async () => {
    jest.mocked(getWalkingRoute).mockReturnValue(new Promise(() => undefined));

    await render(<NightMap stops={stops} activeIndex={0} nextIndex={1} />);

    expect(screen.queryByText(/min walk to/)).toBeNull();
  });

  it('has no caption when the route cannot be had', async () => {
    jest.mocked(getWalkingRoute).mockRejectedValue(new Error('503'));

    await render(<NightMap stops={stops} activeIndex={0} nextIndex={1} />);

    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(screen.queryByText(/min walk to/)).toBeNull();
  });

  it('has no caption when there is no stop to walk to', async () => {
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

    await render(<NightMap stops={stops} activeIndex={0} />);

    await screen.findByTestId('route-line');
    expect(screen.queryByText(/min walk to/)).toBeNull();
  });

  describe('from where the person is', () => {
    const here = { latitude: 41.61, longitude: 0.62 };
    const walk = {
      toVenueId: 22,
      distanceMeters: 300,
      durationSeconds: 240,
      encodedPolyline: '_p~iF~ps|U_ulLnnqC',
    };

    it('draws the way from the position to the first stop, then on to the second', async () => {
      jest.mocked(getDeviceLocation).mockResolvedValue({ point: here });
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg], originLeg: walk });

      await render(<NightMap stops={stops} activeIndex={0} headingIndex={0} />);

      expect(await screen.findByTestId('origin-route-line')).toBeOnTheScreen();
      expect(screen.getByTestId('route-line')).toBeOnTheScreen();
      expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [22, 6], {
        origin: here,
        signal: expect.any(AbortSignal),
      });
    });

    it('starts with a dashed line from the position until the real way is known', async () => {
      jest.mocked(getDeviceLocation).mockResolvedValue({ point: here });
      jest.mocked(getWalkingRoute).mockReturnValue(new Promise(() => undefined));

      await render(<NightMap stops={stops} activeIndex={0} headingIndex={0} />);

      expect(await screen.findByTestId('origin-straight-line')).toBeOnTheScreen();
    });

    it('tells how long the walk from the position to the stop is', async () => {
      jest.mocked(getDeviceLocation).mockResolvedValue({ point: here });
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg], originLeg: walk });

      await render(<NightMap stops={stops} activeIndex={0} headingIndex={0} />);

      expect(await screen.findByText('4 min walk to Teresa Carles, 300 m')).toBeOnTheScreen();
    });

    it('draws no way from the position when the person does not share it', async () => {
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

      await render(<NightMap stops={stops} activeIndex={0} headingIndex={0} />);

      await screen.findByTestId('route-line');
      expect(screen.queryByTestId('origin-route-line')).toBeNull();
      expect(screen.queryByTestId('origin-straight-line')).toBeNull();
      expect(screen.queryByText(/min walk to/)).toBeNull();
    });

    it('draws no way from the position while at a stop', async () => {
      jest.mocked(getDeviceLocation).mockResolvedValue({ point: here });
      jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [leg] });

      await render(<NightMap stops={stops} activeIndex={0} nextIndex={1} />);

      await screen.findByTestId('route-line');
      expect(screen.queryByTestId('origin-route-line')).toBeNull();
      expect(screen.queryByTestId('origin-straight-line')).toBeNull();
      // The caption is the walk on from this stop
      expect(await screen.findByText('8 min walk to Pub Legend, 640 m')).toBeOnTheScreen();
    });
  });
});
