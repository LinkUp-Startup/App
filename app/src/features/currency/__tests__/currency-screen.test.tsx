import { render, screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ApiError } from '@/api/client';
import { getExchangeRates, setCurrency } from '@/api/currency';
import CurrencyScreen from '@/app/currency';

jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('@/api/currency');
const mockRefreshUser = jest.fn().mockResolvedValue(undefined);
const mockAuth = {
  user: null as { isPremium: boolean; currency: string } | null,
  accessToken: null as string | null,
};
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({
    user: mockAuth.user,
    accessToken: mockAuth.accessToken,
    refreshUser: mockRefreshUser,
  }),
}));

const rates = {
  base: 'EUR',
  date: '2026-12-04',
  rates: { EUR: 1, USD: 1.0801, GBP: 0.83413, JPY: 173.95 },
};

afterEach(() => {
  jest.clearAllMocks();
  mockAuth.user = null;
  mockAuth.accessToken = null;
});

function signIn(isPremium: boolean, currency = 'EUR') {
  mockAuth.user = { isPremium, currency };
  mockAuth.accessToken = 'token-1';
}

describe('CurrencyScreen', () => {
  it('is marked premium for a free account, with a way to premium', async () => {
    signIn(false);
    const user = userEvent.setup();
    await render(<CurrencyScreen />);

    expect(screen.getByText('Premium')).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
    expect(getExchangeRates).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Go premium' }));
    expect(router.navigate).toHaveBeenCalledWith('/account');
  });

  it('asks a guest to log in first', async () => {
    const user = userEvent.setup();
    await render(<CurrencyScreen />);

    await user.press(screen.getByRole('button', { name: 'Log in to go premium' }));
    expect(router.navigate).toHaveBeenCalledWith('/login');
  });

  it('lists the currencies with a rate, euros first, the current one checked', async () => {
    signIn(true, 'GBP');
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await render(<CurrencyScreen />);

    const options = await screen.findAllByRole('radio');
    expect(options.map((option) => option.props.accessibilityLabel)).toEqual([
      'Euro (EUR)',
      'British pound (GBP), €10 equals £8.34',
      'Japanese yen (JPY), €10 equals JP¥1,740',
      'US dollar (USD), €10 equals US$10.80',
    ]);
    expect(screen.getByRole('radio', { name: /^British pound \(GBP\)/ })).toBeChecked();
    expect(screen.getByText('€10 = US$10.80')).toBeOnTheScreen();
  });

  it('saves the choice to the account', async () => {
    signIn(true);
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    jest.mocked(setCurrency).mockResolvedValue({} as never);
    const user = userEvent.setup();
    await render(<CurrencyScreen />);

    await user.press(await screen.findByRole('radio', { name: /^US dollar \(USD\)/ }));

    expect(setCurrency).toHaveBeenCalledWith('token-1', 'USD');
    expect(mockRefreshUser).toHaveBeenCalled();
  });

  it('explains when premium ended before the choice was saved', async () => {
    signIn(true);
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    jest
      .mocked(setCurrency)
      .mockRejectedValue(new ApiError(403, JSON.stringify({ code: 'premium_required' })));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    await render(<CurrencyScreen />);

    await user.press(await screen.findByRole('radio', { name: /^Japanese yen \(JPY\)/ }));

    expect(await screen.findByText(/Your premium has ended/)).toBeOnTheScreen();
  });
});
