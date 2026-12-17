import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { listReceivedPlans } from '@/api/received-plans';
import { listSavedPlans } from '@/api/saved-plans';
import { getExchangeRates } from '@/api/currency';
import SavedPlansScreen from '@/app/(tabs)/saved';
import { MoneyProvider } from '@/features/currency/money-context';
import { getSavedPlans, removePlan, savePlan } from '@/storage/saved-plans';

import { tapasPlan } from './fixtures/plans';

// useFocusEffect runs on mount, and again when a test calls `refocus()` (the tab being shown again).
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  type MockEffect = () => void | (() => void);
  const focused = new Set<MockEffect>();
  return {
    router: { navigate: jest.fn(), push: jest.fn() },
    useFocusEffect: (effect: MockEffect) =>
      useEffect(() => {
        focused.add(effect);
        const cleanup = effect();
        return () => {
          focused.delete(effect);
          if (typeof cleanup === 'function') cleanup();
        };
      }, [effect]),
    __refocus: () => focused.forEach((effect) => effect()),
  };
});
const refocus = () => jest.requireMock<{ __refocus: () => void }>('expo-router').__refocus();

jest.mock('@/api/saved-plans');
jest.mock('@/api/received-plans');
jest.mock('@/api/currency');
// Guest by default; the signed-in tests set a token.
const mockAuth = { accessToken: null as string | null, isPremium: false, currency: 'EUR' };
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({
    accessToken: mockAuth.accessToken,
    // Signed in means a user: free unless the test makes it premium.
    user:
      mockAuth.accessToken || mockAuth.isPremium
        ? { isPremium: mockAuth.isPremium, currency: mockAuth.currency }
        : null,
  }),
}));

/** Opens the Past tab, where nights that are over are (#409). The fixture's night, 30 October 2026, is one. */
async function openPast() {
  await fireEvent.press(await screen.findByRole('tab', { name: /^Past,/ }));
}

afterEach(() => {
  jest.clearAllMocks();
  mockAuth.accessToken = null;
  mockAuth.isPremium = false;
  mockAuth.currency = 'EUR';
});

describe('SavedPlansScreen', () => {
  it('keeps the forecast visible and accessible on a saved plan', async () => {
    const weatherSummary = 'Forecast at planning · 16°C · Partly cloudy';
    await savePlan({ ...tapasPlan, weatherSummary });
    await render(<SavedPlansScreen />);
    // 30 October is over, so the plan is under Past (#409)
    await openPast();
    expect(await screen.findByText(weatherSummary)).toBeVisible();
    // Part of the button's name, so it is read with the plan and not as a hint about what pressing does.
    expect(screen.getByRole('button', { name: /^Open Tapas and drinks/ })).toHaveProp(
      'accessibilityLabel',
      expect.stringContaining(weatherSummary),
    );
  });

  it('is called My plans (#408)', async () => {
    await render(<SavedPlansScreen />);

    expect(await screen.findByText('My plans')).toBeOnTheScreen();
    expect(screen.queryByText('Saved plans')).not.toBeOnTheScreen();
  });

  it('keeps the sponsored venue identifiable in the saved route', async () => {
    const [first, last] = tapasPlan.items;
    await savePlan({
      ...tapasPlan,
      items: [first, { ...last, venue: { ...last.venue, isPromoted: true } }],
    });
    await render(<SavedPlansScreen />);
    await openPast();
    expect(await screen.findByText(/Teresa Carles.*Pub Legend \(Sponsored\)/)).toBeVisible();
    expect(
      screen.getByRole('button', { name: /Open Tapas and drinks, .*Pub Legend \(Sponsored\)/ }),
    ).toBeOnTheScreen();
  });

  describe('ad placeholder', () => {
    const ads = () => screen.queryAllByLabelText('Advertisement placeholder: ads go here');

    it('shows one in the saved list for a free user, and none when nothing is saved', async () => {
      const { unmount } = await render(<SavedPlansScreen />);
      expect(await screen.findByText('Nothing saved yet')).toBeOnTheScreen();
      expect(ads()).toHaveLength(0);
      unmount();

      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);
      await openPast();
      expect(await screen.findByRole('button', { name: /Tapas and drinks/ })).toBeOnTheScreen();
      expect(ads()).toHaveLength(1);
    });

    it('is not shown to a premium account', async () => {
      mockAuth.isPremium = true;
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);
      await openPast();

      expect(await screen.findByRole('button', { name: /Tapas and drinks/ })).toBeOnTheScreen();
      expect(ads()).toHaveLength(0);
    });
  });

  describe('Tonight mode', () => {
    afterEach(() => jest.useRealTimers());

    const at = (iso: string) =>
      jest.useFakeTimers({ now: new Date(iso), doNotFake: ['nextTick', 'setImmediate'] });
    const tonightMode = () => screen.queryByLabelText('Tonight mode');

    /** The same night three hours later: drinks from 22:30 to 01:00 UTC. */
    const laterPlan = {
      ...tapasPlan,
      id: 'p2',
      title: 'Late drinks',
      items: [
        {
          ...tapasPlan.items[1],
          startTime: '2026-10-30T22:30:00Z',
          endTime: '2026-10-31T01:00:00Z',
        },
      ],
    };

    it('shows Tonight mode at the top on the day of a plan, without pressing anything', async () => {
      at('2026-10-30T18:00:00Z');
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);

      const tonight = await screen.findByLabelText('Tonight mode');
      expect(within(tonight).getByRole('header', { name: 'Tonight' })).toBeOnTheScreen();
      expect(within(tonight).getByText('Tapas and drinks')).toBeOnTheScreen();
      expect(within(tonight).getByText('First stop')).toBeOnTheScreen();
      expect(within(tonight).getByText('In 1 h 30 min')).toBeOnTheScreen();
      expect(
        within(tonight).getByRole('button', { name: 'Walk there to Teresa Carles' }),
      ).toBeOnTheScreen();
      // Above everything else, and no button to open it any more
      const [first] = screen.getAllByLabelText(/^(Tonight mode|Open Tapas and drinks)/);
      expect(first).toBe(tonight);
      expect(screen.queryByRole('button', { name: /^Tonight:/ })).not.toBeOnTheScreen();
      // The plan is still in the list too
      expect(screen.getByRole('button', { name: /^Open Tapas and drinks/ })).toBeOnTheScreen();
    });

    it('follows the night: at a stop, then on the way to the next', async () => {
      at('2026-10-30T20:59:50Z');
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);
      expect(await screen.findByText("You're at")).toBeOnTheScreen();
      expect(screen.getByText(/1 min left$/)).toBeOnTheScreen();

      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });

      expect(screen.getByText('On the way to')).toBeOnTheScreen();
    });

    it('shows the plan starting soonest when two are on tonight', async () => {
      at('2026-10-30T18:00:00Z');
      await savePlan(laterPlan);
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);

      const tonight = await screen.findByLabelText('Tonight mode');
      expect(within(tonight).getByText('Tapas and drinks')).toBeOnTheScreen();
      expect(within(tonight).queryByText('Late drinks')).not.toBeOnTheScreen();
    });

    it.each([
      ['two days before', '2026-10-28T18:00:00Z', false],
      ['on another day after', '2026-11-05T18:00:00Z', true],
      ['once the last stop is over', '2026-10-30T22:46:00Z', true],
    ])('is not shown %s', async (_, iso, past) => {
      at(iso);
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);
      if (past) await openPast();

      expect(
        await screen.findByRole('button', { name: /^Open Tapas and drinks/ }),
      ).toBeOnTheScreen();
      expect(tonightMode()).not.toBeOnTheScreen();
    });

    it('goes away when the night ends while it is open', async () => {
      at('2026-10-30T22:44:50Z');
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);
      expect(await screen.findByLabelText('Tonight mode')).toBeOnTheScreen();

      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });

      expect(tonightMode()).not.toBeOnTheScreen();
    });
  });

  describe('coming and past nights', () => {
    afterEach(() => jest.useRealTimers());

    const novemberPlan = {
      ...tapasPlan,
      id: 'p2',
      title: 'Cocktails in November',
      items: tapasPlan.items.map((item) => ({
        ...item,
        startTime: item.startTime.replace('2026-10-30', '2026-11-20'),
        endTime: item.endTime.replace('2026-10-30', '2026-11-20'),
      })),
    };

    const atNoon = (day: string) =>
      jest.useFakeTimers({
        now: new Date(`${day}T12:00:00Z`),
        doNotFake: ['nextTick', 'setImmediate'],
      });
    const shownPlans = () =>
      screen
        .queryAllByRole('button', { name: /^Open / })
        .map((el) => String(el.props.accessibilityLabel).split(', ')[0]);

    it('shows the nights to come in Current and the ones that are over in Past (#409)', async () => {
      // Between the two nights: 30 October is over, 20 November is coming.
      atNoon('2026-11-05');
      await savePlan(tapasPlan);
      await savePlan(novemberPlan);
      await render(<SavedPlansScreen />);

      expect(await screen.findByRole('tab', { name: 'Current, 1 plan' })).toBeSelected();
      expect(screen.getByRole('tab', { name: 'Past, 1 plan' })).not.toBeSelected();
      expect(shownPlans()).toEqual(['Open Cocktails in November']);

      await openPast();

      expect(screen.getByRole('tab', { name: 'Current, 1 plan' })).not.toBeSelected();
      expect(shownPlans()).toEqual(['Open Tapas and drinks']);
      // A night that is over still opens like any saved plan.
      await fireEvent.press(screen.getByRole('button', { name: /^Open Tapas and drinks/ }));
      expect(router.push).toHaveBeenCalledWith({
        pathname: '/saved-plan/[id]',
        params: { id: 'p1' },
      });
    });

    it('keeps tonight in Current until its last stop ends', async () => {
      jest.useFakeTimers({
        now: new Date('2026-10-30T22:44:00Z'),
        doNotFake: ['nextTick', 'setImmediate'],
      });
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);

      expect(await screen.findByRole('tab', { name: 'Current, 1 plan' })).toBeSelected();
      expect(shownPlans()).toEqual(['Open Tapas and drinks']);
    });

    it('lists the nights to come soonest first and the ones that are over most recent first', async () => {
      atNoon('2026-11-05');
      const on = (id: string, day: string) => ({
        ...tapasPlan,
        id,
        title: id,
        items: tapasPlan.items.map((item) => ({
          ...item,
          startTime: item.startTime.replace('2026-10-30', day),
          endTime: item.endTime.replace('2026-10-30', day),
        })),
      });
      for (const plan of [
        on('Oct 20', '2026-10-20'),
        on('Dec 1', '2026-12-01'),
        on('Oct 30', '2026-10-30'),
        on('Nov 10', '2026-11-10'),
      ])
        await savePlan(plan);
      await render(<SavedPlansScreen />);

      await screen.findByRole('tab', { name: 'Current, 2 plans' });
      expect(shownPlans()).toEqual(['Open Nov 10', 'Open Dec 1']);
      await openPast();
      expect(shownPlans()).toEqual(['Open Oct 30', 'Open Oct 20']);
    });

    it('says when nothing is coming up, and points to planning a night', async () => {
      atNoon('2026-12-04');
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);

      expect(await screen.findByText('Nothing coming up')).toBeOnTheScreen();
      expect(screen.getByText(/No nights coming up/)).toBeOnTheScreen();
      expect(shownPlans()).toEqual([]);
      await fireEvent.press(screen.getByRole('button', { name: 'Plan a night' }));
      expect(router.navigate).toHaveBeenCalledWith('/');
      // The night that is over is still there, in Past.
      await openPast();
      expect(shownPlans()).toEqual(['Open Tapas and drinks']);
    });

    it('says when no night is over yet', async () => {
      atNoon('2026-11-05');
      await savePlan(novemberPlan);
      await render(<SavedPlansScreen />);

      await openPast();

      expect(await screen.findByText('No past nights yet')).toBeOnTheScreen();
      expect(screen.getByText(/once their night is over/)).toBeOnTheScreen();
      expect(shownPlans()).toEqual([]);
      expect(screen.queryByRole('button', { name: 'Plan a night' })).not.toBeOnTheScreen();
      expect(screen.queryAllByLabelText('Advertisement placeholder: ads go here')).toHaveLength(0);
    });

    it('stays on the tab you picked when the screen is shown again', async () => {
      atNoon('2026-11-05');
      await savePlan(tapasPlan);
      await render(<SavedPlansScreen />);
      await openPast();

      await act(async () => refocus());

      expect(await screen.findByRole('tab', { name: 'Past, 1 plan' })).toBeSelected();
      expect(shownPlans()).toEqual(['Open Tapas and drinks']);
    });
  });

  it('explains how to save a plan when there are none', async () => {
    const user = userEvent.setup();
    await render(<SavedPlansScreen />);

    expect(await screen.findByText(/No saved plans yet/)).toBeOnTheScreen();
    expect(screen.getByText('Nothing saved yet')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Current, 0 plans' })).toBeSelected();
    await user.press(screen.getByRole('button', { name: 'Plan a night' }));
    expect(router.navigate).toHaveBeenCalledWith('/');
  });

  it('lists saved plans and opens one', async () => {
    await savePlan(tapasPlan);
    const user = userEvent.setup();
    await render(<SavedPlansScreen />);
    await openPast();

    await user.press(await screen.findByRole('button', { name: /^Open Tapas and drinks/ }));

    // The card shows when the night is, the route, how big it is and what it costs.
    expect(screen.getByText('Fri 30 Oct')).toBeOnTheScreen();
    expect(screen.getByText('Teresa Carles  →  Pub Legend')).toBeOnTheScreen();
    expect(screen.getByText('2 stops')).toBeOnTheScreen();
    expect(screen.getByText('910 m total')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €25.50 per person')).toBeOnTheScreen();
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/saved-plan/[id]',
      params: { id: 'p1' },
    });
  });

  it('leaves opening a shared link to the Account tab', async () => {
    await render(<SavedPlansScreen />);

    await screen.findByText('Nothing saved yet');
    expect(screen.queryByRole('button', { name: /^Open a shared link/ })).not.toBeOnTheScreen();
  });

  it('offers guests to log in so their plans are kept on the account', async () => {
    const user = userEvent.setup();
    await render(<SavedPlansScreen />);

    expect(await screen.findByText(/Log in to keep your saved plans/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Log in' }));
    expect(router.push).toHaveBeenCalledWith('/login');
    expect(listSavedPlans).not.toHaveBeenCalled();
  });

  describe('when signed in', () => {
    beforeEach(() => {
      mockAuth.accessToken = 'token-1';
      jest.mocked(listSavedPlans).mockResolvedValue({ plans: [] });
      jest.mocked(listReceivedPlans).mockResolvedValue({ plans: [] });
    });

    it('links to the plans friends sent, with how many there are', async () => {
      jest.mocked(listReceivedPlans).mockResolvedValue({
        plans: [
          { id: 'r1', plan: tapasPlan, from: null, sentAt: '2026-11-06T18:00:00Z' },
          { id: 'r2', plan: tapasPlan, from: null, sentAt: '2026-11-05T18:00:00Z' },
        ],
      });
      const user = userEvent.setup();
      await render(<SavedPlansScreen />);

      await user.press(await screen.findByRole('button', { name: 'Sent to you (2)' }));

      expect(listReceivedPlans).toHaveBeenCalledWith('token-1', expect.any(AbortSignal));
      expect(router.push).toHaveBeenCalledWith('/received-plans');
    });

    it('shows no link when no friend has sent a plan', async () => {
      await render(<SavedPlansScreen />);

      expect(await screen.findByText(/Nothing saved yet/)).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: /^Sent to you/ })).not.toBeOnTheScreen();
    });

    it('still shows the saved plans when the plans from friends cannot be loaded', async () => {
      await savePlan(tapasPlan);
      jest.mocked(listReceivedPlans).mockRejectedValue(new Error('offline'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      await render(<SavedPlansScreen />);
      await openPast();

      expect(
        await screen.findByRole('button', { name: /^Open Tapas and drinks/ }),
      ).toBeOnTheScreen();
      expect(warn).toHaveBeenCalledWith('Could not load the plans friends sent', expect.any(Error));
      expect(screen.queryByRole('button', { name: /^Sent to you/ })).not.toBeOnTheScreen();
    });

    it('shows a premium user each saved plan in the chosen currency (#318)', async () => {
      mockAuth.isPremium = true;
      mockAuth.currency = 'GBP';
      jest.mocked(getExchangeRates).mockResolvedValue({
        base: 'EUR',
        date: '2026-12-11',
        rates: { EUR: 1, GBP: 0.83413 },
      });
      jest.mocked(listSavedPlans).mockResolvedValue({
        plans: [{ plan: tapasPlan, savedAt: '2026-10-30T12:00:00.000Z', shareUrl: null }],
      });
      await render(
        <MoneyProvider>
          <SavedPlansScreen />
        </MoneyProvider>,
      );
      await openPast();

      // €25.50 × 0.83413 = £21.27
      expect(await screen.findByText('Estimated £21.27 per person')).toBeOnTheScreen();
    });

    describe('longer history (#310)', () => {
      afterEach(() => jest.useRealTimers());

      // The tapas night moved to another day: 19:30–22:45 UTC on `day`.
      const nightOn = (id: string, day: string) => ({
        plan: {
          ...tapasPlan,
          id,
          title: `Night ${id}`,
          items: tapasPlan.items.map((item) => ({
            ...item,
            startTime: item.startTime.replace('2026-10-30', day),
            endTime: item.endTime.replace('2026-10-30', day),
          })),
        },
        savedAt: '2026-12-01T12:00:00.000Z',
        shareUrl: null,
      });
      const pastDays = Array.from(
        { length: 18 },
        (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`,
      );
      const comingDays = Array.from(
        { length: 7 },
        (_, i) => `2026-12-${String(i + 20).padStart(2, '0')}`,
      );

      it('a premium account with more than 20 plans sees every past night', async () => {
        jest.useFakeTimers({
          now: new Date('2026-12-13T12:00:00Z'),
          doNotFake: ['nextTick', 'setImmediate'],
        });
        mockAuth.isPremium = true;
        jest.mocked(listSavedPlans).mockResolvedValue({
          plans: [
            ...pastDays.map((day, i) => nightOn(`past-${i}`, day)),
            ...comingDays.map((day, i) => nightOn(`coming-${i}`, day)),
          ],
        });
        await render(<SavedPlansScreen />);

        expect(await screen.findByRole('tab', { name: 'Current, 7 plans' })).toBeOnTheScreen();
        expect(screen.getAllByRole('button', { name: /^Open Night coming-/ })).toHaveLength(7);
        await openPast();
        expect(screen.getByRole('tab', { name: 'Past, 18 plans' })).toBeSelected();
        expect(screen.getAllByRole('button', { name: /^Open Night past-/ })).toHaveLength(18);
        // 25 in all, with no free-plan counter.
        expect(screen.getByText('25')).toBeOnTheScreen();
        expect(screen.queryByText(/of 20 saved plans/)).not.toBeOnTheScreen();
      });

      it('a free account still sees its past nights', async () => {
        jest.useFakeTimers({
          now: new Date('2026-12-13T12:00:00Z'),
          doNotFake: ['nextTick', 'setImmediate'],
        });
        jest.mocked(listSavedPlans).mockResolvedValue({
          plans: pastDays.slice(0, 3).map((day, i) => nightOn(`past-${i}`, day)),
        });
        await render(<SavedPlansScreen />);

        await openPast();
        expect(screen.getAllByRole('button', { name: /^Open Night past-/ })).toHaveLength(3);
        expect(screen.getByText('3 of 20 saved plans in your free account.')).toBeOnTheScreen();
      });
    });

    describe('saved-plan limit (#308)', () => {
      const saved = (count: number) => ({
        plans: Array.from({ length: count }, (_, i) => ({
          plan: { ...tapasPlan, id: `p${i}`, title: `Plan ${i}` },
          savedAt: '2026-10-30T12:00:00.000Z',
          shareUrl: null,
        })),
      });

      it('shows a free account how many of its 20 plans it uses', async () => {
        jest.mocked(listSavedPlans).mockResolvedValue(saved(3));
        await render(<SavedPlansScreen />);

        expect(
          await screen.findByText('3 of 20 saved plans in your free account.'),
        ).toBeOnTheScreen();
        expect(screen.queryByText(/Your free account is full/)).not.toBeOnTheScreen();
      });

      it('says when a free account is full and offers premium', async () => {
        jest.mocked(listSavedPlans).mockResolvedValue(saved(20));
        const user = userEvent.setup();
        await render(<SavedPlansScreen />);

        expect(await screen.findByText(/Your free account is full/)).toBeOnTheScreen();
        expect(screen.getByText('20 of 20 saved plans in your free account.')).toBeOnTheScreen();
        await user.press(screen.getByRole('button', { name: 'Go premium' }));
        expect(router.navigate).toHaveBeenCalledWith('/account');
      });

      it('shows no limit to a premium account', async () => {
        mockAuth.isPremium = true;
        jest.mocked(listSavedPlans).mockResolvedValue(saved(25));
        await render(<SavedPlansScreen />);
        await openPast();

        expect(await screen.findByRole('button', { name: /^Open Plan 24/ })).toBeOnTheScreen();
        expect(screen.queryByText(/of 20 saved plans/)).not.toBeOnTheScreen();
        expect(screen.queryByText(/Your free account is full/)).not.toBeOnTheScreen();
      });
    });

    it('adds the plans saved on other devices and stores them for offline use', async () => {
      jest.mocked(listSavedPlans).mockResolvedValue({
        plans: [{ plan: tapasPlan, savedAt: '2026-10-30T12:00:00.000Z', shareUrl: null }],
      });
      await render(<SavedPlansScreen />);
      await openPast();

      expect(
        await screen.findByRole('button', { name: /^Open Tapas and drinks/ }),
      ).toBeOnTheScreen();
      expect(listSavedPlans).toHaveBeenCalledWith('token-1', expect.any(AbortSignal));
      expect(screen.queryByText(/Log in to keep your saved plans/)).toBeNull();
      expect((await getSavedPlans()).map((p) => p.id)).toEqual(['p1']);
    });

    it('shows the plans on the device and says so when the account cannot be reached', async () => {
      await savePlan(tapasPlan);
      jest.mocked(listSavedPlans).mockRejectedValue(new Error('offline'));
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      await render(<SavedPlansScreen />);

      expect(await screen.findByText(/Couldn't reach your account/)).toBeOnTheScreen();
      await openPast();
      expect(screen.getByRole('button', { name: /^Open Tapas and drinks/ })).toBeOnTheScreen();
    });
  });

  it('shows the current plans every time the tab is shown again', async () => {
    await savePlan(tapasPlan);
    await render(<SavedPlansScreen />);
    await openPast();
    expect(await screen.findByRole('button', { name: /^Open Tapas and drinks/ })).toBeOnTheScreen();

    await removePlan(tapasPlan.id); // deleted on the detail screen
    await act(async () => refocus());

    expect(await screen.findByText('No past nights yet')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Past, 0 plans' })).toBeSelected();
  });
});
