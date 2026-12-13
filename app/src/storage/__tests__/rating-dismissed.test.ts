import AsyncStorage from '@react-native-async-storage/async-storage';

import { dismissRatingCard, getDismissedRatingPlans } from '@/storage/rating-dismissed';

beforeEach(() => AsyncStorage.clear());

describe('dismissed rating cards', () => {
  it('starts with nothing dismissed', async () => {
    await expect(getDismissedRatingPlans()).resolves.toEqual([]);
  });

  it('remembers a dismissed plan, newest first, without duplicates', async () => {
    await dismissRatingCard('a');
    await dismissRatingCard('b');
    await dismissRatingCard('a');

    await expect(getDismissedRatingPlans()).resolves.toEqual(['b', 'a']);
  });

  it('only keeps the latest ones', async () => {
    for (let i = 0; i < 60; i++) await dismissRatingCard(`plan-${i}`);

    const ids = await getDismissedRatingPlans();
    expect(ids).toHaveLength(50);
    expect(ids[0]).toBe('plan-59');
    expect(ids).not.toContain('plan-0');
  });

  it('treats unreadable storage as nothing dismissed', async () => {
    await AsyncStorage.setItem('linkup.ratingCardDismissed.v1', '{not json');
    await expect(getDismissedRatingPlans()).resolves.toEqual([]);

    await AsyncStorage.setItem('linkup.ratingCardDismissed.v1', JSON.stringify({ a: 1 }));
    await expect(getDismissedRatingPlans()).resolves.toEqual([]);
  });

  it('ignores entries that are not plan ids', async () => {
    await AsyncStorage.setItem(
      'linkup.ratingCardDismissed.v1',
      JSON.stringify(['a', 3, null, 'b']),
    );

    await expect(getDismissedRatingPlans()).resolves.toEqual(['a', 'b']);
  });
});
