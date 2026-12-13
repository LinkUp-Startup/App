import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'linkup.ratingCardDismissed.v1';
// Plans are only asked about for a few days, so remembering the latest ones is enough.
const MaxRemembered = 50;

/** The ids of the plans whose "How was last night?" card was dismissed on this phone. */
export async function getDismissedRatingPlans(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // Unreadable storage is the same as nothing dismissed: the card is shown again, which is harmless.
    return [];
  }
}

/** Remembers that the card was dismissed for this plan, so it isn't shown again. */
export async function dismissRatingCard(planId: string): Promise<void> {
  const ids = await getDismissedRatingPlans();
  if (ids.includes(planId)) return;
  await AsyncStorage.setItem(KEY, JSON.stringify([planId, ...ids].slice(0, MaxRemembered)));
}
