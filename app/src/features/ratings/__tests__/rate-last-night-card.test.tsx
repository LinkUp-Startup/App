import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';

import { getPlanRatings, ratePlanStops } from '@/api/ratings';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { RateLastNightCard, SwooshMs, ThanksMs } from '@/features/ratings/rate-last-night-card';
import { SaveFailedMessage } from '@/features/ratings/use-last-night';
import { getDismissedRatingPlans } from '@/storage/rating-dismissed';
import { savePlan } from '@/storage/saved-plans';
import type { Plan, PlanRatingsResponse } from '@/types/api';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) };
});
jest.mock('@/api/ratings');
const mockAuth = { accessToken: 'token-1' as string | null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));

const HOUR = 60 * 60 * 1000;

/** tapasPlan with its two stops moved so that the last one ended this long ago. */
function planEndedAgo(hours: number): Plan {
  const end = Date.now() - hours * HOUR;
  return {
    ...tapasPlan,
    items: tapasPlan.items.map((item, index, all) => {
      const stopEnd = end - (all.length - 1 - index) * 2 * HOUR;
      return {
        ...item,
        startTime: new Date(stopEnd - 1.5 * HOUR).toISOString(),
        endTime: new Date(stopEnd).toISOString(),
      };
    }),
  };
}

const ratings = (...given: [position: number, liked: boolean][]): PlanRatingsResponse => ({
  ratings: given.map(([position, liked]) => ({
    position,
    venueId: 100 + position,
    liked,
    updatedAt: '2026-10-31T10:00:00Z',
  })),
});

const like = (name: string) => ({ name: `Like ${name}` });
const dislike = (name: string) => ({ name: `Dislike ${name}` });

/** Lets everything the card started (reading the phone, asking the account) finish, so "nothing is shown" means it. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

beforeEach(async () => {
  await AsyncStorage.clear();
  mockAuth.accessToken = 'token-1';
  jest.mocked(getPlanRatings).mockResolvedValue(ratings());
  jest.mocked(ratePlanStops).mockResolvedValue(ratings());
});

// Not resetAllMocks: that would also empty the stand-in for the phone's storage.
afterEach(() => jest.clearAllMocks());

describe('RateLastNightCard', () => {
  it('identifies the promoted stop when asking about a past plan', async () => {
    const plan = planEndedAgo(10);
    plan.items[0].venue = { ...plan.items[0].venue, isPromoted: true };
    await savePlan(plan, { synced: true });
    await render(<RateLastNightCard />);
    expect(await screen.findByText('Sponsored')).toBeVisible();
    expect(screen.getByRole('button', like('Teresa Carles'))).toBeOnTheScreen();
  });

  it('asks about each stop of last night, with the plan and the night', async () => {
    await savePlan(planEndedAgo(10), { synced: true });
    await render(<RateLastNightCard />);

    expect(await screen.findByRole('header', { name: 'How was last night?' })).toBeOnTheScreen();
    expect(screen.getByText(/Tapas and drinks · /)).toBeOnTheScreen();
    expect(screen.getByText('Teresa Carles')).toBeOnTheScreen();
    expect(screen.getByText('Pub Legend')).toBeOnTheScreen();
    expect(screen.getByRole('button', like('Teresa Carles'))).not.toBeSelected();
    expect(screen.getByRole('button', dislike('Pub Legend'))).not.toBeSelected();
    expect(getPlanRatings).toHaveBeenCalledWith('token-1', 'p1', expect.any(AbortSignal));
  });

  it('is not shown without an account', async () => {
    mockAuth.accessToken = null;
    await savePlan(planEndedAgo(10), { synced: true });
    await render(<RateLastNightCard />);
    await settle();

    expect(screen.queryByText('How was last night?')).toBeNull();
    expect(getPlanRatings).not.toHaveBeenCalled();
  });

  it('is not shown when there is no recent night', async () => {
    await render(<RateLastNightCard />);
    await settle();

    expect(screen.queryByText('How was last night?')).toBeNull();
    expect(getPlanRatings).not.toHaveBeenCalled();
  });

  it('is not shown for a night that is still going on, one that is too old, or a plan only on this phone', async () => {
    await savePlan({ ...planEndedAgo(-1), id: 'running' }, { synced: true });
    await savePlan({ ...planEndedAgo(24 * 5), id: 'too-old' }, { synced: true });
    await savePlan({ ...planEndedAgo(5), id: 'device-only' });
    await render(<RateLastNightCard />);
    await settle();

    expect(screen.queryByText('How was last night?')).toBeNull();
    expect(getPlanRatings).not.toHaveBeenCalled();
  });

  it('shows the ratings given so far', async () => {
    jest.mocked(getPlanRatings).mockResolvedValue(ratings([0, true]));
    await savePlan(planEndedAgo(10), { synced: true });
    await render(<RateLastNightCard />);

    expect(await screen.findByRole('button', like('Teresa Carles'))).toBeSelected();
    expect(screen.getByRole('button', dislike('Teresa Carles'))).not.toBeSelected();
    expect(screen.getByRole('button', like('Pub Legend'))).not.toBeSelected();
  });

  it('is not shown once every stop is rated', async () => {
    jest.mocked(getPlanRatings).mockResolvedValue(ratings([0, true], [1, false]));
    await savePlan(planEndedAgo(10), { synced: true });
    await render(<RateLastNightCard />);
    await settle();

    expect(getPlanRatings).toHaveBeenCalled();
    expect(screen.queryByText('How was last night?')).toBeNull();
  });

  it('is not shown when the ratings cannot be loaded', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(getPlanRatings).mockRejectedValue(new Error('offline'));
    await savePlan(planEndedAgo(10), { synced: true });
    await render(<RateLastNightCard />);
    await settle();

    expect(warn).toHaveBeenCalled();
    expect(screen.queryByText('How was last night?')).toBeNull();
    warn.mockRestore();
  });

  it('saves a like for that stop only and marks it', async () => {
    await savePlan(planEndedAgo(10), { synced: true });
    const user = userEvent.setup();
    await render(<RateLastNightCard />);

    await user.press(await screen.findByRole('button', like('Teresa Carles')));

    expect(ratePlanStops).toHaveBeenCalledWith('token-1', 'p1', [{ position: 0, liked: true }]);
    expect(screen.getByRole('button', like('Teresa Carles'))).toBeSelected();
    expect(screen.getByRole('button', like('Pub Legend'))).not.toBeSelected();
  });

  it('changes a rating when the other thumb is pressed', async () => {
    await savePlan(planEndedAgo(10), { synced: true });
    const user = userEvent.setup();
    await render(<RateLastNightCard />);
    await user.press(await screen.findByRole('button', like('Pub Legend')));

    await user.press(screen.getByRole('button', dislike('Pub Legend')));

    expect(ratePlanStops).toHaveBeenLastCalledWith('token-1', 'p1', [
      { position: 1, liked: false },
    ]);
    expect(screen.getByRole('button', dislike('Pub Legend'))).toBeSelected();
    expect(screen.getByRole('button', like('Pub Legend'))).not.toBeSelected();
  });

  it('says so, and puts the stop back, when a rating could not be saved', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(ratePlanStops).mockRejectedValue(new Error('offline'));
    await savePlan(planEndedAgo(10), { synced: true });
    const user = userEvent.setup();
    await render(<RateLastNightCard />);

    await user.press(await screen.findByRole('button', like('Teresa Carles')));

    expect(await screen.findByText(SaveFailedMessage)).toBeOnTheScreen();
    expect(screen.getByRole('button', like('Teresa Carles'))).not.toBeSelected();
    warn.mockRestore();
  });

  it('puts a changed stop back to its earlier rating when the change could not be saved', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(getPlanRatings).mockResolvedValue(ratings([0, true]));
    jest.mocked(ratePlanStops).mockRejectedValue(new Error('offline'));
    await savePlan(planEndedAgo(10), { synced: true });
    const user = userEvent.setup();
    await render(<RateLastNightCard />);

    await user.press(await screen.findByRole('button', dislike('Teresa Carles')));

    await screen.findByText(SaveFailedMessage);
    expect(screen.getByRole('button', like('Teresa Carles'))).toBeSelected();
    expect(screen.getByRole('button', dislike('Teresa Carles'))).not.toBeSelected();
    warn.mockRestore();
  });

  it('keeps a newer rating when an older save fails afterwards', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let failFirst!: (error: Error) => void;
    jest
      .mocked(ratePlanStops)
      .mockReturnValueOnce(new Promise((_resolve, reject) => (failFirst = reject)))
      .mockResolvedValue(ratings());
    await savePlan(planEndedAgo(10), { synced: true });
    const user = userEvent.setup();
    await render(<RateLastNightCard />);
    await user.press(await screen.findByRole('button', like('Pub Legend')));
    await user.press(screen.getByRole('button', dislike('Pub Legend')));

    failFirst(new Error('offline'));

    await screen.findByText(SaveFailedMessage);
    expect(screen.getByRole('button', dislike('Pub Legend'))).toBeSelected();
    warn.mockRestore();
  });

  describe('thanks and swoosh', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    /** Lets the clock run, with the work it triggers (state changes, storage) finishing in between. */
    const wait = (ms: number) =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });

    it('thanks the person once the last stop is rated, then swooshes away and stays hidden', async () => {
      jest.mocked(getPlanRatings).mockResolvedValue(ratings([0, true]));
      await savePlan(planEndedAgo(10), { synced: true });
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      await render(<RateLastNightCard />);
      expect(await screen.findByRole('button', { name: 'Not now' })).toBeOnTheScreen();
      expect(screen.queryByText('Thanks!')).toBeNull();

      await user.press(screen.getByRole('button', dislike('Pub Legend')));

      expect(screen.getByRole('header', { name: 'Thanks!' })).toBeOnTheScreen();
      // Nothing but the thanks: no stops, hint, buttons or plan name.
      expect(screen.queryByText("We'll use this for your next plans.")).toBeNull();
      expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
      expect(screen.queryByText('Pub Legend')).toBeNull();
      expect(screen.queryByText(/Tapas and drinks/)).toBeNull();
      await wait(ThanksMs - 100);
      expect(screen.getByRole('header', { name: 'Thanks!' })).toBeOnTheScreen();

      await wait(100);
      await wait(SwooshMs + 100);

      expect(screen.queryByText('Thanks!')).toBeNull();
      await waitFor(async () => expect(await getDismissedRatingPlans()).toEqual(['p1']));
    });

    it('says thanks and swooshes away on "Not now", and does not bring it back when the home screen is shown again', async () => {
      await savePlan(planEndedAgo(10), { synced: true });
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      const { unmount } = await render(<RateLastNightCard />);

      await user.press(await screen.findByRole('button', { name: 'Not now' }));

      expect(screen.getByRole('header', { name: 'Thanks!' })).toBeOnTheScreen();
      await wait(ThanksMs);
      await wait(SwooshMs + 100);
      expect(screen.queryByText('Thanks!')).toBeNull();
      expect(await getDismissedRatingPlans()).toEqual(['p1']);

      await unmount();
      jest.mocked(getPlanRatings).mockClear();
      await render(<RateLastNightCard />);
      await wait(0);

      expect(screen.queryByText('How was last night?')).toBeNull();
      expect(getPlanRatings).not.toHaveBeenCalled();
    });

    it('offers a close button, and only when a rating could not be saved, that leaves without thanks', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest.mocked(ratePlanStops).mockRejectedValue(new Error('offline'));
      await savePlan(planEndedAgo(10), { synced: true });
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      await render(<RateLastNightCard />);
      await user.press(await screen.findByRole('button', like('Teresa Carles')));
      await screen.findByText(SaveFailedMessage);

      await user.press(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByText('Thanks!')).toBeNull();
      await wait(SwooshMs + 100);

      expect(screen.queryByText('How was last night?')).toBeNull();
      await waitFor(async () => expect(await getDismissedRatingPlans()).toEqual(['p1']));
      warn.mockRestore();
    });

    it('has no close button while nothing went wrong', async () => {
      await savePlan(planEndedAgo(10), { synced: true });
      await render(<RateLastNightCard />);
      await screen.findByRole('button', { name: 'Not now' });

      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    });

    it('is still hidden when the dismissal could not be remembered', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      await savePlan(planEndedAgo(10), { synced: true });
      jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('storage is full'));
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      await render(<RateLastNightCard />);

      await user.press(await screen.findByRole('button', { name: 'Not now' }));
      await wait(ThanksMs);
      await wait(SwooshMs + 100);

      expect(screen.queryByText('Thanks!')).toBeNull();
      expect(screen.queryByText('How was last night?')).toBeNull();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });
  });
});
