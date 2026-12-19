import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { ApiError, NetworkError } from '@/api/client';
import { getGroup, getGroupAnswers, getGroupRating, listGroupPlans } from '@/api/groups';
import GroupScreen from '@/app/group/[id]';
import { GroupRefreshIntervalMs } from '@/features/groups/use-group';
import type { GroupRating } from '@/types/api';

import { crew, roundByBob } from './fixtures/groups';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: 'g1' }),
  useFocusEffect: (effect: () => void | (() => void)) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/groups');
jest.mock('@/features/plans/saved-plans-sync');
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ accessToken: 'token-1', user: { id: 'u1' } }),
}));

const hour = 60 * 60 * 1000;
const heading = 'How the group liked it';

/** The group's round, closed with p2 as the winner; its night ends this many hours from now. */
function decided(endsInHours: number) {
  const end = Date.now() + endsInHours * hour;
  const plans = roundByBob.plans.map((plan) => ({
    ...plan,
    items: plan.items.map((item) => ({
      ...item,
      startTime: new Date(end - hour).toISOString(),
      endTime: new Date(end).toISOString(),
    })),
  }));
  return { ...roundByBob, plans, closedAt: '2026-11-20T21:00:00Z', winnerPlanIds: ['p2'] };
}

const rating = (averageLiked: number | null, ratedCount: number, planId = 'p2'): GroupRating => ({
  roundId: 'r1',
  planId,
  averageLiked,
  ratedCount,
  memberCount: 2,
});

beforeEach(() => {
  // resetAllMocks takes away the stand-in's answer, which the plan tabs ask for
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(getGroup).mockResolvedValue(crew);
  jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided(-1)] });
  jest.mocked(getGroupRating).mockResolvedValue(rating(0.75, 2));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

describe("the group's rating on the group page", () => {
  it('sits apart from the plans, which keep the night under Past', async () => {
    const user = userEvent.setup();
    await render(<GroupScreen />);

    expect(await screen.findByText('They liked 75% of the stops, on average')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Current, 0 plans' })).toBeSelected();
    expect(screen.queryByText('Second plan')).toBeNull();

    await user.press(screen.getByRole('tab', { name: 'Past, 1 plan' }));

    expect(await screen.findByText('Second plan')).toBeOnTheScreen();
  });

  it('shows the owner how the group liked the night', async () => {
    await render(<GroupScreen />);

    expect(await screen.findByRole('header', { name: heading })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: /^Second plan · / })).toBeOnTheScreen();
    expect(await screen.findByText('They liked 75% of the stops, on average')).toBeOnTheScreen();
    expect(screen.getByText('2 of 2 members rated it')).toBeOnTheScreen();
    expect(getGroupRating).toHaveBeenCalledWith('token-1', 'g1', 'r1', expect.any(AbortSignal));
    // Nothing left to answer about a night that is over
    expect(getGroupAnswers).not.toHaveBeenCalled();
  });

  it('says when nobody has rated yet', async () => {
    jest.mocked(getGroupRating).mockResolvedValue(rating(null, 0));
    await render(<GroupScreen />);

    expect(await screen.findByText(/^Nobody has rated it yet\./)).toBeOnTheScreen();
  });

  it('shows a night nobody liked as 0%, not as nobody having rated', async () => {
    jest.mocked(getGroupRating).mockResolvedValue(rating(0, 1));
    await render(<GroupScreen />);

    expect(await screen.findByText('They liked 0% of the stops, on average')).toBeOnTheScreen();
    expect(screen.getByText('1 of 2 members rated it')).toBeOnTheScreen();
    expect(screen.queryByText(/^Nobody has rated/)).toBeNull();
  });

  it('loads the group again when the account no longer owns it', async () => {
    jest
      .mocked(getGroup)
      .mockResolvedValueOnce(crew)
      .mockResolvedValue({ ...crew, myRole: 'member' });
    jest.mocked(getGroupRating).mockRejectedValueOnce(new ApiError(403, 'Not the owner'));
    await render(<GroupScreen />);

    // The group as a member sees it: no rating, and nothing to try again
    await waitFor(() => expect(screen.queryByText(heading)).toBeNull());
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(getGroup).toHaveBeenCalledTimes(2);
  });

  it('shows new ratings as they come in', async () => {
    jest.useFakeTimers();
    jest.mocked(getGroupRating).mockResolvedValueOnce(rating(1, 1));
    await render(<GroupScreen />);
    expect(await screen.findByText('1 of 2 members rated it')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(GroupRefreshIntervalMs);
    });

    expect(await screen.findByText('2 of 2 members rated it')).toBeOnTheScreen();
  });

  it('is always there for the owner, also before the group has been out', async () => {
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided(3)] });
    await render(<GroupScreen />);

    expect(await screen.findByRole('header', { name: heading })).toBeOnTheScreen();
    expect(
      screen.getByText("After a night out together, you'll see here how the group rated it."),
    ).toBeOnTheScreen();
    expect(getGroupRating).not.toHaveBeenCalled();
  });

  it('shows one night at a time, the most recent first, with arrows to the older ones', async () => {
    const earlier = { ...decided(-48), id: 'r0' };
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided(-1), earlier] });
    jest
      .mocked(getGroupRating)
      .mockImplementation(async (_token, _group, roundId) =>
        roundId === 'r0' ? { ...rating(0.5, 1), roundId } : rating(0.75, 2),
      );
    const user = userEvent.setup();
    await render(<GroupScreen />);

    expect(await screen.findByText('They liked 75% of the stops, on average')).toBeOnTheScreen();
    expect(screen.getByText('Night 1 of 2')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Newer night' })).toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Older night' }));

    expect(await screen.findByText('They liked 50% of the stops, on average')).toBeOnTheScreen();
    expect(screen.queryByText('They liked 75% of the stops, on average')).toBeNull();
    expect(screen.getByText('Night 2 of 2')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Older night' })).toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Newer night' }));

    expect(await screen.findByText('They liked 75% of the stops, on average')).toBeOnTheScreen();
  });

  it('has no arrows for a single night', async () => {
    await render(<GroupScreen />);

    expect(await screen.findByText('They liked 75% of the stops, on average')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Older night' })).toBeNull();
    expect(screen.queryByText(/^Night 1 of/)).toBeNull();
  });

  it('is only shown to the owner', async () => {
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole: 'member' });
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('tab', { name: /^Past/ }));

    expect(await screen.findByText('Second plan')).toBeOnTheScreen();
    expect(screen.queryByText(heading)).toBeNull();
    expect(getGroupRating).not.toHaveBeenCalled();
  });

  it('offers to try again when the rating cannot be loaded', async () => {
    jest
      .mocked(getGroupRating)
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValue(rating(0.5, 1));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('They liked 50% of the stops, on average')).toBeOnTheScreen();
  });

  it('loads the group again when it has no chosen plan any more', async () => {
    jest
      .mocked(listGroupPlans)
      .mockResolvedValueOnce({ rounds: [decided(-1)] })
      .mockResolvedValue({ rounds: [{ ...decided(-1), closedAt: null, winnerPlanIds: [] }] });
    jest.mocked(getGroupRating).mockRejectedValueOnce(new ApiError(409, 'No plan'));
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('tab', { name: /^Past/ }));

    // Every plan of the round again, and no rating
    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(screen.queryByText(/of the stops/)).toBeNull();
    expect(listGroupPlans).toHaveBeenCalledTimes(2);
  });

  it('does not show the rating of another plan', async () => {
    jest.mocked(getGroupRating).mockResolvedValue(rating(0.75, 2, 'p1'));
    await render(<GroupScreen />);

    expect(await screen.findByRole('header', { name: /^Second plan · / })).toBeOnTheScreen();
    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    expect(screen.queryByText(/of the stops/)).toBeNull();
  });
});
