import type { Plan } from '@/types/api';

// Coming and past nights in My plans (#309). Pure, so it can be tested with any clock.

const time = (iso: string) => new Date(iso).getTime();

/** A night is over once its last stop has ended. A plan without stops has no date and is never over. */
export function isOver(plan: Plan, now: Date): boolean {
  const last = plan.items.at(-1);
  return last !== undefined && time(last.endTime) <= now.getTime();
}

/**
 * Splits saved plans into nights still to come and nights that are over. A night is over once its last stop has
 * ended, so a plan that is on right now is still coming. A plan without stops has no date and counts as coming.
 *
 * Coming nights are soonest first (plans without stops last); past nights are the most recent first.
 */
export function splitByNight<T extends Plan>(plans: T[], now: Date): { coming: T[]; past: T[] } {
  const isPast = (plan: T) => isOver(plan, now);
  const start = (plan: T) => (plan.items[0] ? time(plan.items[0].startTime) : Number.MAX_VALUE);
  const end = (plan: T) => time(plan.items.at(-1)!.endTime);

  const coming = plans.filter((plan) => !isPast(plan)).sort((a, b) => start(a) - start(b));
  const past = plans.filter(isPast).sort((a, b) => end(b) - end(a));
  return { coming, past };
}
