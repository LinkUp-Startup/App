import { allRated, lastNight, RatingWindowDays } from '@/features/ratings/last-night';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import type { SavedPlan } from '@/storage/saved-plans';

const HOUR = 60 * 60 * 1000;
// Friday night: the last stop of tapasPlan ends at 22:45 UTC
const lastStopEnd = Date.parse('2026-10-30T22:45:00Z');
const hoursAfterTheNight = (hours: number) => new Date(lastStopEnd + hours * HOUR);

function saved(overrides: Partial<SavedPlan> = {}): SavedPlan {
  return { ...tapasPlan, savedAt: '2026-10-29T10:00:00Z', synced: true, ...overrides };
}

const none = new Set<string>();

describe('lastNight', () => {
  it('is the plan once its last stop has ended', () => {
    expect(lastNight([saved()], hoursAfterTheNight(1), none)?.id).toBe('p1');
  });

  it('is nothing while the night is still going on', () => {
    expect(lastNight([saved()], hoursAfterTheNight(-1), none)).toBeUndefined();
  });

  it('is nothing before the night has started', () => {
    expect(lastNight([saved()], new Date('2026-10-29T12:00:00Z'), none)).toBeUndefined();
  });

  it('stops asking after a few days', () => {
    const justInside = hoursAfterTheNight(RatingWindowDays * 24);
    const justOutside = hoursAfterTheNight(RatingWindowDays * 24 + 1);

    expect(lastNight([saved()], justInside, none)).toBeDefined();
    expect(lastNight([saved()], justOutside, none)).toBeUndefined();
  });

  it('only asks about plans the account has, because ratings belong to the account', () => {
    expect(lastNight([saved({ synced: undefined })], hoursAfterTheNight(1), none)).toBeUndefined();
    expect(lastNight([saved({ synced: false })], hoursAfterTheNight(1), none)).toBeUndefined();
  });

  it('skips a dismissed plan', () => {
    expect(lastNight([saved()], hoursAfterTheNight(1), new Set(['p1']))).toBeUndefined();
  });

  it('picks the plan whose night ended last, not the one saved last', () => {
    const earlier = saved({
      id: 'earlier',
      savedAt: '2026-11-01T10:00:00Z',
      items: tapasPlan.items.map((item) => ({
        ...item,
        startTime: new Date(Date.parse(item.startTime) - 24 * HOUR).toISOString(),
        endTime: new Date(Date.parse(item.endTime) - 24 * HOUR).toISOString(),
      })),
    });

    expect(lastNight([earlier, saved()], hoursAfterTheNight(1), none)?.id).toBe('p1');
    expect(lastNight([saved(), earlier], hoursAfterTheNight(1), none)?.id).toBe('p1');
  });

  it('falls back to an older night when the newest one was dismissed', () => {
    const older = saved({
      id: 'older',
      items: tapasPlan.items.map((item) => ({
        ...item,
        startTime: new Date(Date.parse(item.startTime) - 24 * HOUR).toISOString(),
        endTime: new Date(Date.parse(item.endTime) - 24 * HOUR).toISOString(),
      })),
    });

    expect(lastNight([saved(), older], hoursAfterTheNight(1), new Set(['p1']))?.id).toBe('older');
  });

  it('ignores a plan without stops and one with unreadable times', () => {
    const empty = saved({ id: 'empty', items: [] });
    const broken = saved({
      id: 'broken',
      items: tapasPlan.items.map((item) => ({ ...item, endTime: 'not a time' })),
    });

    expect(lastNight([empty, broken], hoursAfterTheNight(1), none)).toBeUndefined();
  });

  it('is nothing without plans', () => {
    expect(lastNight([], hoursAfterTheNight(1), none)).toBeUndefined();
  });
});

describe('allRated', () => {
  it('is true once every stop has a like or a dislike', () => {
    expect(allRated(saved(), { 0: true, 1: false })).toBe(true);
  });

  it('is false while a stop is not rated, and for a plan nobody rated', () => {
    expect(allRated(saved(), { 1: false })).toBe(false);
    expect(allRated(saved(), {})).toBe(false);
  });
});
