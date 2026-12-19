import {
  likedPercent,
  ratedLine,
  ratingNotice,
  RatingNewsDays,
  recentGroupNights,
} from '@/features/groups/group-rating';
import type { GroupPlanRound, GroupRating } from '@/types/api';

import { roundByBob } from './fixtures/groups';

const now = new Date('2026-12-17T12:00:00Z');
const hour = 60 * 60 * 1000;
const day = 24 * hour;

/** The round, closed with p2 as the winner, its night ending at the given time. */
function round(end: Date, overrides: Partial<GroupPlanRound> = {}): GroupPlanRound {
  return {
    ...roundByBob,
    closedAt: '2026-12-01T21:00:00Z',
    winnerPlanIds: ['p2'],
    plans: roundByBob.plans.map((plan) => ({
      ...plan,
      items: plan.items.map((item) => ({
        ...item,
        startTime: new Date(end.getTime() - hour).toISOString(),
        endTime: end.toISOString(),
      })),
    })),
    ...overrides,
  };
}

const rating = (averageLiked: number | null, ratedCount: number, memberCount = 3): GroupRating => ({
  roundId: 'r1',
  planId: 'p2',
  averageLiked,
  ratedCount,
  memberCount,
});

describe('the group rating', () => {
  it('reads as a percentage', () => {
    expect(likedPercent(0.75)).toBe('75%');
    expect(likedPercent(0.67)).toBe('67%');
    expect(likedPercent(0)).toBe('0%');
    expect(likedPercent(1)).toBe('100%');
  });

  it('says how many members rated', () => {
    expect(ratedLine(rating(0.5, 2))).toBe('2 of 3 members rated it');
    expect(ratedLine(rating(1, 1, 1))).toBe('1 of 1 member rated it');
  });

  it('tells the owner how the group liked the night', () => {
    const plan = round(now).plans[1]!;

    expect(ratingNotice('Friday crew', plan, rating(0.75, 2))).toEqual({
      title: 'Friday crew rated Second plan',
      body: 'On average they liked 75% of the stops. 2 of 3 members rated it.',
    });
  });

  it('tells a night nobody liked apart from one nobody rated', () => {
    const plan = round(now).plans[1]!;

    expect(ratingNotice('Friday crew', plan, rating(0, 1)).body).toBe(
      'On average they liked 0% of the stops. 1 of 3 members rated it.',
    );
    expect(ratingNotice('Friday crew', plan, rating(null, 0)).body).toBe(
      '0 of 3 members rated it.',
    );
  });
});

describe('recent group nights', () => {
  it('are the chosen plans of nights that ended in the last few days', () => {
    const yesterday = round(new Date(now.getTime() - day));

    expect(recentGroupNights([yesterday], now)).toEqual([
      { round: yesterday, plan: yesterday.plans[1] },
    ]);
    const lastDay = round(new Date(now.getTime() - RatingNewsDays * day));
    expect(recentGroupNights([lastDay], now)).toHaveLength(1);
  });

  it('leave out nights still to come, older nights and rounds without a chosen plan', () => {
    const ended = new Date(now.getTime() - hour);

    expect(
      recentGroupNights(
        [
          round(new Date(now.getTime() + hour)),
          round(new Date(now.getTime() - RatingNewsDays * day - hour)),
          round(ended, { closedAt: null }),
          round(ended, { winnerPlanIds: ['p1', 'p2'] }),
        ],
        now,
      ),
    ).toEqual([]);
  });
});
