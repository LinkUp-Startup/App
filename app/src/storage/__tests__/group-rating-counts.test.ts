import AsyncStorage from '@react-native-async-storage/async-storage';

import { notifiedRatings } from '@/storage/group-rating-counts';

const KEY = 'linkup.groupRatingNotified.v1';

beforeEach(() => AsyncStorage.clear());

describe('how many had rated when the owner was told', () => {
  it('starts with nothing remembered', async () => {
    await expect(notifiedRatings.get()).resolves.toEqual({});
  });

  it('remembers the latest count of each night', async () => {
    await notifiedRatings.remember('r1', 1);
    await notifiedRatings.remember('r2', 2);
    await notifiedRatings.remember('r1', 3);

    await expect(notifiedRatings.get()).resolves.toEqual({ r1: 3, r2: 2 });
  });

  it('only keeps the latest nights', async () => {
    for (let i = 0; i < 60; i++) await notifiedRatings.remember(`round-${i}`, i);

    const counts = await notifiedRatings.get();
    expect(Object.keys(counts)).toHaveLength(50);
    expect(counts['round-59']).toBe(59);
    expect(counts).not.toHaveProperty('round-0');
  });

  it('treats unreadable storage as nothing remembered', async () => {
    for (const raw of ['{not json', JSON.stringify(['r1']), JSON.stringify(null), '3']) {
      await AsyncStorage.setItem(KEY, raw);
      await expect(notifiedRatings.get()).resolves.toEqual({});
    }
  });

  it('ignores entries that are not counts', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ r1: 2, r2: '3', r3: null }));

    await expect(notifiedRatings.get()).resolves.toEqual({ r1: 2 });
  });
});
