import AsyncStorage from '@react-native-async-storage/async-storage';

// Group nights are only checked for a few days, so remembering the latest ones is enough.
const MaxRemembered = 50;

type Counts = Record<string, number>;

/**
 * For each group night (by round id), how many other members had rated it at some point (#417), so the same
 * ratings are not brought up twice.
 */
function ratingCounts(key: string) {
  async function get(): Promise<Counts> {
    try {
      const raw = await AsyncStorage.getItem(key);
      const value: unknown = raw ? JSON.parse(raw) : {};
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
      return Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, number] => typeof entry[1] === 'number',
        ),
      );
    } catch {
      // Unreadable storage is the same as nothing remembered: the latest ratings may come up again, once.
      return {};
    }
  }

  async function remember(roundId: string, othersRated: number): Promise<void> {
    const { [roundId]: _previous, ...rest } = await get();
    // Newest first, so the oldest are the ones dropped
    const entries = [[roundId, othersRated] as const, ...Object.entries(rest)].slice(
      0,
      MaxRemembered,
    );
    await AsyncStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  }

  return { get, remember };
}

/** How many had rated when the owner was last notified. */
export const notifiedRatings = ratingCounts('linkup.groupRatingNotified.v1');
