import { isOver, splitByNight } from '@/features/plans/nights';
import type { Plan } from '@/types/api';

import { tapasPlan } from './fixtures/plans';

/** The tapas plan moved to another night: its two stops keep their times of day. */
function planOn(id: string, day: string): Plan {
  return {
    ...tapasPlan,
    id,
    items: tapasPlan.items.map((item) => ({
      ...item,
      startTime: item.startTime.replace('2026-10-30', day),
      endTime: item.endTime.replace('2026-10-30', day),
    })),
  };
}

const ids = (plans: Plan[]) => plans.map((plan) => plan.id);

describe('isOver', () => {
  it('is true from the end of the last stop', () => {
    expect(isOver(tapasPlan, new Date('2026-10-30T22:44:59Z'))).toBe(false);
    expect(isOver(tapasPlan, new Date('2026-10-30T22:45:00Z'))).toBe(true);
  });

  it('is never true for a plan without stops', () => {
    expect(isOver({ ...tapasPlan, items: [] }, new Date('2030-01-01T00:00:00Z'))).toBe(false);
  });
});

describe('splitByNight', () => {
  // The tapas night runs 19:30–22:45 UTC on 30 October.
  it('keeps a night that is on right now as coming, until its last stop ends', () => {
    expect(ids(splitByNight([tapasPlan], new Date('2026-10-30T22:44:00Z')).coming)).toEqual(['p1']);
    expect(ids(splitByNight([tapasPlan], new Date('2026-10-30T22:45:00Z')).past)).toEqual(['p1']);
  });

  it('lists coming nights soonest first and past nights most recent first', () => {
    const plans = [
      planOn('oct', '2026-10-30'),
      planOn('dec-20', '2026-12-20'),
      planOn('nov', '2026-11-14'),
      planOn('dec-10', '2026-12-10'),
    ];

    const { coming, past } = splitByNight(plans, new Date('2026-12-04T12:00:00Z'));

    expect(ids(coming)).toEqual(['dec-10', 'dec-20']);
    expect(ids(past)).toEqual(['nov', 'oct']);
  });

  it('counts a plan without stops as coming, after the dated ones', () => {
    const empty = { ...tapasPlan, id: 'empty', items: [] };

    const { coming, past } = splitByNight(
      [empty, planOn('dec', '2026-12-10')],
      new Date('2026-12-04T12:00:00Z'),
    );

    expect(ids(coming)).toEqual(['dec', 'empty']);
    expect(past).toEqual([]);
  });
});
