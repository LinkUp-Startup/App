import { act, render, screen, userEvent } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

import { startCheckout } from '@/api/billing';
import { ApiError } from '@/api/client';
import { PremiumCard } from '@/features/premium/premium-card';
import type { User } from '@/types/api';

const mockAuth: { user: User | null; accessToken: string | null; refreshUser: jest.Mock } = {
  user: null,
  accessToken: null,
  refreshUser: jest.fn(async () => {}),
};
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));
jest.mock('@/api/billing', () => ({ startCheckout: jest.fn() }));

const free: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann',
  isPremium: false,
  premiumUntil: null,
  currency: 'EUR',
  changeTokensLeft: 1,
};

let appStateListener: ((state: string) => void) | undefined;

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.user = free;
  mockAuth.accessToken = 'token-1';
  mockAuth.refreshUser.mockClear();
  jest.mocked(startCheckout).mockReset();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: string) => void;
    return { remove: jest.fn() };
  });
});

afterEach(() => jest.restoreAllMocks());

describe('PremiumCard', () => {
  it('shows the free plan and what premium adds', async () => {
    await render(<PremiumCard />);

    expect(screen.getByText('Free plan')).toBeOnTheScreen();
    expect(screen.getByText('No ads')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Go premium' })).toBeOnTheScreen();
  });

  it('shows until when a premium account is premium, without the button', async () => {
    mockAuth.user = { ...free, isPremium: true, premiumUntil: '2026-12-31T12:00:00Z' };
    await render(<PremiumCard />);

    expect(screen.getByText('Premium')).toBeOnTheScreen();
    expect(screen.getByText(/^Until /)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Go premium' })).not.toBeOnTheScreen();
  });

  it('shows nothing to a guest', async () => {
    mockAuth.user = null;
    mockAuth.accessToken = null;
    await render(<PremiumCard />);

    expect(screen.queryByText('Free plan')).not.toBeOnTheScreen();
  });

  it('opens Checkout and fetches the account again when the user comes back', async () => {
    jest
      .mocked(startCheckout)
      .mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    await render(<PremiumCard />);

    await userEvent.setup().press(screen.getByRole('button', { name: 'Go premium' }));

    expect(startCheckout).toHaveBeenCalledWith('token-1');
    expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1');
    expect(mockAuth.refreshUser).not.toHaveBeenCalled();

    await act(async () => appStateListener?.('active'));
    expect(mockAuth.refreshUser).toHaveBeenCalledTimes(1);

    // Only the return from Checkout refreshes, not every time the app comes back.
    await act(async () => appStateListener?.('active'));
    expect(mockAuth.refreshUser).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      new ApiError(503, 'Payments are not available right now.'),
      'Payments are not available right now.',
    ],
    [new TypeError('Network request failed'), /Could not open the payment page/],
  ])('explains when Checkout cannot be opened (%s)', async (error, message) => {
    jest.mocked(startCheckout).mockRejectedValue(error);
    await render(<PremiumCard />);

    await userEvent.setup().press(screen.getByRole('button', { name: 'Go premium' }));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});
