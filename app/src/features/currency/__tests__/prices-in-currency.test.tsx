import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen } from '@testing-library/react-native';
import * as Calendar from 'expo-calendar/legacy';

import { getExchangeRates } from '@/api/currency';
import { formatMoney } from '@/features/currency/currencies';
import { MoneyProvider } from '@/features/currency/money-context';
import { addPlanToCalendar } from '@/features/plans/add-to-calendar';
import { PlanCard } from '@/features/plans/plan-card';
import { planChange } from '@/features/plans/swap-stop';

import { tapasPlan } from '../../plans/__tests__/fixtures/plans';

// #315/#318: a premium user who picked a currency sees every price in it. The tapas plan costs €25.50 per person
// (€20 dinner + €5.50 drinks) and €102 for the group; at 1.0801 dollars per euro that is US$27.54, US$21.60,
// US$5.94 and US$110.17.

jest.mock('@/api/currency');
jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  requestCalendarPermissionsAsync: jest.fn(),
  getDefaultCalendarAsync: jest.fn(),
  getCalendarsAsync: jest.fn(),
  createEventAsync: jest.fn(),
}));
const mockAuth = { user: null as { isPremium: boolean; currency: string } | null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => ({ user: mockAuth.user }) }));

const rates = { base: 'EUR', date: '2026-12-11', rates: { EUR: 1, USD: 1.0801, JPY: 173.95 } };
const HOUR = 60 * 60 * 1000;

afterEach(async () => {
  jest.clearAllMocks();
  mockAuth.user = null;
  await AsyncStorage.clear();
});

const card = () =>
  render(
    <MoneyProvider>
      <PlanCard plan={tapasPlan} />
    </MoneyProvider>,
  );

describe('prices in the chosen currency', () => {
  it('the plan card shows the group total, the price per person and each stop converted', async () => {
    mockAuth.user = { isPremium: true, currency: 'USD' };
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await card();

    expect(await screen.findByText('US$110.17')).toBeOnTheScreen();
    expect(screen.getByText('US$27.54')).toBeOnTheScreen();
    expect(screen.getByText(/Estimated US\$21\.60 per person/)).toBeOnTheScreen();
    expect(screen.getByText(/Estimated US\$5\.94 per person/)).toBeOnTheScreen();
    expect(screen.queryByText(/€/)).not.toBeOnTheScreen();
  });

  it('a currency without decimals is rounded the usual way', async () => {
    mockAuth.user = { isPremium: true, currency: 'JPY' };
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await card();

    // €102 × 173.95 = ¥17,743
    expect(await screen.findByText('JP¥17,743')).toBeOnTheScreen();
  });

  it('a free account sees the same card in euros, even with a currency stored', async () => {
    mockAuth.user = { isPremium: false, currency: 'USD' };
    await card();

    expect(screen.getByText('€102.00')).toBeOnTheScreen();
    expect(screen.getByText(/Estimated €20\.00 per person/)).toBeOnTheScreen();
    expect(getExchangeRates).not.toHaveBeenCalled();
  });

  it('a swap option says what changes in the chosen currency', () => {
    const toUsd = (euros: number) => formatMoney(euros * 1.0801, 'USD');
    const cheaper = {
      ...tapasPlan,
      estimatedCostPerPerson: 20.5,
      totalDistanceKm: tapasPlan.totalDistanceKm,
    };

    expect(planChange(tapasPlan, cheaper, toUsd)).toMatch(/^Plan: US\$5\.40 less per person/);
    // Without a formatter it stays in euros, as before #317.
    expect(planChange(tapasPlan, cheaper)).toMatch(/^Plan: €5\.00 less per person/);
  });

  it('calendar events carry the converted price', async () => {
    jest
      .mocked(Calendar.requestCalendarPermissionsAsync)
      .mockResolvedValue({ status: 'granted' } as Calendar.PermissionResponse);
    // Either platform's calendar lookup finds one.
    jest
      .mocked(Calendar.getDefaultCalendarAsync)
      .mockResolvedValue({ id: 'c1' } as Calendar.Calendar);
    jest
      .mocked(Calendar.getCalendarsAsync)
      .mockResolvedValue([
        { id: 'c1', allowsModifications: true, isPrimary: true } as Calendar.Calendar,
      ]);
    jest.mocked(Calendar.createEventAsync).mockResolvedValue('event-id');

    await addPlanToCalendar(tapasPlan, (euros) => formatMoney(euros * 1.0801, 'USD'));

    const notes = jest
      .mocked(Calendar.createEventAsync)
      .mock.calls.map(([, event]) => event?.notes);
    expect(notes[0]).toContain('About US$21.60 per person');
    expect(notes[1]).toContain('About US$5.94 per person');
  });
});

describe('keeping the rates up to date', () => {
  it('asks again once the rates on the phone are more than 12 hours old', async () => {
    mockAuth.user = { isPremium: true, currency: 'USD' };
    await AsyncStorage.setItem(
      'linkup.exchangeRates',
      JSON.stringify({
        rates: { ...rates, date: '2026-12-01', rates: { EUR: 1, USD: 1.05 } },
        fetchedAt: Date.now() - 13 * HOUR,
      }),
    );
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await card();

    // The old rate first, then today's.
    expect(await screen.findByText('US$110.17')).toBeOnTheScreen();
    expect(getExchangeRates).toHaveBeenCalledTimes(1);
  });

  it('keeps the rates on the phone when the server cannot be reached', async () => {
    mockAuth.user = { isPremium: true, currency: 'USD' };
    await AsyncStorage.setItem(
      'linkup.exchangeRates',
      JSON.stringify({
        rates: { ...rates, rates: { EUR: 1, USD: 1.05 } },
        fetchedAt: Date.now() - 13 * HOUR,
      }),
    );
    jest.mocked(getExchangeRates).mockRejectedValue(new Error('offline'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await card();

    // 102 × 1.05 = 107.10
    expect(await screen.findByText('US$107.10')).toBeOnTheScreen();
  });

  it('asks for the rates of a newly chosen currency missing from the phone', async () => {
    mockAuth.user = { isPremium: true, currency: 'JPY' };
    await AsyncStorage.setItem(
      'linkup.exchangeRates',
      JSON.stringify({
        rates: { ...rates, rates: { EUR: 1, USD: 1.0801 } },
        fetchedAt: Date.now(),
      }),
    );
    jest.mocked(getExchangeRates).mockResolvedValue(rates);
    await card();

    expect(await screen.findByText('JP¥17,743')).toBeOnTheScreen();
    expect(getExchangeRates).toHaveBeenCalledTimes(1);
  });
});
