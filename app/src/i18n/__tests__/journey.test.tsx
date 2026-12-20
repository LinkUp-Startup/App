import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { router, useLocalSearchParams } from 'expo-router';
import { apiRequest, ApiError, NetworkError } from '@/api/client';
import { describeApiError } from '@/api/errors';
import Account from '@/app/(tabs)/account';
import Planner from '@/app/(tabs)/index';
import Defaults from '@/app/default-preferences';
import Results from '@/app/plans';
import { describeAuthError } from '@/features/auth/errors';
import { emptyAuthForm, validateLogin, toLoginRequest } from '@/features/auth/form';
import { likedPercent } from '@/features/groups/group-rating';
import { people } from '@/features/groups/format';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { formatTimeRange, formatDistance, formatEuros } from '@/features/plans/format';
import { MinGeneratingMs } from '@/features/plans/use-generate-plans';
import { defaultForm, validate } from '@/features/preferences/form';
import {
  defaultsToForm,
  emptyDefaults,
  validateDefaults,
} from '@/features/preferences/defaults-form';
import { LocalizationProvider, translate } from '@/i18n';
import en from '@/i18n/locales/en.json';
import es from '@/i18n/locales/es.json';
import ca from '@/i18n/locales/ca.json';
import { loadGuestPreferences, saveGuestPreferences } from '@/storage/guest-preferences';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useLocalSearchParams: jest.fn(),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ user: null, status: 'ready', accessToken: null }),
}));
jest.mock('@/components/api-status', () => ({ ApiStatus: () => null }));
jest.mock('expo-location', () => ({ reverseGeocodeAsync: jest.fn().mockResolvedValue([]) }));
jest.mock('@/api/client', () => ({
  ...jest.requireActual<typeof import('@/api/client')>('@/api/client'),
  apiRequest: jest.fn(),
}));
jest.mock('@/storage/guest-preferences', () => ({
  loadGuestPreferences: jest.fn(),
  saveGuestPreferences: jest.fn(),
}));

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 10, 6, 12) });
  jest.mocked(loadGuestPreferences).mockResolvedValue(emptyDefaults());
});
afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

const languages = [
  {
    tag: 'es-MX',
    bundle: es,
    amount: '12,5',
    zero: '0 personas',
    price: '12,50',
    distance: '1,5 km',
  },
  {
    tag: 'ca-ES',
    bundle: ca,
    amount: '12,5',
    zero: '0 persones',
    price: '12,50',
    distance: '1,5 km',
  },
  {
    tag: 'fr-FR',
    bundle: en,
    amount: '12.5',
    zero: '0 people',
    price: '12.50',
    distance: '1.5 km',
  },
];

it.each(languages)(
  'carries $tag through guest preferences, generation, retry and results',
  async ({ tag, bundle: b, amount }) => {
    jest.mocked(getLocales).mockReturnValue([{ ...getLocales()[0], languageTag: tag }]);
    const user = userEvent.setup();
    const view = await render(<Account />, { wrapper: LocalizationProvider });
    await user.press(screen.getByText(b.account.defaults));
    expect(router.push).toHaveBeenCalledWith('/default-preferences');
    await view.rerender(<Defaults />);
    await fireEvent.changeText(await screen.findByLabelText(b.defaults.budgetLabel), amount);
    await user.press(screen.getByRole('checkbox', { name: b.activity.drinks }));
    const save = jest.mocked(saveGuestPreferences);
    save.mockRejectedValueOnce(new Error('storage unavailable')).mockResolvedValueOnce(undefined);
    await user.press(screen.getByRole('button', { name: b.defaults.save }));
    expect(await screen.findByText(b.defaults.failed)).toBeVisible();
    await user.press(screen.getByRole('button', { name: b.defaults.save }));
    expect(await screen.findByText(b.defaults.local)).toBeVisible();
    const saved = save.mock.calls[1][0];
    expect(saved).toMatchObject({ budgetPerPerson: 12.5, activities: ['drinks'] });
    jest.mocked(loadGuestPreferences).mockResolvedValue(saved);
    await view.rerender(<Planner />);
    expect(await screen.findByText(b.planner.title)).toBeVisible();
    expect(screen.getByLabelText(b.planner.budget)).toHaveDisplayValue(amount);
    expect(screen.getByRole('checkbox', { name: b.activity.drinks })).toBeChecked();
    await user.press(screen.getByRole('button', { name: b.planner.generate }));
    const href = jest.mocked(router.push).mock.calls.at(-1)?.[0];
    expect(href).toMatchObject({ pathname: '/plans' });
    const preferences = String(typeof href === 'object' && href.params?.preferences);
    jest.mocked(useLocalSearchParams).mockReturnValue({ preferences });
    const request = jest.mocked(apiRequest);
    const plan = {
      ...tapasPlan,
      weatherSummary: 'Forecast at planning · 16°C · Rain expected',
      items: tapasPlan.items.map((item, index) => ({
        ...item,
        venue: { ...item.venue, isPromoted: index === 1 },
      })),
    };
    request
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce({ plans: [plan] });
    await view.rerender(<Results />);
    expect(await screen.findByText(b.errors.network)).toBeVisible();
    expect(request).toHaveBeenCalledWith(
      '/api/plans/generate',
      expect.objectContaining({
        method: 'POST',
        body: {
          preferences: {
            budgetPerPerson: 12.5,
            groupSize: 2,
            maxDistanceKm: 3,
            activities: ['drinks'],
            transport: ['walking'],
            startTime: new Date(2026, 10, 6, 20).toISOString(),
            endTime: new Date(2026, 10, 7, 0).toISOString(),
          },
        },
      }),
    );
    await user.press(screen.getByRole('button', { name: b.common.retry }));
    expect(screen.getByText(b.generating.title)).toBeVisible();
    await act(() => jest.advanceTimersByTime(MinGeneratingMs));
    expect(await screen.findByText(plan.title)).toBeVisible();
    expect(screen.getAllByText(b.venue.sponsored)).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: new RegExp('Pub Legend.*' + b.venue.sponsored) }),
    ).toBeVisible();
    expect(screen.getByText(b.weather.atPlanning + ' · 16°C · ' + b.weather.rain)).toBeVisible();
    expect(plan.items[1].venue.id).toBe('6');
    expect(plan.weatherSummary).toBe('Forecast at planning · 16°C · Rain expected');
  },
);

it.each(languages)(
  'validates localized forms and maps failures for $tag',
  async ({ tag, bundle: b, zero, price, distance }) => {
    jest.mocked(getLocales).mockReturnValue([{ ...getLocales()[0], languageTag: tag }]);
    await render(<Account />, { wrapper: LocalizationProvider });
    const form = {
      ...defaultForm(),
      budget: '12.345',
      groupSize: 0,
      maxDistanceKm: 31,
      transport: [],
      activities: [],
    };
    expect(validate(form)).toMatchObject({
      budget: b.validation.amount,
      activities: b.validation.activities,
      transport: b.validation.transport,
      groupSize: b.validation.groupSize.replace('%{min}', '1').replace('%{max}', '20'),
      maxDistanceKm: b.validation.distance
        .replace('%{min}', b === en ? '0.5' : '0,5')
        .replace('%{max}', '30'),
    });
    expect(validate({ ...form, budget: '' }).budget).toBe(b.validation.required);
    expect(
      validateDefaults({
        ...defaultsToForm(emptyDefaults()),
        transport: ['walking', 'walking'],
        activities: ['club', 'club'],
      }),
    ).toMatchObject({
      activities: b.validation.activityOptions,
      transport: b.validation.transportOptions,
    });
    const unsupported = {
      ...defaultsToForm(emptyDefaults()),
      transport: ['teleport'],
      activities: ['unknown'],
    };
    expect(validateDefaults(unsupported as ReturnType<typeof defaultsToForm>)).toMatchObject({
      activities: b.validation.activityOptions,
      transport: b.validation.transportOptions,
    });
    expect(validateLogin({ ...emptyAuthForm, email: 'wrong' })).toEqual({
      email: b.auth.emailInvalid,
      password: b.auth.passwordRequired,
    });
    expect(
      toLoginRequest({ ...emptyAuthForm, email: ' user@example.org ', password: ' Éxample! ' }),
    ).toEqual({ email: 'user@example.org', password: ' Éxample! ' });
    expect(describeAuthError(new ApiError(401, 'private'), 'login')).toBe(b.auth.wrong);
    expect(describeApiError(new ApiError(503, 'private'))).toBe(b.errors.server);
    expect(describeApiError(new Error('private'))).toBe(b.errors.unexpected);
    if (b !== en)
      for (const [code, message] of [
        ['no_candidates', b.errors.noCandidates],
        ['insufficient_candidates', b.errors.insufficient],
      ]) {
        expect(
          describeApiError(
            new ApiError(422, JSON.stringify({ code, detail: 'English', suggestion: 'English' })),
          ),
        ).toBe(message);
      }
    const locale = b === en ? 'en-GB' : tag.split('-')[0];
    expect(likedPercent(0.75)).toBe(
      new Intl.NumberFormat(locale, { style: 'percent' }).format(0.75),
    );
    expect(
      formatTimeRange(
        new Date(2026, 10, 6, 23, 30).toISOString(),
        new Date(2026, 10, 7, 1, 15).toISOString(),
      ),
    ).toBe('23:30-01:15');
    expect(translate('venue.sponsoredName')).toContain('[missing "%{name}" value]');
    expect(people(0)).toBe(zero);
    expect(formatDistance(1.5)).toBe(distance);
    expect(formatEuros(12.5)).toContain(price);
    expect(formatEuros(0)).toMatch(/€0\.00|0,00\s€/);
    expect(translate('venue.sponsoredName', { name: 'L’Àngel & Cía' })).toBe(
      'L’Àngel & Cía (' + b.venue.sponsored + ')',
    );
  },
);
