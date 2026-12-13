import type { SavedPlan } from '@/storage/saved-plans';

// Rate your night (#339): which plan to ask about on the home screen. Pure, so it can be tested with any clock.

/** A night is asked about from the end of its last stop until this many days later. */
export const RatingWindowDays = 3;
const DAY = 24 * 60 * 60 * 1000;

const time = (iso: string) => new Date(iso).getTime();

/** When the plan's last stop ends, or undefined for a plan without stops. */
function endOf(plan: SavedPlan): number | undefined {
  const times = plan.items.map((item) => time(item.endTime)).filter((t) => !Number.isNaN(t));
  return times.length > 0 ? Math.max(...times) : undefined;
}

/**
 * The night to ask about: the most recent plan that has ended, within the last few days, that the account has
 * (ratings belong to the account, so a plan only on this phone can't be rated) and wasn't dismissed.
 */
export function lastNight(
  plans: readonly SavedPlan[],
  now: Date,
  dismissed: ReadonlySet<string>,
): SavedPlan | undefined {
  const at = now.getTime();
  let found: { plan: SavedPlan; ended: number } | undefined;
  for (const plan of plans) {
    if (!plan.synced || dismissed.has(plan.id)) continue;
    const ended = endOf(plan);
    if (ended === undefined || ended > at || at - ended > RatingWindowDays * DAY) continue;
    if (!found || ended > found.ended) found = { plan, ended };
  }
  return found?.plan;
}

/** True when every stop of the plan has a rating (position is the stop's place in the plan, from 0). */
export function allRated(plan: SavedPlan, ratings: Readonly<Record<number, boolean>>): boolean {
  return plan.items.every((_, position) => ratings[position] !== undefined);
}
