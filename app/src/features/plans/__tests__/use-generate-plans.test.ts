import { act, renderHook } from '@testing-library/react-native';

import { generatePlans } from '@/api/plans';
import { useGeneratePlans } from '@/features/plans/use-generate-plans';
import type { NightPreferences, Plan } from '@/types/api';

import { tapasPlan } from './fixtures/plans';

jest.mock('@/api/plans', () => ({ generatePlans: jest.fn() }));
const generatePlansMock = jest.mocked(generatePlans);

const preferences = { activities: ['dinner'] } as unknown as NightPreferences;
const Minimum = 5_000;

/** Answers after `ms`, with `plans` or an error. */
function answerAfter(ms: number, result: Plan[] | Error) {
  generatePlansMock.mockImplementation(
    () =>
      new Promise((resolve, reject) =>
        setTimeout(
          () => (result instanceof Error ? reject(result) : resolve({ plans: result })),
          ms,
        ),
      ),
  );
}

const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }));
afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('useGeneratePlans with a minimum time', () => {
  it('holds plans that come back in 2 s until 5 s have passed', async () => {
    answerAfter(2_000, [tapasPlan]);
    const { result } = await renderHook(() => useGeneratePlans(preferences, null, Minimum));

    await wait(4_999);
    expect(result.current.state.status).toBe('loading');

    await wait(1);
    expect(result.current.state).toEqual({ status: 'success', plans: [tapasPlan] });
  });

  it('shows plans that take longer as soon as they come back', async () => {
    answerAfter(7_000, [tapasPlan]);
    const { result } = await renderHook(() => useGeneratePlans(preferences, null, Minimum));

    await wait(6_999);
    expect(result.current.state.status).toBe('loading');

    await wait(1);
    expect(result.current.state.status).toBe('success');
  });

  it('shows an error straight away, without waiting', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    answerAfter(1_000, new Error('boom'));
    const { result } = await renderHook(() => useGeneratePlans(preferences, null, Minimum));

    await wait(1_000);
    expect(result.current.state.status).toBe('error');
  });

  it('starts the minimum over when you try again', async () => {
    answerAfter(1_000, new Error('boom'));
    const { result } = await renderHook(() => useGeneratePlans(preferences, null, Minimum));
    await wait(1_000);

    answerAfter(1_000, [tapasPlan]);
    await act(async () => result.current.retry());
    await wait(4_999);
    expect(result.current.state.status).toBe('loading');

    await wait(1);
    expect(result.current.state.status).toBe('success');
  });

  it('does not show held plans after leaving the screen', async () => {
    answerAfter(1_000, [tapasPlan]);
    const { result, unmount } = await renderHook(() =>
      useGeneratePlans(preferences, null, Minimum),
    );
    await wait(1_000);
    await unmount();

    await wait(Minimum);
    expect(result.current.state.status).toBe('loading');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('shows plans straight away without a minimum', async () => {
    answerAfter(500, [tapasPlan]);
    const { result } = await renderHook(() => useGeneratePlans(preferences, null));

    await wait(500);
    expect(result.current.state.status).toBe('success');
  });
});
