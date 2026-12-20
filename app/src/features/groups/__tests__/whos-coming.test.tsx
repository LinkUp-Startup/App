import { act, render, screen, userEvent } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { ApiError, NetworkError } from '@/api/client';
import { answerPlan, getGroup, getGroupAnswers, listGroupPlans } from '@/api/groups';
import GroupScreen from '@/app/group/[id]';
import { GroupRefreshIntervalMs } from '@/features/groups/use-group';
import type { GroupAnswers } from '@/types/api';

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
  useAuth: () => ({ accessToken: 'token-1', user: { id: mockUserId } }),
}));
// Ann by default
let mockUserId = 'u1';

const goingButton = { name: "I'm going" };
const notGoingButton = { name: "I can't go" };
const hour = 60 * 60 * 1000;

/** The group's round, closed with p2 as the winner; its night ends this many hours from now. */
function decided(endsInHours = 3) {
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

/** What Ann (u1) and Bob (u2) answered, seen by Ann */
function answers(
  ann: boolean | null,
  bob: boolean | null,
  chosenPlanId: string | null = 'p2',
): GroupAnswers {
  return {
    roundId: 'r1',
    chosenPlanId,
    goingCount: [ann, bob].filter((going) => going === true).length,
    myAnswer: ann,
    members: [
      { userId: 'u1', displayName: 'Ann', going: ann },
      { userId: 'u2', displayName: 'Bob', going: bob },
    ],
  };
}

async function tick() {
  await act(async () => {
    jest.advanceTimersByTime(GroupRefreshIntervalMs);
  });
}

beforeEach(() => {
  // resetAllMocks takes away the stand-in's answer, which the plan tabs ask for
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(getGroup).mockResolvedValue(crew);
  jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided()] });
  jest.mocked(getGroupAnswers).mockResolvedValue(answers(null, true));
});

afterEach(() => {
  mockUserId = 'u1';
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

describe("who's coming on the group page", () => {
  it('shows who is in, who is not and who has not answered', async () => {
    jest.mocked(getGroupAnswers).mockResolvedValue(answers(null, true));
    await render(<GroupScreen />);

    expect(await screen.findByText('1 of 2 going')).toBeOnTheScreen();
    expect(screen.getByText('Going: Bob')).toBeOnTheScreen();
    expect(screen.getByText('No answer yet: Ann (you)')).toBeOnTheScreen();
    expect(screen.queryByText(/^Can't go:/)).toBeNull();
    expect(screen.getByRole('button', goingButton)).not.toBeSelected();
    expect(screen.getByRole('button', notGoingButton)).not.toBeSelected();
    expect(getGroupAnswers).toHaveBeenCalledWith('token-1', 'g1', 'r1', expect.any(AbortSignal));
  });

  it('stores your answer and lets you change it', async () => {
    jest
      .mocked(answerPlan)
      .mockResolvedValueOnce(answers(true, true))
      .mockResolvedValueOnce(answers(false, true));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', goingButton));

    expect(answerPlan).toHaveBeenLastCalledWith('token-1', 'g1', 'r1', true);
    expect(await screen.findByText('Going: Ann (you), Bob')).toBeOnTheScreen();
    expect(screen.getByRole('button', goingButton)).toBeSelected();

    // Your own answer again: nothing to send
    await user.press(screen.getByRole('button', goingButton));
    expect(answerPlan).toHaveBeenCalledTimes(1);

    await user.press(screen.getByRole('button', notGoingButton));

    expect(answerPlan).toHaveBeenLastCalledWith('token-1', 'g1', 'r1', false);
    expect(await screen.findByText("Can't go: Ann (you)")).toBeOnTheScreen();
    expect(screen.getByRole('button', notGoingButton)).toBeSelected();
    expect(screen.getByRole('button', goingButton)).not.toBeSelected();
  });

  it('shows the answers of other members while the group is open', async () => {
    jest.useFakeTimers();
    jest.mocked(getGroupAnswers).mockResolvedValueOnce(answers(null, null));
    await render(<GroupScreen />);
    expect(await screen.findByText('0 of 2 going')).toBeOnTheScreen();

    await tick();

    expect(await screen.findByText('Going: Bob')).toBeOnTheScreen();
  });

  it('does not let a refresh that was already under way undo your answer', async () => {
    jest.useFakeTimers();
    jest.mocked(answerPlan).mockResolvedValue(answers(true, true));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');
    let finishRefresh = (_: GroupAnswers) => {};
    jest
      .mocked(getGroupAnswers)
      .mockReturnValueOnce(new Promise((resolve) => (finishRefresh = resolve)));
    await tick();

    await user.press(screen.getByRole('button', goingButton));
    expect(await screen.findByText('2 of 2 going')).toBeOnTheScreen();
    await act(async () => finishRefresh(answers(null, true)));

    expect(screen.getByText('2 of 2 going')).toBeOnTheScreen();
    expect(screen.getByRole('button', goingButton)).toBeSelected();
  });

  it('says why an answer was not stored and keeps the earlier one', async () => {
    jest.mocked(answerPlan).mockRejectedValue(new NetworkError('offline'));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', goingButton));

    expect(await screen.findByText(/Can't reach LinkUp/)).toBeOnTheScreen();
    expect(screen.getByText('No answer yet: Ann (you)')).toBeOnTheScreen();
    expect(screen.getByRole('button', goingButton)).toBeEnabled();
  });

  it('loads the answers again when the group has no chosen plan any more', async () => {
    const title = "The group hasn't chosen a plan yet.";
    jest.mocked(answerPlan).mockRejectedValue(new ApiError(409, JSON.stringify({ title })));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', goingButton));

    expect(await screen.findByText(title)).toBeOnTheScreen();
    expect(getGroupAnswers).toHaveBeenCalledTimes(2);
  });

  it('offers to try again when the answers cannot be loaded, and keeps the plan', async () => {
    jest.mocked(getGroupAnswers).mockRejectedValueOnce(new ApiError(500, ''));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    expect(await screen.findByText("Couldn't load who's coming.")).toBeOnTheScreen();
    expect(screen.getByText('Second plan')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('1 of 2 going')).toBeOnTheScreen();
  });

  it('keeps the answers when a refresh fails', async () => {
    jest.useFakeTimers();
    await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');
    jest.mocked(getGroupAnswers).mockRejectedValue(new ApiError(500, ''));

    await tick();

    expect(screen.getByText('1 of 2 going')).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't load who's coming.")).toBeNull();
  });

  it('does not show answers about another plan', async () => {
    jest.mocked(getGroupAnswers).mockResolvedValue(answers(true, true, 'p1'));
    await render(<GroupScreen />);

    expect(await screen.findByText("Who's coming")).toBeOnTheScreen();
    expect(screen.queryByText('2 of 2 going')).toBeNull();
    expect(screen.queryByRole('button', goingButton)).toBeNull();
  });

  it('marks the person looking, whoever they are', async () => {
    mockUserId = 'u2';
    jest.mocked(getGroupAnswers).mockResolvedValue({ ...answers(null, true), myAnswer: true });
    await render(<GroupScreen />);

    expect(await screen.findByText('Going: Bob (you)')).toBeOnTheScreen();
    expect(screen.getByText('No answer yet: Ann')).toBeOnTheScreen();
    expect(screen.getByRole('button', goingButton)).toBeSelected();
  });

  it('keeps the answers of two decided plans apart', async () => {
    const other = { ...decided(), id: 'r2', winnerPlanIds: ['p1'] };
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided(), other] });
    jest
      .mocked(getGroupAnswers)
      .mockImplementation(async (_token, _group, roundId) =>
        roundId === 'r1' ? answers(null, true) : answers(null, false, 'p1'),
      );
    jest.mocked(answerPlan).mockResolvedValue(answers(true, false, 'p1'));
    const user = userEvent.setup();
    await render(<GroupScreen />);
    expect(await screen.findByText('1 of 2 going')).toBeOnTheScreen();
    expect(await screen.findByText('0 of 2 going')).toBeOnTheScreen();

    await user.press(screen.getAllByRole('button', goingButton)[1]);

    expect(answerPlan).toHaveBeenCalledWith('token-1', 'g1', 'r2', true);
    expect(await screen.findByText('Going: Ann (you)')).toBeOnTheScreen();
    expect(screen.getByText('Going: Bob')).toBeOnTheScreen();
  });

  it('waits for an answer on its way before taking another', async () => {
    let finish = (_: GroupAnswers) => {};
    jest.mocked(answerPlan).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', goingButton));
    expect(screen.getByRole('button', goingButton)).toBeDisabled();
    expect(screen.getByRole('button', notGoingButton)).toBeDisabled();
    await user.press(screen.getByRole('button', notGoingButton));
    expect(answerPlan).toHaveBeenCalledTimes(1);

    await act(async () => finish(answers(true, true)));
    expect(screen.getByRole('button', notGoingButton)).toBeEnabled();
  });

  it('clears the error once an answer is stored', async () => {
    jest
      .mocked(answerPlan)
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce(answers(true, true));
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('button', goingButton));
    expect(await screen.findByText(/Can't reach LinkUp/)).toBeOnTheScreen();

    await user.press(screen.getByRole('button', goingButton));

    expect(await screen.findByText('2 of 2 going')).toBeOnTheScreen();
    expect(screen.queryByText(/Can't reach LinkUp/)).toBeNull();
  });

  it('shows how the group stands now when the chosen plan changed before the answer', async () => {
    const title = "The group hasn't chosen a plan yet.";
    jest.mocked(answerPlan).mockRejectedValue(new ApiError(409, JSON.stringify({ title })));
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');
    // A member left, and the vote is now a tie
    jest.mocked(getGroupAnswers).mockResolvedValue(answers(null, null, null));
    jest
      .mocked(listGroupPlans)
      .mockResolvedValue({ rounds: [{ ...decided(), winnerPlanIds: ['p1', 'p2'] }] });

    await user.press(screen.getByRole('button', goingButton));

    // Every plan again, without waiting for the next refresh
    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(screen.queryByText("Who's coming")).toBeNull();
  });

  it('says why the answer was refused while the group cannot be refreshed', async () => {
    const title = "The group hasn't chosen a plan yet.";
    jest.mocked(answerPlan).mockRejectedValue(new ApiError(409, JSON.stringify({ title })));
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');
    jest.mocked(getGroupAnswers).mockResolvedValue(answers(null, null, null));
    jest.mocked(listGroupPlans).mockRejectedValue(new NetworkError('offline'));

    await user.press(screen.getByRole('button', goingButton));

    expect(await screen.findByText(title)).toBeOnTheScreen();
  });

  it('loads the answers again when a member is removed', async () => {
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');
    jest.mocked(getGroup).mockResolvedValue({ ...crew, members: [crew.members[0]] });
    const alone = answers(null, null);
    jest.mocked(getGroupAnswers).mockResolvedValue({ ...alone, members: [alone.members[0]] });

    await user.press(screen.getByRole('button', { name: 'Remove Bob from the group' }));
    await user.press(screen.getByRole('button', { name: 'Yes, remove Bob' }));

    expect(await screen.findByText('0 of 1 going')).toBeOnTheScreen();
  });

  it('recovers on its own after the answers could not be loaded', async () => {
    jest.useFakeTimers();
    jest.mocked(getGroupAnswers).mockRejectedValueOnce(new ApiError(500, ''));
    await render(<GroupScreen />);
    expect(await screen.findByText("Couldn't load who's coming.")).toBeOnTheScreen();

    await tick();

    expect(await screen.findByText('1 of 2 going')).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't load who's coming.")).toBeNull();
  });

  it('stops asking once the night is over', async () => {
    jest.useFakeTimers();
    // Ends in 10 seconds, so before the next refresh
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided(10 / 3600)] });
    await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');

    await tick();

    // The night moved to the past nights
    expect(screen.queryByText("Who's coming")).toBeNull();
    expect(screen.getByRole('tab', { name: 'Past, 1 plan' })).toBeOnTheScreen();
  });

  it('stops refreshing when the screen is left', async () => {
    jest.useFakeTimers();
    const { unmount } = await render(<GroupScreen />);
    await screen.findByText('1 of 2 going');
    await unmount();

    await tick();

    expect(getGroupAnswers).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the vote is open', { ...decided(), closedAt: null }, 'Current'],
    ['the vote ended in a tie', { ...decided(), winnerPlanIds: ['p1', 'p2'] }, 'Current'],
    ['the night is over', decided(-1), 'Past'],
  ])('asks nothing when %s', async (_when, round, tab) => {
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [round] });
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('tab', { name: new RegExp(`^${tab}`) }));

    expect(await screen.findByText('Second plan')).toBeOnTheScreen();
    expect(screen.queryByText("Who's coming")).toBeNull();
    expect(getGroupAnswers).not.toHaveBeenCalled();
  });
});
