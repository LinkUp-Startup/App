import { act, render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ApiError, NetworkError } from '@/api/client';
import { generatePlans, swapOptions } from '@/api/plans';
import { putSavedPlan } from '@/api/saved-plans';
import { getExchangeRates } from '@/api/currency';
import PlanResultsScreen from '@/app/plans';
import { MinGeneratingMs } from '@/features/plans/use-generate-plans';
import { MoneyProvider } from '@/features/currency/money-context';
import { getSavedPlans, savePlan } from '@/storage/saved-plans';
import type { NightPreferences, Plan } from '@/types/api';

import { tapasPlan } from './fixtures/plans';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));
jest.mock('@/api/plans', () => ({ generatePlans: jest.fn(), swapOptions: jest.fn() }));
jest.mock('@/api/saved-plans');
jest.mock('@/api/currency');
// Guest by default; the signed-in tests set a token.
const mockAuth = {
  accessToken: null as string | null,
  isPremium: false,
  // A free account, signed in: it has change tokens of its own (#449).
  freeAccount: false,
  tokensLeft: 15,
  currency: 'EUR',
};
const mockRefreshUser = jest.fn().mockResolvedValue(undefined);
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({
    accessToken: mockAuth.accessToken,
    user: mockAuth.isPremium
      ? { isPremium: true, currency: mockAuth.currency, changeTokensLeft: mockAuth.tokensLeft }
      : mockAuth.freeAccount
        ? { isPremium: false, currency: 'EUR', changeTokensLeft: mockAuth.tokensLeft }
        : null,
    refreshUser: mockRefreshUser,
  }),
}));

// No minimum time for the generating animation, so the results show straight away; one test keeps the screen's own.
const mockMinimum: { ms: number | undefined } = { ms: 0 };
jest.mock('@/features/plans/use-generate-plans', () => {
  const actual = jest.requireActual<typeof import('@/features/plans/use-generate-plans')>(
    '@/features/plans/use-generate-plans',
  );
  return {
    ...actual,
    useGeneratePlans: (
      ...[preferences, token, minimum]: Parameters<typeof actual.useGeneratePlans>
    ) => actual.useGeneratePlans(preferences, token, mockMinimum.ms ?? minimum),
  };
});

const generatePlansMock = jest.mocked(generatePlans);

const preferences: NightPreferences = {
  budgetPerPerson: 30,
  groupSize: 4,
  activities: ['dinner'],
  startTime: '2026-10-30T19:00:00.000Z',
  endTime: '2026-10-30T23:00:00.000Z',
  maxDistanceKm: 3,
  transport: ['walking'],
};

const plan: Plan = {
  id: 'p1',
  title: 'Tapas and drinks',
  summary: 'Dinner in the old town, then a cocktail bar.',
  items: [],
  estimatedCostPerPerson: 27.4,
  estimatedTotalCost: 109.6,
  totalDistanceKm: 1.25,
};

function withParams(params: { preferences?: string }) {
  const defined: Record<string, string> = {};
  if (params.preferences !== undefined) defined.preferences = params.preferences;
  jest.mocked(useLocalSearchParams).mockReturnValue(defined);
}

afterEach(() => {
  mockMinimum.ms = 0;
  jest.clearAllMocks();
  mockAuth.accessToken = null;
  mockAuth.isPremium = false;
  mockAuth.freeAccount = false;
  mockAuth.tokensLeft = 15;
  mockAuth.currency = 'EUR';
  mockRefreshUser.mockReset();
  mockRefreshUser.mockResolvedValue(undefined);
});

const ads = () => screen.queryAllByLabelText('Advertisement placeholder: ads go here');

it('shows a separate forecast on each generated plan without opening a stop', async () => {
  withParams({ preferences: JSON.stringify(preferences) });
  const wet = 'Forecast at planning · 12°C · Rain expected';
  const dry = 'Forecast at planning · 16°C · Clear';
  generatePlansMock.mockResolvedValueOnce({
    plans: [
      { ...plan, weatherSummary: wet },
      { ...plan, id: 'p2', title: 'Later drinks', weatherSummary: dry },
    ],
  });
  await render(<PlanResultsScreen />);
  expect(await screen.findByText(wet)).toBeVisible();
  expect(screen.getByText(dry)).toBeVisible();
  expect(screen.getByText('Later drinks')).toBeVisible();
});

it('keeps each forecast with its itinerary through a swap and save', async () => {
  const user = userEvent.setup();
  withParams({ preferences: JSON.stringify(preferences) });
  const [first, last] = tapasPlan.items;
  const promoted = { ...last, venue: { ...last.venue, isPromoted: true } };
  const generated = {
    ...tapasPlan,
    items: [first, promoted],
    weatherSummary: 'Forecast at planning · 12°C · Rain expected',
  };
  const alternative = {
    ...tapasPlan,
    id: 'p2',
    title: 'Early dinner',
    items: [first],
    estimatedCostPerPerson: 20,
    estimatedTotalCost: 80,
    totalDistanceKm: 0,
    weatherSummary: 'Forecast at planning · 16°C · Partly cloudy',
  };
  const replacement = {
    ...last,
    venue: { ...last.venue, id: '90', name: 'Another pub', isPromoted: false },
  };
  const swapped = {
    ...generated,
    items: [first, replacement],
    weatherSummary: 'Forecast (may be outdated) · Rain expected',
  };
  const api = jest.requireActual<typeof import('@/api/plans')>('@/api/plans');
  generatePlansMock.mockImplementationOnce(api.generatePlans);
  jest.mocked(swapOptions).mockImplementationOnce(api.swapOptions);
  const fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify({ plans: [generated, alternative] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ options: [swapped] })));
  try {
    await render(<PlanResultsScreen />);
    const stop = await screen.findByLabelText(/^Stop 2: Pub Legend \(Sponsored\)/);
    expect(screen.getByText(generated.weatherSummary)).toBeVisible();
    expect(screen.getByText(alternative.weatherSummary)).toBeVisible();
    expect(within(stop).getByText('Sponsored')).toBeVisible();
    expect(within(stop).getByText('Estimated €5.50 per person')).toBeVisible();
    expect(screen.getAllByText('Sponsored')).toHaveLength(1);
    await user.press(screen.getByRole('button', { name: 'Swap Pub Legend' }));
    await user.press(await screen.findByRole('button', { name: /^Swap to Another pub/ }));
    expect(await screen.findByLabelText(/^Stop 2: Another pub, Drinks/)).toBeOnTheScreen();
    expect(screen.queryByText(generated.weatherSummary)).toBeNull();
    expect(screen.getByText(swapped.weatherSummary)).toBeVisible();
    expect(screen.getByText(alternative.weatherSummary)).toBeVisible();
    expect(screen.queryByText(/0°C/)).toBeNull();
    expect(screen.queryByText('Sponsored')).toBeNull();
    expect(screen.queryByLabelText(/Sponsored/)).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Save Tapas and drinks' }));
    await screen.findByRole('button', { name: 'Tapas and drinks saved' });
    expect((await getSavedPlans())[0].items).toEqual(swapped.items);
    expect((await getSavedPlans())[0].weatherSummary).toBe(swapped.weatherSummary);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'http://api.test/api/plans/generate',
      'http://api.test/api/plans/swap-options',
    ]);
  } finally {
    fetchMock.mockRestore();
  }
});

it('replaces a dry forecast with the fallback when the new night has no weather', async () => {
  const user = userEvent.setup();
  const clear = 'Forecast at planning · 16°C · Clear';
  withParams({ preferences: JSON.stringify(preferences) });
  generatePlansMock
    .mockResolvedValueOnce({ plans: [{ ...tapasPlan, weatherSummary: clear }] })
    .mockResolvedValueOnce({
      plans: [
        {
          ...tapasPlan,
          id: 'next-night',
          title: 'Saturday drinks',
          weatherSummary: null,
          items: tapasPlan.items.map((item) => ({
            ...item,
            startTime: item.startTime.replace('10-30', '10-31'),
            endTime: item.endTime.replace('10-30', '10-31'),
          })),
        },
      ],
    });
  const view = await render(<PlanResultsScreen />);
  expect(await screen.findByText(clear)).toBeVisible();
  const saturday = {
    ...preferences,
    startTime: '2026-10-31T19:00:00.000Z',
    endTime: '2026-10-31T23:00:00.000Z',
  };
  withParams({ preferences: JSON.stringify(saturday) });
  await view.rerender(<PlanResultsScreen />);
  expect(await screen.findByRole('header', { name: 'Saturday drinks' })).toBeVisible();
  expect(generatePlansMock.mock.calls[1][0]).toEqual(saturday);
  expect(screen.getByText('Weather forecast unavailable')).toBeVisible();
  expect(screen.queryByText(/°C|Clear|Dry/)).toBeNull();
  expect(screen.getByText('Pub Legend')).toBeVisible();
  await user.press(screen.getByRole('button', { name: 'Change preferences' }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('discloses the promoted stop alongside ordinary generated plans', async () => {
  withParams({ preferences: JSON.stringify(preferences) });
  const [first, last] = tapasPlan.items;
  const items = [{ ...first, venue: { ...first.venue, isPromoted: true } }];
  generatePlansMock.mockResolvedValue({
    plans: [
      { ...tapasPlan, items },
      { ...plan, id: 'p2', items: [last] },
    ],
  });
  await render(<PlanResultsScreen />);

  expect(await screen.findByText('Sponsored')).toBeVisible();
  expect(screen.getAllByText('Sponsored')).toHaveLength(1);
  expect(screen.getByLabelText(/^Stop 1: Teresa Carles \(Sponsored\)/)).toBeOnTheScreen();
  expect(screen.getByLabelText(/^Stop 1: Pub Legend, Drinks/)).toBeOnTheScreen();
});

describe('ad placeholders', () => {
  it('fill the wait while the plans are generated', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockReturnValue(new Promise(() => {}));
    await render(<PlanResultsScreen />);

    expect(ads()).toHaveLength(1);
  });

  it('sit between plans, never after the last one', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({
      plans: [plan, { ...plan, id: 'p2' }, { ...plan, id: 'p3' }],
    });
    await render(<PlanResultsScreen />);

    expect(await screen.findAllByText('Tapas and drinks')).toHaveLength(3);
    expect(ads()).toHaveLength(1);
  });

  it('are not shown to premium accounts', async () => {
    mockAuth.isPremium = true;
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [plan, { ...plan, id: 'p2' }] });
    await render(<PlanResultsScreen />);

    expect(await screen.findAllByText('Tapas and drinks')).toHaveLength(2);
    expect(ads()).toHaveLength(0);
  });
});

describe('PlanResultsScreen', () => {
  it('sends the submitted preferences and shows a loading state', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockReturnValue(new Promise(() => {}));
    await render(<PlanResultsScreen />);

    expect(screen.getByText('Putting your night together…')).toBeOnTheScreen();
    // A guest sends no token.
    expect(generatePlansMock).toHaveBeenCalledWith(
      preferences,
      expect.any(AbortSignal),
      null,
      undefined,
    );
  });

  it('keeps the animation on for at least 5 seconds, even when the plans come back sooner (#413)', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      mockMinimum.ms = undefined;
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock.mockResolvedValue({ plans: [plan] });
      await render(<PlanResultsScreen />);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(MinGeneratingMs - 100);
      });
      expect(screen.getByText('Putting your night together…')).toBeOnTheScreen();
      expect(screen.queryByText('Tapas and drinks')).not.toBeOnTheScreen();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(100);
      });
      expect(screen.getByText('Tapas and drinks')).toBeOnTheScreen();
      expect(screen.queryByText('Putting your night together…')).not.toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it("sends the account's token, so a premium user's filters are accepted", async () => {
    mockAuth.accessToken = 'token-1';
    const filtered = {
      ...preferences,
      filters: { vegetarian: true, vegan: false, glutenFree: false, wheelchairAccessible: false },
    };
    withParams({ preferences: JSON.stringify(filtered) });
    generatePlansMock.mockReturnValue(new Promise(() => {}));
    await render(<PlanResultsScreen />);

    expect(generatePlansMock).toHaveBeenCalledWith(
      filtered,
      expect.any(AbortSignal),
      'token-1',
      undefined,
    );
  });

  it('shows the generated plans', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [plan, { ...plan, id: 'p2', items: [] }] });
    await render(<PlanResultsScreen />);

    expect(await screen.findAllByText('Tapas and drinks')).toHaveLength(2);
    expect(screen.getAllByText('0 stops')).toHaveLength(2);
    expect(screen.getAllByText('1.3 km total')).toHaveLength(2);
    expect(screen.getAllByText('Estimated per person: €27.40')).toHaveLength(2);
    expect(screen.getAllByText('Estimated total for the group: €109.60')).toHaveLength(2);
    // The heading names how many plans were found, and for how many people.
    expect(screen.getByText("Tonight's Curated Routes")).toBeOnTheScreen();
    expect(screen.getByText('Budget / person: €30')).toBeOnTheScreen();
    expect(screen.getByText(/^2 plans found for a group of /)).toBeOnTheScreen();
  });

  it('shows a premium user every price, and the budget, in the chosen currency (#318)', async () => {
    mockAuth.isPremium = true;
    mockAuth.currency = 'USD';
    jest.mocked(getExchangeRates).mockResolvedValue({
      base: 'EUR',
      date: '2026-12-11',
      rates: { EUR: 1, USD: 1.0801 },
    });
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [plan] });
    await render(
      <MoneyProvider>
        <PlanResultsScreen />
      </MoneyProvider>,
    );

    // €27.40 per person and €109.60 for the group; €30 budget.
    expect(await screen.findByText('Estimated per person: US$29.59')).toBeOnTheScreen();
    expect(screen.getByText('Estimated total for the group: US$118.38')).toBeOnTheScreen();
    expect(screen.getByText('Budget / person: US$32.40')).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Prices in US dollar, converted from euros at the European Central Bank's rate of 11 Dec. Venues charge in euros.",
      ),
    ).toBeOnTheScreen();
  });

  it('says nothing about conversion while prices are in euros', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [plan] });
    await render(<PlanResultsScreen />);

    expect(await screen.findByText('Budget / person: €30')).toBeOnTheScreen();
    expect(screen.queryByText(/converted from euros/)).not.toBeOnTheScreen();
  });

  it('shows each generated plan with its own venue prices and backend total', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({
      plans: [
        tapasPlan,
        {
          ...tapasPlan,
          id: 'different',
          title: 'A free night',
          estimatedCostPerPerson: 0,
          estimatedTotalCost: 0,
          items: [{ ...tapasPlan.items[0], estimatedCostPerPerson: 0 }],
        },
      ],
    });
    await render(<PlanResultsScreen />);
    expect(await screen.findByText('Estimated total for the group: €102.00')).toBeOnTheScreen();
    expect(screen.getByText('Estimated total for the group: €0.00')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €20.00 per person')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €5.50 per person')).toBeOnTheScreen();
    expect(screen.getByText('910 m from the previous stop')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €0.00 per person')).toBeOnTheScreen();
  });

  it('explains when no plans match', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [] });
    await render(<PlanResultsScreen />);

    expect(await screen.findByText(/No plans match these preferences/)).toBeOnTheScreen();
  });

  it('explains premium when the server refuses the advanced filters', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockRejectedValue(
      new ApiError(403, JSON.stringify({ status: 403, code: 'premium_required' })),
    );
    await render(<PlanResultsScreen />);

    expect(await screen.findByText("Couldn't generate plans")).toBeOnTheScreen();
    expect(screen.getByText(/Advanced filters are part of premium/)).toBeOnTheScreen();
  });

  it('shows an error and retries', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock
      .mockRejectedValueOnce(new NetworkError('down'))
      .mockResolvedValueOnce({ plans: [plan] });
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    expect(await screen.findByText("Couldn't generate plans")).toBeOnTheScreen();
    expect(screen.getByText(/Can't reach LinkUp/)).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(generatePlansMock).toHaveBeenCalledTimes(2);
  });

  it('shows validation errors returned by the API', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockRejectedValue(
      new ApiError(400, JSON.stringify({ errors: { x: ['Pick at least one activity.'] } })),
    );
    await render(<PlanResultsScreen />);

    expect(await screen.findByText(/Pick at least one activity\./)).toBeOnTheScreen();
  });

  it.each([
    ['no_candidates', 0, 'No venues match the selected preferences. A plan cannot be generated.'],
    [
      'insufficient_candidates',
      1,
      'Only 1 matching venue was found; at least 3 are needed to build a plan.',
    ],
  ])('explains %s and lets the user change preferences', async (code, count, detail) => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockRejectedValue(
      new ApiError(
        422,
        JSON.stringify({
          status: 422,
          code,
          candidateCount: count,
          minimumRequired: 3,
          detail,
          suggestion:
            'Try different activities or a wider time window, and check that a transport option is selected.',
        }),
      ),
    );
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    expect(
      await screen.findByText(/Try different activities or a wider time window/),
    ).toBeOnTheScreen();
    expect(screen.getByText(new RegExp(detail))).toBeOnTheScreen();
    expect(screen.queryByText(/Something went wrong on our side/)).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Change preferences' }));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(generatePlansMock).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, 'not json'])(
    'asks for preferences when the parameter is %p',
    async (value) => {
      withParams({ preferences: value });
      await render(<PlanResultsScreen />);

      expect(screen.getByText('Fill in your preferences first to get plans.')).toBeOnTheScreen();
      expect(generatePlansMock).not.toHaveBeenCalled();
    },
  );

  it('navigates back or to saved plans', async () => {
    withParams({});
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    await user.press(screen.getByRole('button', { name: 'Change preferences' }));
    await user.press(screen.getByRole('button', { name: 'View my plans' }));

    expect(router.back).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith('/saved');
  });

  it('cancels the request when leaving the screen', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockReturnValue(new Promise(() => {}));
    const { unmount } = await render(<PlanResultsScreen />);
    const signal = generatePlansMock.mock.calls[0][1] as AbortSignal;

    await unmount();

    expect(signal.aborted).toBe(true);
  });

  it('swaps a stop with what the screen knows about the night, and lets the new version be saved', async () => {
    const withStart = { ...preferences, startLocation: { latitude: 41.6, longitude: 0.6 } };
    withParams({ preferences: JSON.stringify(withStart) });
    generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
    const swapped: Plan = {
      ...tapasPlan,
      items: [
        {
          ...tapasPlan.items[0],
          venue: { ...tapasPlan.items[0].venue, id: '30', name: 'Casa Pepe' },
        },
        tapasPlan.items[1],
      ],
    };
    jest.mocked(swapOptions).mockResolvedValue({ options: [swapped] });
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));
    await screen.findByRole('button', { name: 'Tapas and drinks saved' });
    await user.press(screen.getByRole('button', { name: 'Swap Teresa Carles' }));
    await user.press(await screen.findByRole('button', { name: /^Swap to Casa Pepe/ }));

    expect(swapOptions).toHaveBeenCalledWith(
      {
        plan: tapasPlan,
        stopIndex: 0,
        budgetPerPerson: 30,
        groupSize: 4,
        startLocation: { latitude: 41.6, longitude: 0.6 },
      },
      expect.any(AbortSignal),
    );
    expect(await screen.findByLabelText(/^Stop 1: Casa Pepe,/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save Tapas and drinks' })).toBeEnabled();
  });

  it('closes the swap without changing the plan', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
    jest.mocked(swapOptions).mockResolvedValue({ options: [] });
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    await user.press(await screen.findByRole('button', { name: 'Swap Teresa Carles' }));
    await user.press(await screen.findByRole('button', { name: 'Keep this stop' }));

    expect(screen.queryByRole('button', { name: 'Keep this stop' })).not.toBeOnTheScreen();
    expect(screen.getByLabelText(/^Stop 1: Teresa Carles,/)).toBeOnTheScreen();
  });

  it('saves a plan on the device and marks it saved', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({
      plans: [tapasPlan, { ...tapasPlan, id: 'p2', title: 'Other' }],
    });
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));

    expect(await screen.findByRole('button', { name: 'Tapas and drinks saved' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save Other' })).toBeEnabled();
    expect((await getSavedPlans()).map((p) => p.id)).toEqual(['p1']);
  });

  it('shows plans that were saved before as saved', async () => {
    await savePlan(tapasPlan);
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
    await render(<PlanResultsScreen />);

    expect(await screen.findByRole('button', { name: 'Tapas and drinks saved' })).toBeDisabled();
  });

  it('says so when saving fails', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
    const storage = jest.requireMock<{ setItem: jest.Mock }>(
      '@react-native-async-storage/async-storage',
    );
    storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));

    expect(await screen.findByText("Couldn't save this plan. Try again.")).toBeOnTheScreen();
  });

  describe('when signed in', () => {
    beforeEach(() => {
      mockAuth.accessToken = 'token-1';
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
    });

    it('says when a free account is full, keeps the plan on the phone and offers premium', async () => {
      jest
        .mocked(putSavedPlan)
        .mockRejectedValue(
          new ApiError(409, JSON.stringify({ code: 'saved_plan_limit', limit: 20 })),
        );
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));

      expect(
        await screen.findByText(/Saved on this phone only: free accounts keep up to 20 plans/),
      ).toBeOnTheScreen();
      expect(screen.queryByText(/when we can reach it/)).not.toBeOnTheScreen();
      expect((await getSavedPlans()).map((p) => p.id)).toEqual([tapasPlan.id]);
      await user.press(screen.getByRole('link', { name: 'Go premium to keep every plan' }));
      expect(router.navigate).toHaveBeenCalledWith('/account');
    });

    it('saves the plan to the account as well and marks the device copy as synced', async () => {
      jest.mocked(putSavedPlan).mockResolvedValue({
        plan: tapasPlan,
        savedAt: '2026-10-30T12:00:00.000Z',
        shareUrl: null,
      });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));

      expect(await screen.findByRole('button', { name: 'Tapas and drinks saved' })).toBeDisabled();
      expect(putSavedPlan).toHaveBeenCalledWith('token-1', tapasPlan);
      expect(await getSavedPlans()).toEqual([
        { ...tapasPlan, savedAt: '2026-10-30T12:00:00.000Z', synced: true },
      ]);
      expect(screen.queryByText(/Saved on this device/)).toBeNull();
    });

    it('keeps the plan on the device and says so when the account cannot be reached', async () => {
      jest.mocked(putSavedPlan).mockRejectedValue(new NetworkError('offline'));
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));

      expect(await screen.findByRole('button', { name: 'Tapas and drinks saved' })).toBeDisabled();
      expect(
        screen.getByText(/Saved on this device\. It will be added to your account/),
      ).toBeOnTheScreen();
      const [stored] = await getSavedPlans();
      expect(stored.id).toBe('p1');
      expect(stored.synced).toBeUndefined();
    });
  });

  describe('plans made again with a tweak (#361)', () => {
    /** Presses one of the tweak buttons under the plans. */
    async function pressTweak(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.press(await screen.findByRole('button', { name }));
    }
    const cheaperPlan: Plan = { ...tapasPlan, id: 'p9', title: 'Budget bites' };

    it('offers less walking, cheaper and something different under the plans', async () => {
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
      await render(<PlanResultsScreen />);

      expect(await screen.findByText('Not quite right?')).toBeOnTheScreen();
      for (const name of ['Less walking', 'Cheaper', 'Something different']) {
        expect(screen.getByRole('button', { name }).props.accessibilityHint).toBe(
          'Makes new plans',
        );
      }
    });

    describe('change tokens (#449, #450)', () => {
      const guestLimit = 'You have no changes left. Go premium for 15 changes a month.';
      const usedUp = 'You used all your changes this month. They come back next month.';
      const buttons = ['Less walking', 'Cheaper', 'Something different'];

      /** The account's count after the change, as the API would report it when the app fetches the account again. */
      function spendOnRefresh() {
        mockRefreshUser.mockImplementation(async () => {
          mockAuth.tokensLeft = Math.max(0, mockAuth.tokensLeft - 1);
        });
      }

      it('lets a guest change the plans once, then offers premium instead of the buttons', async () => {
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock
          .mockResolvedValueOnce({ plans: [tapasPlan] })
          .mockResolvedValueOnce({ plans: [cheaperPlan] });
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);
        expect(await screen.findByText('Changes left: 1')).toBeOnTheScreen();
        expect(screen.queryByText(guestLimit)).not.toBeOnTheScreen();

        await pressTweak(user, 'Cheaper');

        expect(await screen.findByText(guestLimit)).toBeOnTheScreen();
        expect(screen.getByText('Changes left: 0')).toBeOnTheScreen();
        for (const name of buttons) {
          expect(screen.queryByRole('button', { name })).not.toBeOnTheScreen();
        }
        await user.press(screen.getByRole('link', { name: 'Go premium' }));
        expect(router.navigate).toHaveBeenCalledWith('/account');
        expect(generatePlansMock).toHaveBeenCalledTimes(2);
        expect(mockRefreshUser).not.toHaveBeenCalled(); // a guest has no account to read
      });

      it('counts a change that found nothing better, since it still asked the AI', async () => {
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock
          .mockResolvedValueOnce({ plans: [tapasPlan] })
          .mockResolvedValueOnce({ plans: [], nothingBetter: true });
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);

        await pressTweak(user, 'Something different');

        expect(await screen.findByText(guestLimit)).toBeOnTheScreen();
      });

      it('shows a free account the tokens it has and reads them from the account after a change', async () => {
        mockAuth.accessToken = 'token-1';
        mockAuth.freeAccount = true;
        mockAuth.tokensLeft = 1;
        spendOnRefresh();
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock
          .mockResolvedValueOnce({ plans: [tapasPlan] })
          .mockResolvedValueOnce({ plans: [cheaperPlan] });
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);
        expect(await screen.findByText('Changes left: 1')).toBeOnTheScreen();

        await pressTweak(user, 'Cheaper');

        expect(await screen.findByText(guestLimit)).toBeOnTheScreen();
        expect(mockRefreshUser).toHaveBeenCalledTimes(1);
        await user.press(screen.getByRole('link', { name: 'Go premium' }));
        expect(router.navigate).toHaveBeenCalledWith('/account');
      });

      it('goes by the tokens of the account, not by the changes made on this screen', async () => {
        mockAuth.accessToken = 'token-1';
        mockAuth.freeAccount = true;
        mockAuth.tokensLeft = 0; // spent on another set of plans this month
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
        await render(<PlanResultsScreen />);

        expect(await screen.findByText(guestLimit)).toBeOnTheScreen();
        for (const name of buttons) {
          expect(screen.queryByRole('button', { name })).not.toBeOnTheScreen();
        }
      });

      it('lets a premium account keep changing the plans while it has tokens, counting them down', async () => {
        mockAuth.accessToken = 'token-1';
        mockAuth.isPremium = true;
        spendOnRefresh();
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);
        expect(await screen.findByText('Changes left: 15')).toBeOnTheScreen();

        await pressTweak(user, 'Cheaper');
        expect(await screen.findByText('Changes left: 14')).toBeOnTheScreen();
        await pressTweak(user, 'Less walking');
        expect(await screen.findByText('Changes left: 13')).toBeOnTheScreen();
        await pressTweak(user, 'Something different');
        expect(await screen.findByText('Changes left: 12')).toBeOnTheScreen();

        expect(screen.queryByText(guestLimit)).not.toBeOnTheScreen();
        const sent = generatePlansMock.mock.calls
          .slice(1)
          .map(([, , , tweak]) => tweak?.tweaksUsed);
        expect(sent).toEqual([0, 1, 2]);
      });

      it('tells a premium account with no tokens left that they come back next month, without offering premium', async () => {
        mockAuth.accessToken = 'token-1';
        mockAuth.isPremium = true;
        mockAuth.tokensLeft = 1;
        spendOnRefresh();
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock
          .mockResolvedValueOnce({ plans: [tapasPlan] })
          .mockResolvedValueOnce({ plans: [cheaperPlan] });
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);

        await pressTweak(user, 'Cheaper');

        expect(await screen.findByText(usedUp)).toBeOnTheScreen();
        expect(screen.getByText('Changes left: 0')).toBeOnTheScreen();
        expect(screen.queryByRole('link', { name: 'Go premium' })).not.toBeOnTheScreen();
        expect(screen.queryByText(guestLimit)).not.toBeOnTheScreen();
      });

      it('reads the account again when a change fails, since the token goes back', async () => {
        mockAuth.accessToken = 'token-1';
        mockAuth.freeAccount = true;
        mockAuth.tokensLeft = 1;
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock
          .mockResolvedValueOnce({ plans: [tapasPlan] })
          .mockRejectedValueOnce(new ApiError(502, '{}'));
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);

        await pressTweak(user, 'Cheaper');

        expect(await screen.findByText("Couldn't generate plans")).toBeOnTheScreen();
        await waitFor(() => expect(mockRefreshUser).toHaveBeenCalledTimes(1));
      });

      it('explains a refusal from the API when the app and the account disagree', async () => {
        mockAuth.accessToken = 'token-1';
        mockAuth.isPremium = true;
        withParams({ preferences: JSON.stringify(preferences) });
        generatePlansMock
          .mockResolvedValueOnce({ plans: [tapasPlan] })
          .mockRejectedValueOnce(
            new ApiError(403, JSON.stringify({ status: 403, code: 'change_tokens_used_up' })),
          );
        const user = userEvent.setup();
        await render(<PlanResultsScreen />);

        await pressTweak(user, 'Cheaper');

        expect(await screen.findByText(usedUp)).toBeOnTheScreen();
      });
    });

    it('asks for cheaper plans without the venues already shown, then shows the new plans', async () => {
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock
        .mockResolvedValueOnce({ plans: [tapasPlan] })
        .mockResolvedValueOnce({ plans: [cheaperPlan] });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, 'Cheaper');

      expect(generatePlansMock).toHaveBeenCalledTimes(2);
      expect(generatePlansMock).toHaveBeenLastCalledWith(preferences, expect.anything(), null, {
        tweak: 'cheaper',
        avoidVenueIds: ['22', '6'],
        // What the plans on screen cost and walk, so the new ones have to beat them.
        shownCostPerPerson: 25.5,
        shownWalkingKm: 0.91,
        tweaksUsed: 0,
      });
      expect(await screen.findByText('Budget bites')).toBeOnTheScreen();
      expect(screen.queryByText('Tapas and drinks')).not.toBeOnTheScreen();
    });

    it('remembers the venues of every round, not only the plans on screen', async () => {
      mockAuth.isPremium = true;
      withParams({ preferences: JSON.stringify(preferences) });
      const second: Plan = {
        ...cheaperPlan,
        items: [{ ...tapasPlan.items[0], venue: { ...tapasPlan.items[0].venue, id: '40' } }],
      };
      generatePlansMock
        .mockResolvedValueOnce({ plans: [tapasPlan] })
        .mockResolvedValueOnce({ plans: [second] })
        .mockResolvedValueOnce({ plans: [tapasPlan] });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, 'Cheaper');
      await pressTweak(user, 'Cheaper');

      // Tapas's venues from the first round, and the one of the second round.
      const [, , , avoided] = generatePlansMock.mock.calls[2];
      expect(avoided?.avoidVenueIds).toEqual(['22', '6', '40']);
    });

    it('starts fresh for something different: only the plans on screen, none of the numbers or earlier venues', async () => {
      mockAuth.isPremium = true;
      withParams({ preferences: JSON.stringify(preferences) });
      const second: Plan = {
        ...cheaperPlan,
        items: [{ ...tapasPlan.items[0], venue: { ...tapasPlan.items[0].venue, id: '40' } }],
      };
      generatePlansMock
        .mockResolvedValueOnce({ plans: [tapasPlan] })
        .mockResolvedValueOnce({ plans: [second] })
        .mockResolvedValueOnce({ plans: [tapasPlan] });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, 'Cheaper');
      await pressTweak(user, 'Something different');

      expect(generatePlansMock).toHaveBeenLastCalledWith(preferences, expect.anything(), null, {
        tweak: 'different',
        // The one plan on screen only, not the venues of the first round too.
        avoidVenueIds: ['40'],
        tweaksUsed: 1,
      });
    });

    it('never sends more than 30 venues to avoid, dropping the oldest', async () => {
      mockAuth.isPremium = true;
      withParams({ preferences: JSON.stringify(preferences) });
      const manyVenues = (from: number): Plan => ({
        ...tapasPlan,
        items: Array.from({ length: 20 }, (_, i) => ({
          ...tapasPlan.items[0],
          venue: { ...tapasPlan.items[0].venue, id: String(from + i) },
        })),
      });
      generatePlansMock
        .mockResolvedValueOnce({ plans: [manyVenues(100)] })
        .mockResolvedValueOnce({ plans: [manyVenues(200)] })
        .mockResolvedValueOnce({ plans: [cheaperPlan] });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, 'Cheaper');
      await pressTweak(user, 'Cheaper');

      const [, , , avoided] = generatePlansMock.mock.calls[2];
      expect(avoided?.avoidVenueIds).toHaveLength(30);
      expect(avoided?.avoidVenueIds?.at(-1)).toBe('219');
      expect(avoided?.avoidVenueIds).not.toContain('100');
    });

    it.each([
      ['Cheaper', "We couldn't find anything cheaper than these plans."],
      ['Less walking', "We couldn't find anything with a shorter walk than these plans."],
      [
        'Something different',
        "We couldn't find different plans this time, so these are the plans you had.",
      ],
    ])('says so when %s found nothing better', async (name, note) => {
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock
        .mockResolvedValueOnce({ plans: [tapasPlan] })
        .mockResolvedValueOnce({ plans: [cheaperPlan], nothingBetter: true });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);
      expect(screen.queryByText(note)).not.toBeOnTheScreen();

      await pressTweak(user, name);

      expect(await screen.findByText(note)).toBeOnTheScreen();
      // The plans that are no better are not shown: the person keeps the ones they had.
      expect(screen.getByText('Tapas and drinks')).toBeOnTheScreen();
      expect(screen.queryByText('Budget bites')).not.toBeOnTheScreen();
    });

    it.each([
      ['Cheaper', 'These cost less than before, but walk a bit more.'],
      ['Less walking', 'These walk less than before, but cost a bit more.'],
    ])('says what %s costs when the new plans are only better at one thing', async (name, note) => {
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock
        .mockResolvedValueOnce({ plans: [tapasPlan] })
        .mockResolvedValueOnce({ plans: [cheaperPlan], tradeOff: true });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, name);

      // The new plans are shown, with the note: they do beat the ones before at what was asked.
      expect(await screen.findByText(note)).toBeOnTheScreen();
      expect(screen.getByText('Budget bites')).toBeOnTheScreen();
    });

    it('does not say nothing was better when something was', async () => {
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock
        .mockResolvedValueOnce({ plans: [tapasPlan] })
        .mockResolvedValueOnce({ plans: [cheaperPlan], nothingBetter: null });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, 'Cheaper');

      expect(await screen.findByText('Budget bites')).toBeOnTheScreen();
      expect(screen.queryByText(/couldn't find anything cheaper/)).not.toBeOnTheScreen();
    });

    it.each([
      ['Less walking', 'lessWalking'],
      ['Something different', 'different'],
    ])('%s asks for the %s tweak', async (name, tweak) => {
      withParams({ preferences: JSON.stringify(preferences) });
      generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
      const user = userEvent.setup();
      await render(<PlanResultsScreen />);

      await pressTweak(user, name);

      expect(generatePlansMock).toHaveBeenLastCalledWith(
        preferences,
        expect.anything(),
        null,
        expect.objectContaining({ tweak }),
      );
    });
  });

  it('does not call the account when saving as a guest', async () => {
    withParams({ preferences: JSON.stringify(preferences) });
    generatePlansMock.mockResolvedValue({ plans: [tapasPlan] });
    const user = userEvent.setup();
    await render(<PlanResultsScreen />);

    await user.press(await screen.findByRole('button', { name: 'Save Tapas and drinks' }));

    expect(await screen.findByRole('button', { name: 'Tapas and drinks saved' })).toBeDisabled();
    expect(putSavedPlan).not.toHaveBeenCalled();
  });
});
