import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

import { ApiError, NetworkError } from '@/api/client';
import { getGroupRating, listGroupPlans, listGroups } from '@/api/groups';
import { getPlanRatings } from '@/api/ratings';
import {
  announceGroupRatings,
  groupRatingNews,
  ratingNoticeGroupId,
} from '@/features/groups/group-rating-alerts';
import type { GroupPlanRound, GroupSummary } from '@/types/api';

import { crewSummary, roundByBob } from './fixtures/groups';

jest.mock('@/api/groups');
jest.mock('@/api/ratings');

const now = new Date('2026-12-17T12:00:00Z');
const hour = 60 * 60 * 1000;

/** Last night of the group: closed with p2 as the winner, ended an hour before now. */
const lastNight: GroupPlanRound = {
  ...roundByBob,
  closedAt: '2026-12-16T18:00:00Z',
  winnerPlanIds: ['p2'],
  plans: roundByBob.plans.map((plan) => ({
    ...plan,
    items: plan.items.map((item) => ({
      ...item,
      startTime: new Date(now.getTime() - 2 * hour).toISOString(),
      endTime: new Date(now.getTime() - hour).toISOString(),
    })),
  })),
};

const scheduled = () =>
  jest.mocked(Notifications.scheduleNotificationAsync).mock.calls.map(([n]) => n);

/** The group's rating: how many rated, and whether the owner is one of them. */
function rated(ratedCount: number, { mine = false, averageLiked = 0.5 } = {}) {
  jest.mocked(getGroupRating).mockResolvedValue({
    roundId: 'r1',
    planId: 'p2',
    averageLiked: ratedCount === 0 ? null : averageLiked,
    ratedCount,
    memberCount: 3,
  });
  jest
    .mocked(getPlanRatings)
    .mockResolvedValue({ ratings: mine ? [{ position: 0, liked: true }] : [] } as never);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.mocked(Notifications.scheduleNotificationAsync).mockClear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(listGroups).mockResolvedValue({ groups: [crewSummary] });
  jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [lastNight] });
});

afterEach(() => {
  jest.restoreAllMocks();
  // Not resetAllMocks: that would also take the stored data away from the stand-in storage
  for (const mock of [listGroups, listGroupPlans, getGroupRating, getPlanRatings])
    jest.mocked(mock).mockReset();
  jest.mocked(Notifications.requestPermissionsAsync).mockClear();
});

describe('telling the owner how the group rated its night', () => {
  it('notifies the owner, and opens the group from the notification', async () => {
    rated(2, { averageLiked: 0.75 });

    await announceGroupRatings('token-1', now);

    expect(getGroupRating).toHaveBeenCalledWith('token-1', 'g1', 'r1', undefined);
    expect(scheduled()).toEqual([
      {
        identifier: 'linkup-group-rating:r1',
        content: {
          title: 'Friday crew rated Second plan',
          body: 'On average they liked 75% of the stops. 2 of 3 members rated it.',
          data: { kind: 'group-rating', groupId: 'g1' },
        },
        trigger: null,
      },
    ]);
    const tap = { notification: { request: { content: scheduled()[0]!.content } } };
    expect(ratingNoticeGroupId(tap as Notifications.NotificationResponse)).toBe('g1');
  });

  it('tells about the same ratings only once, and again when more members rate', async () => {
    rated(1);
    await announceGroupRatings('token-1', now);
    await announceGroupRatings('token-1', now);
    expect(scheduled()).toHaveLength(1);

    rated(2);
    await announceGroupRatings('token-1', now);

    expect(scheduled()).toHaveLength(2);
    expect(scheduled()[1]!.content.body).toBe(
      'On average they liked 50% of the stops. 2 of 3 members rated it.',
    );
  });

  it("does not count the owner's own rating as news", async () => {
    rated(1, { mine: true });
    await announceGroupRatings('token-1', now);
    expect(scheduled()).toEqual([]);

    rated(2, { mine: true });
    await announceGroupRatings('token-1', now);
    expect(scheduled()).toHaveLength(1);
  });

  it('counts an owner who never saved the night as not having rated it', async () => {
    rated(1);
    jest.mocked(getPlanRatings).mockRejectedValue(new ApiError(404, 'Not found'));

    await announceGroupRatings('token-1', now);

    expect(scheduled()).toHaveLength(1);
  });

  it('says nothing before anyone rates, and about groups the account does not own', async () => {
    rated(0);
    await announceGroupRatings('token-1', now);

    const member: GroupSummary = { ...crewSummary, id: 'g2', myRole: 'member' };
    jest.mocked(listGroups).mockResolvedValue({ groups: [member] });
    rated(2);
    await announceGroupRatings('token-1', now);

    expect(scheduled()).toEqual([]);
    expect(listGroupPlans).not.toHaveBeenCalledWith('token-1', 'g2', undefined);
  });

  it('tries again next time when notifications are not allowed', async () => {
    rated(1);
    const denied = { granted: false, canAskAgain: false, status: 'denied' };
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce(denied as never);

    await announceGroupRatings('token-1', now);
    expect(scheduled()).toEqual([]);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();

    await announceGroupRatings('token-1', now);
    expect(scheduled()).toHaveLength(1);
  });

  it('asks for permission when it can', async () => {
    rated(1);
    const notYet = { granted: false, canAskAgain: true, status: 'undetermined' };
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce(notYet as never);

    await announceGroupRatings('token-1', now);

    expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
    expect(scheduled()).toHaveLength(1);
  });

  it('goes on with the other groups when one cannot be loaded', async () => {
    const other: GroupSummary = { ...crewSummary, id: 'g2', name: 'Book club' };
    jest.mocked(listGroups).mockResolvedValue({ groups: [crewSummary, other] });
    jest
      .mocked(listGroupPlans)
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce({ rounds: [{ ...lastNight, id: 'r2' }] });
    rated(1);

    await announceGroupRatings('token-1', now);

    expect(scheduled().map((n) => n.content.title)).toEqual(['Book club rated Second plan']);
    expect(console.warn).toHaveBeenCalled();
  });
});

describe('the news about group ratings', () => {
  it('lists the nights other members rated, the most recent first', async () => {
    const earlier: GroupPlanRound = {
      ...lastNight,
      id: 'r0',
      plans: lastNight.plans.map((plan) => ({
        ...plan,
        items: plan.items.map((item) => ({
          ...item,
          startTime: new Date(now.getTime() - 26 * hour).toISOString(),
          endTime: new Date(now.getTime() - 25 * hour).toISOString(),
        })),
      })),
    };
    jest.mocked(listGroupPlans).mockResolvedValue({ rounds: [earlier, lastNight] });
    rated(1);

    const news = await groupRatingNews('token-1', now);

    expect(news.map((item) => [item.round.id, item.othersRated])).toEqual([
      ['r1', 1],
      ['r0', 1],
    ]);
  });

  it('leaves out nights only the owner rated', async () => {
    rated(1, { mine: true });

    expect(await groupRatingNews('token-1', now)).toEqual([]);
  });
});

describe('rating notifications', () => {
  it('are told apart from other notifications', () => {
    const tap = (data: object) =>
      ({ notification: { request: { content: { data } } } }) as Notifications.NotificationResponse;

    expect(ratingNoticeGroupId(tap({ planId: 'p1' }))).toBeNull();
    expect(ratingNoticeGroupId(tap({ groupId: 'g1' }))).toBeNull();
    expect(ratingNoticeGroupId(undefined)).toBeNull();
  });
});
