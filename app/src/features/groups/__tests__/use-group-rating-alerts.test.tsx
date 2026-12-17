import { renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { announceGroupRatings } from '@/features/groups/group-rating-alerts';
import { useGroupRatingAlerts } from '@/features/groups/use-group-rating-alerts';

jest.mock('@/features/groups/group-rating-alerts');

let onChange: ((state: AppStateStatus) => void) | undefined;
const remove = jest.fn();

beforeEach(() => {
  jest.mocked(announceGroupRatings).mockResolvedValue();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    onChange = listener as (state: AppStateStatus) => void;
    return { remove } as never;
  });
});

afterEach(() => {
  onChange = undefined;
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

describe('checking for group ratings', () => {
  it('checks when the app starts with an account and when it comes back', async () => {
    await renderHook(() => useGroupRatingAlerts('token-1'));
    expect(announceGroupRatings).toHaveBeenCalledTimes(1);
    expect(announceGroupRatings).toHaveBeenCalledWith(
      'token-1',
      expect.any(Date),
      expect.any(AbortSignal),
    );
    // Let the first check finish
    await Promise.resolve();
    await Promise.resolve();

    onChange?.('background');
    expect(announceGroupRatings).toHaveBeenCalledTimes(1);
    onChange?.('active');
    expect(announceGroupRatings).toHaveBeenCalledTimes(2);
  });

  it('runs one check at a time', async () => {
    jest.mocked(announceGroupRatings).mockReturnValue(new Promise(() => {}));
    await renderHook(() => useGroupRatingAlerts('token-1'));

    onChange?.('active');

    expect(announceGroupRatings).toHaveBeenCalledTimes(1);
  });

  it('does nothing without an account', async () => {
    await renderHook(() => useGroupRatingAlerts(null));

    expect(announceGroupRatings).not.toHaveBeenCalled();
  });

  it('stops checking when signed out', async () => {
    jest.mocked(announceGroupRatings).mockReturnValue(new Promise(() => {}));
    const { rerender } = await renderHook(
      ({ token }: { token: string | null }) => useGroupRatingAlerts(token),
      { initialProps: { token: 'token-1' } },
    );
    const signal = jest.mocked(announceGroupRatings).mock.calls[0]![2]!;

    await rerender({ token: null });

    expect(signal.aborted).toBe(true);
    expect(remove).toHaveBeenCalled();
  });
});
