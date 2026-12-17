import { act, render, screen, userEvent } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { getVenue } from '@/api/venues';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { PlanCard } from '@/features/plans/plan-card';

import { pubLegend } from './fixtures/venues';

jest.mock('@/api/venues', () => ({ getVenue: jest.fn() }));

const originalOS = Platform.OS;

beforeEach(() => jest.mocked(getVenue).mockResolvedValue(pubLegend));
afterEach(() => {
  jest.clearAllMocks();
  Platform.OS = originalOS;
});

describe('PlanCard venue details', () => {
  it('opens the venue of a tapped stop and closes it again', async () => {
    const user = userEvent.setup();
    await render(<PlanCard plan={tapasPlan} />);

    await user.press(screen.getByRole('button', { name: /^Stop 2: Pub Legend/ }));

    expect(await screen.findByRole('header', { name: 'Pub Legend' })).toBeOnTheScreen();
    expect(getVenue).toHaveBeenCalledWith('6', expect.any(AbortSignal));
    // A plan that can't be changed (a received or shared plan) has no swap.
    expect(screen.queryByRole('button', { name: 'Swap this stop' })).not.toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('header', { name: 'Pub Legend' })).not.toBeVisible();
  });

  it('on Android swaps straight from the venue sheet', async () => {
    Platform.OS = 'android';
    const onSwapStop = jest.fn();
    const user = userEvent.setup();
    await render(<PlanCard plan={tapasPlan} onSwapStop={onSwapStop} />);

    await user.press(screen.getByRole('button', { name: /^Stop 1: Teresa Carles/ }));
    await user.press(await screen.findByRole('button', { name: 'Swap this stop' }));

    expect(onSwapStop).toHaveBeenCalledWith(0);
  });

  it('on iOS swaps once the venue sheet has slid away', async () => {
    Platform.OS = 'ios';
    const onSwapStop = jest.fn();
    const user = userEvent.setup();
    await render(<PlanCard plan={tapasPlan} onSwapStop={onSwapStop} />);

    await user.press(screen.getByRole('button', { name: /^Stop 2: Pub Legend/ }));
    // React Native calls the sheet's onDismiss on iOS once it is gone.
    const { onDismiss } = screen.getByTestId('venue-sheet').props as { onDismiss: () => void };
    await user.press(await screen.findByRole('button', { name: 'Swap this stop' }));
    expect(onSwapStop).not.toHaveBeenCalled();

    await act(async () => onDismiss());
    expect(onSwapStop).toHaveBeenCalledWith(1);
  });
});
