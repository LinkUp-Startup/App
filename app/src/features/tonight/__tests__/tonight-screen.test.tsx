import { act, render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AppState, Linking, Platform } from 'react-native';

import { getWalkingRoute } from '@/api/routes';
import TonightScreen from '@/app/tonight/[id]';
import { Colors } from '@/constants/theme';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import * as storage from '@/storage/saved-plans';
import type { Plan } from '@/types/api';

// The map asks the server for walking paths; these tests are about the countdown, so it has none to give.
const mockAuth = { accessToken: null as string | null };
jest.mock('@/api/routes', () => ({
  getWalkingRoute: jest.fn().mockRejectedValue(new Error('none')),
}));
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));
const mockPosition = { value: undefined as { latitude: number; longitude: number } | undefined };
jest.mock('@/features/tonight/use-my-position', () => ({
  useMyPosition: () => mockPosition.value,
}));

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));

// Teresa Carles 19:30-21:00 UTC, Pub Legend 21:15-22:45 UTC (0.91 km), and a club for the "Later" mark.
const threeStops: Plan = {
  ...tapasPlan,
  items: [
    ...tapasPlan.items,
    {
      ...tapasPlan.items[1],
      venue: { ...tapasPlan.items[1].venue, id: '9', name: 'Club Nit' },
      startTime: '2026-10-30T23:00:00Z',
      endTime: '2026-10-31T02:00:00Z',
      distanceKm: 0,
    },
  ],
};

function at(iso: string) {
  jest.useFakeTimers({ now: new Date(iso), doNotFake: ['nextTick', 'setImmediate'] });
}

async function open(plan: Plan = tapasPlan) {
  await storage.savePlan(plan);
  await render(<TonightScreen />);
  await screen.findByText(plan.title);
}

const rowLabels = () =>
  within(screen.getByTestId('stop-list'))
    .getAllByText(/^(Done|Now|Next|Later)$/)
    .map((node) => node.props.children);

beforeEach(() => jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'p1' }));

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('TonightScreen', () => {
  it('keeps the original forecast when reopening a night from device storage', async () => {
    at('2026-10-30T18:00:00Z');
    const weatherSummary = 'Forecast at planning · 12°C · Rain expected';
    await open({ ...tapasPlan, weatherSummary });
    expect(screen.getByText(weatherSummary)).toBeVisible();
  });

  it('shows sponsorship on the upcoming stop and in the full route after reopening', async () => {
    at('2026-10-30T18:00:00Z');
    const [first, last] = tapasPlan.items;
    await open({
      ...tapasPlan,
      items: [{ ...first, venue: { ...first.venue, isPromoted: true } }, last],
    });
    expect(screen.getByText('Sponsored')).toBeVisible();
    expect(
      within(screen.getByTestId('stop-list')).getByText('Teresa Carles (Sponsored)'),
    ).toBeVisible();
    expect(screen.getByText('Pub Legend')).toBeOnTheScreen();
  });

  it('counts down to the first stop and offers a walk to it', async () => {
    at('2026-10-30T18:00:00Z');
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await open();

    expect(screen.getByText('First stop')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Teresa Carles' })).toBeOnTheScreen();
    expect(screen.getByText('In 1 h 30 min')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Walk there to Teresa Carles' }));
    // The test platform is an iPhone: Apple Maps, walking.
    expect(openUrl).toHaveBeenCalledWith('maps://?daddr=41.6,0.6&dirflg=w');
  });

  it('opens Google Maps walking directions on Android', async () => {
    at('2026-10-30T18:00:00Z');
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await open();

    await user.press(screen.getByRole('button', { name: 'Walk there to Teresa Carles' }));

    expect(openUrl).toHaveBeenCalledWith(
      'https://www.google.com/maps/dir/?api=1&destination=41.6,0.6&travelmode=walking',
    );
    platform.restore();
  });

  it('shows the current stop, the time left and the next stop', async () => {
    at('2026-10-30T20:35:00Z');
    await open(threeStops);

    expect(screen.getByText("You're at")).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Teresa Carles' })).toBeOnTheScreen();
    expect(screen.getByText(/25 min left$/)).toBeOnTheScreen();
    expect(screen.getByText(/, 910 m from here$/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Walk there to Pub Legend' })).toBeOnTheScreen();
    expect(rowLabels()).toEqual(['Now', 'Next', 'Later']);
  });

  it('shows the way to the next stop between two stops', async () => {
    at('2026-10-30T21:05:00Z');
    await open(threeStops);

    expect(screen.getByText('On the way to')).toBeOnTheScreen();
    expect(screen.getByText('In 10 min')).toBeOnTheScreen();
    expect(rowLabels()).toEqual(['Done', 'Next', 'Later']);
  });

  it('gives directions to the last stop while there', async () => {
    at('2026-10-30T22:00:00Z');
    await open();

    expect(screen.queryByText(/from here$/)).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Walk there to Pub Legend' })).toBeOnTheScreen();
    expect(rowLabels()).toEqual(['Done', 'Now']);
  });

  it('shows the stops on a map, with the stop to go to pointed out', async () => {
    at('2026-10-30T20:35:00Z');
    await open(threeStops);

    const pins = screen.getAllByTestId('map-marker');
    expect(pins.map((pin) => pin.props.title)).toEqual([
      '1. Teresa Carles',
      '2. Pub Legend',
      '3. Club Nit',
    ]);
    // At the first stop, so that is the one pointed out
    expect(pins.map((pin) => pin.props.pinColor)).toEqual([
      Colors.light.tint,
      Colors.light.accent,
      Colors.light.accent,
    ]);
  });

  it('points out the next stop on the map before the night starts and between stops', async () => {
    at('2026-10-30T18:00:00Z');
    await open(threeStops);
    expect(
      screen.getAllByTestId('map-marker').map((pin) => pin.props.pinColor === Colors.light.tint),
    ).toEqual([true, false, false]);
  });

  it('points out the second stop on the map while on the way to it', async () => {
    at('2026-10-30T21:05:00Z');
    await open(threeStops);

    expect(
      screen.getAllByTestId('map-marker').map((pin) => pin.props.pinColor === Colors.light.tint),
    ).toEqual([false, true, false]);
  });

  it('tells how long the walk to the next stop is, once known', async () => {
    at('2026-10-30T20:35:00Z');
    mockAuth.accessToken = 'token-1';
    jest.mocked(getWalkingRoute).mockResolvedValue({
      legs: [
        {
          fromVenueId: 22,
          toVenueId: 6,
          distanceMeters: 910,
          durationSeconds: 660,
          encodedPolyline: '_p~iF~ps|U_ulLnnqC',
        },
        {
          fromVenueId: 6,
          toVenueId: 9,
          distanceMeters: 300,
          durationSeconds: 240,
          encodedPolyline: '_p~iF~ps|U_ulLnnqC',
        },
      ],
    });
    await open(threeStops);

    // At the first stop, the walk that comes next is to the second
    expect(await screen.findByText('11 min walk to Pub Legend, 910 m')).toBeOnTheScreen();
    mockAuth.accessToken = null;
  });

  it('has no walk time before the first stop when the position is not known', async () => {
    at('2026-10-30T18:00:00Z');
    mockAuth.accessToken = 'token-1';
    jest.mocked(getWalkingRoute).mockResolvedValue({ legs: [] });
    await open(threeStops);

    await waitFor(() => expect(getWalkingRoute).toHaveBeenCalled());
    expect(screen.queryByText(/min walk to/)).toBeNull();
    mockAuth.accessToken = null;
  });

  it('draws the way from where the person is to the first stop, and tells how long it takes', async () => {
    at('2026-10-30T18:00:00Z');
    mockAuth.accessToken = 'token-1';
    mockPosition.value = { latitude: 41.602, longitude: 0.601 };
    jest.mocked(getWalkingRoute).mockResolvedValue({
      legs: [
        {
          fromVenueId: 22,
          toVenueId: 6,
          distanceMeters: 910,
          durationSeconds: 660,
          encodedPolyline: '_p~iF~ps|U_ulLnnqC',
        },
      ],
      originLeg: {
        toVenueId: 22,
        distanceMeters: 300,
        durationSeconds: 240,
        encodedPolyline: '_p~iF~ps|U_ulLnnqC',
      },
    });
    await open(threeStops);

    expect(await screen.findByText('4 min walk to Teresa Carles, 300 m')).toBeOnTheScreen();
    expect(screen.getByTestId('origin-route-line')).toBeOnTheScreen();
    mockPosition.value = undefined;
    mockAuth.accessToken = null;
  });

  it('draws the way from where the person is to the second stop between the stops', async () => {
    at('2026-10-30T21:05:00Z');
    mockAuth.accessToken = 'token-1';
    mockPosition.value = { latitude: 41.605, longitude: 0.6 };
    jest.mocked(getWalkingRoute).mockResolvedValue({
      legs: [],
      originLeg: {
        toVenueId: 6,
        distanceMeters: 450,
        durationSeconds: 330,
        encodedPolyline: '_p~iF~ps|U_ulLnnqC',
      },
    });
    await open(threeStops);

    expect(await screen.findByText('6 min walk to Pub Legend, 450 m')).toBeOnTheScreen();
    mockPosition.value = undefined;
    mockAuth.accessToken = null;
  });

  it('takes the map away when the night is over', async () => {
    at('2026-10-30T23:00:00Z');
    await open();

    expect(screen.queryByTestId('night-map')).toBeNull();
  });

  it('says the night is over after the last stop', async () => {
    at('2026-10-30T23:00:00Z');
    await open();

    expect(screen.getByText("That's the night.")).toBeOnTheScreen();
    expect(screen.queryByTestId('stop-list')).not.toBeOnTheScreen();
  });

  it('moves on as time passes', async () => {
    at('2026-10-30T20:59:50Z');
    await open();
    expect(screen.getByText(/1 min left$/)).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });

    expect(screen.getByText('On the way to')).toBeOnTheScreen();
  });

  it('catches up when the app comes back to the front', async () => {
    at('2026-10-30T18:00:00Z');
    const listen = jest.spyOn(AppState, 'addEventListener');
    await open();
    const onChange = listen.mock.calls.at(-1)![1] as (state: string) => void;

    jest.setSystemTime(new Date('2026-10-30T23:00:00Z'));
    await act(async () => onChange('background'));
    expect(screen.queryByText("That's the night.")).not.toBeOnTheScreen();
    await act(async () => onChange('active'));

    expect(screen.getByText("That's the night.")).toBeOnTheScreen();
  });

  it('explains when the plan is no longer saved', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'gone' });
    const user = userEvent.setup();
    await render(<TonightScreen />);

    await user.press(await screen.findByRole('button', { name: 'Back' }));
    expect(screen.getByText('This plan is no longer saved.')).toBeOnTheScreen();
    expect(router.back).toHaveBeenCalled();
  });

  it('explains when the plan cannot be read', async () => {
    const read = jest.spyOn(storage, 'getSavedPlan').mockRejectedValue(new Error('broken'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await render(<TonightScreen />);

    expect(await screen.findByText('This plan is no longer saved.')).toBeOnTheScreen();
    // So the tests after this one read plans again.
    read.mockRestore();
    warn.mockRestore();
  });
});

describe('TonightScreen photos and progress (#414)', () => {
  it('shows the photo of the stop you are at and of the next one', async () => {
    at('2026-10-30T20:00:00Z');
    await open();

    expect(screen.getByLabelText('Photo of Teresa Carles').props.source).toEqual([
      { uri: 'http://api.test/api/venues/22/photo' },
    ]);
    expect(screen.getByLabelText('Photo of Pub Legend').props.source).toEqual([
      { uri: 'http://api.test/api/venues/6/photo' },
    ]);
  });

  it('shows the photo of the first stop before the night starts', async () => {
    at('2026-10-30T18:00:00Z');
    await open();

    expect(screen.getByLabelText('Photo of Teresa Carles')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Photo of Pub Legend')).not.toBeOnTheScreen();
  });

  it('describes where you are in the night, and fills the bar', async () => {
    at('2026-10-30T20:22:30Z');
    await open();

    expect(screen.getByRole('progressbar', { name: 'At stop 1 of 2' })).toBeOnTheScreen();
    expect(screen.getByTestId('night-progress-fill').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: '25%' })]),
    );
  });

  it.each([
    ['2026-10-30T18:00:00Z', 'Night not started yet, 2 stops'],
    ['2026-10-30T21:05:00Z', 'On the way to stop 2 of 2'],
    ['2026-10-30T21:30:00Z', 'At stop 2 of 2'],
  ])('at %s the bar says "%s"', async (when, label) => {
    at(when);
    await open();

    expect(screen.getByRole('progressbar', { name: label })).toBeOnTheScreen();
  });

  it('has no bar once the night is over', async () => {
    at('2026-10-31T03:00:00Z');
    await open();

    expect(screen.queryByTestId('night-progress')).not.toBeOnTheScreen();
  });
});
