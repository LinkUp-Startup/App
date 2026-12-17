import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { getExchangeRates } from '@/api/currency';
import { currencyLabel, formatMoney, formatRateDay } from '@/features/currency/currencies';
import { MoneyProvider, useMoney } from '@/features/currency/money-context';

jest.mock('@/api/currency');
const mockAuth = { user: null as { isPremium: boolean; currency: string } | null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => ({ user: mockAuth.user }) }));

const rates = {
  base: 'EUR',
  date: '2026-12-04',
  rates: { EUR: 1, USD: 1.0801, JPY: 173.95, GBP: 0.83413 },
};

afterEach(async () => {
  jest.clearAllMocks();
  mockAuth.user = null;
  await AsyncStorage.clear();
});

function Price({ euros }: { euros: number | null }) {
  const { format, currency, ratesDate } = useMoney();
  return <Text>{`${format(euros)} | ${currency} | ${ratesDate ?? '-'}`}</Text>;
}

const show = (euros: number | null) =>
  render(
    <MoneyProvider>
      <Price euros={euros} />
    </MoneyProvider>,
  );

describe('formatMoney', () => {
  it('uses each currency’s symbol and decimals', () => {
    expect(formatMoney(27.4, 'EUR')).toBe('€27.40');
    expect(formatMoney(29.59, 'USD')).toBe('US$29.59');
    expect(formatMoney(4766.2, 'JPY')).toBe('JP¥4,766');
  });

  it('names currencies and the day a rate was published', () => {
    expect(currencyLabel('GBP')).toBe('British pound (GBP)');
    expect(currencyLabel('XYZ')).toBe('XYZ');
    expect(formatRateDay('2026-12-04')).toBe('4 Dec');
  });
});

describe('MoneyProvider', () => {
  it('shows euros to guests and free accounts, without asking for rates', async () => {
    mockAuth.user = { isPremium: false, currency: 'USD' };
    await show(25.5);

    expect(screen.getByText('€25.50 | EUR | -')).toBeOnTheScreen();
    expect(getExchangeRates).not.toHaveBeenCalled();
  });

  it('converts for a premium account that picked another currency', async () => {
    mockAuth.user = { isPremium: true, currency: 'USD' };
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await show(25.5);

    // 25.50 × 1.0801 = 27.54
    expect(await screen.findByText('US$27.54 | USD | 2026-12-04')).toBeOnTheScreen();
  });

  it('keeps "price unknown" for a missing price', async () => {
    mockAuth.user = { isPremium: true, currency: 'USD' };
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await show(null);

    expect(await screen.findByText('price unknown | USD | 2026-12-04')).toBeOnTheScreen();
  });

  it('shows euros when the rate is unknown', async () => {
    mockAuth.user = { isPremium: true, currency: 'USD' };
    jest.mocked(getExchangeRates).mockResolvedValue({ base: 'EUR', date: null, rates: { EUR: 1 } });
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await show(10);

    expect(await screen.findByText('€10.00 | EUR | -')).toBeOnTheScreen();
  });

  it('uses the rates kept on the phone when offline', async () => {
    mockAuth.user = { isPremium: true, currency: 'GBP' };
    await AsyncStorage.setItem(
      'linkup.exchangeRates',
      JSON.stringify({ rates, fetchedAt: Date.now() - 60 * 60 * 1000 }),
    );
    await show(10);

    expect(await screen.findByText('£8.34 | GBP | 2026-12-04')).toBeOnTheScreen();
    // Recent enough: no new request.
    expect(getExchangeRates).not.toHaveBeenCalled();
  });
});
