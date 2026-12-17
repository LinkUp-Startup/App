import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { ApiError } from '@/api/client';
import { getGroup, listGroupPlans, removeGroupMember } from '@/api/groups';
import GroupScreen from '@/app/group/[id]';
import { GroupRefreshIntervalMs } from '@/features/groups/use-group';
import { tapasPlan as pastTapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { savePlanFor } from '@/features/plans/saved-plans-sync';
import type { Group } from '@/types/api';

import { crew, roundByBob as pastRoundByBob, upcomingPlan, upcomingRound } from './fixtures/groups';

// Plans still to come, so they show under Current
const roundByBob = upcomingRound(pastRoundByBob);
const tapasPlan = upcomingPlan(pastTapasPlan);

const mockParams: { id?: string } = { id: 'g1' };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void | (() => void)) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/groups');
jest.mock('@/features/plans/saved-plans-sync');
const mockAuth = {
  accessToken: 'token-1' as string | null,
  user: { id: 'u1' } as { id: string } | null,
};
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));

beforeEach(() => {
  // resetAllMocks takes away the stand-in's answer, which the plan tabs ask for
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.mocked(getGroup).mockResolvedValue(crew);
  jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [] });
});

afterEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockParams.id = 'g1';
  mockAuth.accessToken = 'token-1';
  mockAuth.user = { id: 'u1' };
});

describe('GroupScreen', () => {
  it('asks guests to log in', async () => {
    mockAuth.accessToken = null;
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(screen.getByRole('button', { name: 'Log in' }));

    expect(router.push).toHaveBeenCalledWith('/login');
    expect(getGroup).not.toHaveBeenCalled();
  });

  it('shows loading until the group arrives', async () => {
    jest.mocked(getGroup).mockReturnValue(new Promise(() => {}));

    await render(<GroupScreen />);

    expect(screen.getByText('Loading…')).toBeOnTheScreen();
  });

  it('does nothing without a group id', async () => {
    mockParams.id = undefined;

    await render(<GroupScreen />);

    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    expect(getGroup).not.toHaveBeenCalled();
  });

  it('shows the members with the owner and you marked', async () => {
    await render(<GroupScreen />);

    expect(await screen.findByText('Friday crew')).toBeOnTheScreen();
    expect(screen.getByText('2 members · You own this group')).toBeOnTheScreen();
    expect(screen.getByText('Ann (you)')).toBeOnTheScreen();
    expect(screen.getByText('Bob')).toBeOnTheScreen();
    expect(screen.getByText('Owner')).toBeOnTheScreen();
    expect(getGroup).toHaveBeenCalledWith('token-1', 'g1', expect.any(AbortSignal));
  });

  it('does not say a member owns the group', async () => {
    mockAuth.user = { id: 'u2' };
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole: 'member' });

    await render(<GroupScreen />);

    expect(await screen.findByText('2 members')).toBeOnTheScreen();
    expect(screen.getByText('Bob (you)')).toBeOnTheScreen();
  });

  it.each([
    ['the owner', 'u1', 'owner'],
    ['a member', 'u2', 'member'],
  ] as const)('lets %s add friends to the group', async (_who, userId, myRole) => {
    mockAuth.user = { id: userId };
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole });
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', { name: 'Add friends to the group' }));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/add-group-members',
      params: { groupId: 'g1' },
    });
  });

  it('says when there are no plans yet', async () => {
    await render(<GroupScreen />);

    expect(await screen.findByText(/No plans yet/)).toBeOnTheScreen();
    expect(listGroupPlans).toHaveBeenCalledWith('token-1', 'g1', expect.any(AbortSignal));
  });

  it('shows every plan of the group with who generated it', async () => {
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [roundByBob] });

    await render(<GroupScreen />);

    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(screen.getByText('Second plan')).toBeOnTheScreen();
    expect(screen.getByText(/^By Bob · .* · for 2 people$/)).toBeOnTheScreen();
  });

  it('shows plans another member generates while the group is open', async () => {
    jest.useFakeTimers();
    jest
      .mocked(listGroupPlans)
      .mockResolvedValueOnce({ rounds: [] })
      .mockResolvedValue({ rounds: [roundByBob] });
    await render(<GroupScreen />);
    expect(await screen.findByText(/No plans yet/)).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(GroupRefreshIntervalMs);
    });

    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
  });

  it('stops checking for plans when the screen is left', async () => {
    jest.useFakeTimers();
    const { unmount } = await render(<GroupScreen />);
    expect(await screen.findByText('Friday crew')).toBeOnTheScreen();
    await unmount();

    await act(async () => {
      jest.advanceTimersByTime(GroupRefreshIntervalMs * 3);
    });

    expect(listGroupPlans).toHaveBeenCalledTimes(1);
  });

  it('keeps what is on screen when a background refresh fails', async () => {
    jest.useFakeTimers();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await render(<GroupScreen />);
    expect(await screen.findByText('Friday crew')).toBeOnTheScreen();
    jest.mocked(listGroupPlans).mockRejectedValue(new ApiError(500, ''));

    await act(async () => {
      jest.advanceTimersByTime(GroupRefreshIntervalMs);
    });

    expect(screen.getByText('Friday crew')).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith('Could not refresh the group', expect.any(ApiError));
    warn.mockRestore();
  });

  it('explains when the group is gone and loads again', async () => {
    jest.mocked(getGroup).mockRejectedValueOnce(new ApiError(404, ''));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    expect(await screen.findByText(/no longer exists/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Friday crew')).toBeOnTheScreen();
  });

  it('opens the group plan form with the member count', async () => {
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', { name: 'Plan a night together' }));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/group-plan',
      params: { groupId: 'g1', groupSize: '2' },
    });
  });
});

describe('removing members', () => {
  const carlaMember = {
    userId: 'u3',
    displayName: 'Carla',
    role: 'member' as const,
    joinedAt: '2026-11-10T18:00:00Z',
  };
  const threeOfThem: Group = { ...crew, members: [...crew.members, carlaMember] };
  const remove = (name: string) => ({ name: `Remove ${name} from the group` });

  it('lets the owner remove others, but not themselves', async () => {
    await render(<GroupScreen />);

    expect(await screen.findByRole('button', remove('Bob'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Remove Ann/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Remove .* from the group$/ })).toHaveLength(1);
  });

  it('shows no remove button to a member who is not the owner', async () => {
    mockAuth.user = { id: 'u2' };
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole: 'member' });
    await render(<GroupScreen />);

    await screen.findByText('Bob (you)');

    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
  });

  it('asks to confirm first and removes nobody until it is confirmed', async () => {
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', remove('Bob')));

    expect(screen.getByText('Remove Bob from the group?')).toBeOnTheScreen();
    expect(screen.getByText(/You can add them back later/)).toBeOnTheScreen();
    expect(removeGroupMember).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', remove('Bob'))).toBeNull();
  });

  it('keeps the member when the owner changes their mind', async () => {
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', remove('Bob')));
    await user.press(screen.getByRole('button', { name: 'Keep Bob in the group' }));

    expect(removeGroupMember).not.toHaveBeenCalled();
    expect(screen.queryByText('Remove Bob from the group?')).toBeNull();
    expect(screen.getByRole('button', remove('Bob'))).toBeOnTheScreen();
  });

  it('removes the member once confirmed and shows the group without them', async () => {
    jest
      .mocked(getGroup)
      .mockResolvedValueOnce(crew)
      .mockResolvedValue({
        ...crew,
        members: [crew.members[0]],
      });
    jest.mocked(removeGroupMember).mockResolvedValue(undefined);
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', remove('Bob')));
    await user.press(screen.getByRole('button', { name: 'Yes, remove Bob' }));

    expect(removeGroupMember).toHaveBeenCalledWith('token-1', 'g1', 'u2');
    expect(await screen.findByText('1 member · You own this group')).toBeOnTheScreen();
    expect(screen.queryByText('Bob')).toBeNull();
    expect(screen.queryByText('Remove Bob from the group?')).toBeNull();
    // The group is still shown while it reloads: no flash of "Loading…" in between
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('shows that the removal is on its way and does not remove twice', async () => {
    let finish!: () => void;
    jest.mocked(removeGroupMember).mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('button', remove('Bob')));

    await user.press(screen.getByRole('button', { name: 'Yes, remove Bob' }));

    expect(screen.getByText('Removing…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Yes, remove Bob' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Keep Bob in the group' })).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.queryByText('Removing…')).toBeNull());
    expect(removeGroupMember).toHaveBeenCalledTimes(1);
  });

  it('only asks about one member at a time', async () => {
    jest.mocked(getGroup).mockResolvedValue(threeOfThem);
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', remove('Bob')));
    await user.press(screen.getByRole('button', remove('Carla')));

    expect(screen.getByText('Remove Carla from the group?')).toBeOnTheScreen();
    expect(screen.queryByText('Remove Bob from the group?')).toBeNull();
    expect(screen.getByRole('button', remove('Bob'))).toBeOnTheScreen();
  });

  it('shows why a removal failed and leaves the member in the group', async () => {
    jest
      .mocked(removeGroupMember)
      .mockRejectedValue(
        new ApiError(403, JSON.stringify({ title: "Only the group's owner can remove members." })),
      );
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', remove('Bob')));
    await user.press(screen.getByRole('button', { name: 'Yes, remove Bob' }));

    expect(await screen.findByText("Only the group's owner can remove members.")).toBeOnTheScreen();
    expect(screen.queryByText('Remove Bob from the group?')).toBeNull();
    expect(screen.getByText('Bob')).toBeOnTheScreen();
    expect(screen.getByRole('button', remove('Bob'))).toBeEnabled();
  });

  it('explains when the group is gone, and clears that when the next removal starts', async () => {
    jest.mocked(removeGroupMember).mockRejectedValue(new ApiError(404, ''));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', remove('Bob')));
    await user.press(screen.getByRole('button', { name: 'Yes, remove Bob' }));
    expect(await screen.findByText(/no longer exists/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', remove('Bob')));

    expect(screen.queryByText(/no longer exists/)).toBeNull();
    expect(screen.getByText('Remove Bob from the group?')).toBeOnTheScreen();
  });
});

describe('leaving the group', () => {
  const leave = { name: 'Leave group' };
  const asMember = () => {
    mockAuth.user = { id: 'u2' };
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole: 'member' });
  };

  it.each([
    ['the owner', 'u1', 'owner'],
    ['a member', 'u2', 'member'],
  ] as const)('lets %s leave', async (_who, userId, myRole) => {
    mockAuth.user = { id: userId };
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole });
    await render(<GroupScreen />);

    expect(await screen.findByRole('button', leave)).toBeOnTheScreen();
  });

  it('asks to confirm first and leaves nothing until it is confirmed', async () => {
    asMember();
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', leave));

    expect(screen.getByText('Leave Friday crew?')).toBeOnTheScreen();
    expect(screen.getByText(/You will no longer see its plans or vote/)).toBeOnTheScreen();
    expect(removeGroupMember).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', leave)).toBeNull();
  });

  it('says what happens when the owner leaves a group with other members', async () => {
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', leave));

    expect(
      screen.getByText(
        /You own this group\. When you leave, the member who has been in it the longest becomes the owner/,
      ),
    ).toBeOnTheScreen();
  });

  it('says the group is deleted when the last member leaves', async () => {
    jest.mocked(getGroup).mockResolvedValue({ ...crew, members: [crew.members[0]] });
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', leave));

    expect(
      screen.getByText('You are the only member, so the group and its plans will be deleted.'),
    ).toBeOnTheScreen();
  });

  it('stays in the group when the person changes their mind', async () => {
    asMember();
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', leave));
    await user.press(screen.getByRole('button', { name: 'Stay in the group' }));

    expect(removeGroupMember).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Leave Friday crew?')).toBeNull();
    expect(screen.getByRole('button', leave)).toBeOnTheScreen();
  });

  it('leaves with their own id and goes to the list of groups', async () => {
    asMember();
    jest.mocked(removeGroupMember).mockResolvedValue(undefined);
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', leave));
    await user.press(screen.getByRole('button', { name: 'Yes, leave Friday crew' }));

    expect(removeGroupMember).toHaveBeenCalledWith('token-1', 'g1', 'u2');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/groups'));
  });

  it('shows that leaving is on its way and does not leave twice', async () => {
    asMember();
    let finish!: () => void;
    jest.mocked(removeGroupMember).mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('button', leave));

    await user.press(screen.getByRole('button', { name: 'Yes, leave Friday crew' }));

    expect(screen.getByText('Leaving…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Yes, leave Friday crew' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stay in the group' })).toBeDisabled();
    expect(router.replace).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/groups'));
    expect(removeGroupMember).toHaveBeenCalledTimes(1);
  });

  it('shows why leaving failed and keeps the person in the group', async () => {
    asMember();
    jest.mocked(removeGroupMember).mockRejectedValue(new ApiError(404, ''));
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', leave));
    await user.press(screen.getByRole('button', { name: 'Yes, leave Friday crew' }));

    expect(await screen.findByText(/no longer exists/)).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Leave Friday crew?')).toBeNull();
    expect(screen.getByRole('button', leave)).toBeEnabled();
  });

  it('clears the error of a failed leave when the person tries again', async () => {
    asMember();
    jest.mocked(removeGroupMember).mockRejectedValue(new ApiError(404, ''));
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await user.press(await screen.findByRole('button', leave));
    await user.press(screen.getByRole('button', { name: 'Yes, leave Friday crew' }));
    expect(await screen.findByText(/no longer exists/)).toBeOnTheScreen();

    await user.press(screen.getByRole('button', leave));

    expect(screen.queryByText(/no longer exists/)).toBeNull();
    expect(screen.getByText('Leave Friday crew?')).toBeOnTheScreen();
  });
});

describe('current and past plans', () => {
  it('splits the plans into nights to come and nights that are over', async () => {
    const past = {
      ...pastRoundByBob,
      id: 'r0',
      closedAt: '2026-10-29T21:00:00Z',
      winnerPlanIds: ['p2'],
    };
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [roundByBob, past] });
    const user = userEvent.setup();
    await render(<GroupScreen />);

    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Current, 1 plan' })).toBeSelected();
    expect(screen.queryByText("The group's plan")).toBeNull();

    await user.press(screen.getByRole('tab', { name: 'Past, 1 plan' }));

    expect(await screen.findByText("The group's plan")).toBeOnTheScreen();
    expect(screen.queryByText('Tapas and drinks')).toBeNull();
    expect(screen.getByText('Second plan')).toBeOnTheScreen();
  });

  it('says what each tab holds when it is empty', async () => {
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [roundByBob] });
    const user = userEvent.setup();
    await render(<GroupScreen />);
    await screen.findByText('Tapas and drinks');

    await user.press(screen.getByRole('tab', { name: 'Past, 0 plans' }));

    expect(
      screen.getByText('No nights out yet. The nights the group has been out on will be here.'),
    ).toBeOnTheScreen();
  });
});

describe('the plan the group chose', () => {
  const closedAt = '2026-11-20T21:00:00Z';
  const follow = { name: 'Follow this plan' };
  // roundByBob has the plans p1 "Tapas and drinks" and p2 "Second plan"
  const decided = { ...roundByBob, closedAt, winnerPlanIds: ['p2'] };

  it('shows only the winning plan of a closed vote, marked as the group plan, with a way to follow it', async () => {
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided] });
    await render(<GroupScreen />);

    expect(await screen.findByText('Second plan')).toBeOnTheScreen();
    expect(screen.queryByText('Tapas and drinks')).toBeNull();
    expect(screen.getByText("The group's plan")).toBeOnTheScreen();
    expect(screen.getByRole('button', follow)).toBeOnTheScreen();
  });

  it('lets every member follow it', async () => {
    mockAuth.user = { id: 'u2' };
    jest.mocked(getGroup).mockResolvedValue({ ...crew, myRole: 'member' });
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [decided] });
    jest.mocked(savePlanFor).mockResolvedValue('account');
    const user = userEvent.setup();
    await render(<GroupScreen />);

    await user.press(await screen.findByRole('button', follow));

    expect(savePlanFor).toHaveBeenCalledWith(decided.plans[1], 'token-1');
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/tonight/[id]', params: { id: 'p2' } }),
    );
  });

  it.each([
    ['an open vote, even when a plan leads', { closedAt: null, winnerPlanIds: ['p2'] }],
    ['a closed tie', { closedAt, winnerPlanIds: ['p1', 'p2'] }],
    ['a vote closed without votes', { closedAt, winnerPlanIds: [] }],
  ])('keeps showing every plan of %s', async (_what, state) => {
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [{ ...roundByBob, ...state }] });
    await render(<GroupScreen />);

    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(screen.getByText('Second plan')).toBeOnTheScreen();
    expect(screen.queryByText("The group's plan")).toBeNull();
    expect(screen.queryByRole('button', follow)).toBeNull();
  });

  it('keeps showing every plan when the server does not send the winners yet', async () => {
    const older = { ...roundByBob, closedAt } as Partial<typeof roundByBob>;
    delete older.winnerPlanIds;
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [older as typeof roundByBob] });
    await render(<GroupScreen />);

    expect(await screen.findByText('Tapas and drinks')).toBeOnTheScreen();
    expect(screen.getByText('Second plan')).toBeOnTheScreen();
    expect(screen.queryByRole('button', follow)).toBeNull();
  });

  it('only trims the round that was decided', async () => {
    const other = {
      ...roundByBob,
      id: 'r2',
      plans: [
        { ...tapasPlan, id: 'p3', title: 'Other one' },
        { ...tapasPlan, id: 'p4', title: 'Other two' },
      ],
    };
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [other, decided] });
    await render(<GroupScreen />);

    // The open round shows both plans; the decided one only its winner
    expect(await screen.findByText('Other one')).toBeOnTheScreen();
    expect(screen.getByText('Other two')).toBeOnTheScreen();
    expect(screen.getByText('Second plan')).toBeOnTheScreen();
    expect(screen.queryByText('Tapas and drinks')).toBeNull();
    expect(screen.getAllByRole('button', follow)).toHaveLength(1);
  });
});
