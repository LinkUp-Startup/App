import { act, render, screen, waitFor } from '@testing-library/react-native';

import { getWalkingRoute } from '@/api/routes';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { NightMap } from '@/features/tonight/night-map';
import type { WalkingRouteResponse } from '@/types/api';

jest.mock('@/api/routes');
const mockAuth = { accessToken: 'token-1' as string | null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));

const stops = tapasPlan.items;

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.accessToken = 'token-1';
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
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
    expect(getWalkingRoute).toHaveBeenCalledWith('token-1', [22, 6], expect.any(AbortSignal));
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
});
