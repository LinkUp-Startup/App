import { act, render, renderHook, screen, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { AppState, type AppStateStatus } from 'react-native';

import PreferencesScreen from '@/app/(tabs)/index';
import { MoneyProvider, useMoney } from '@/features/currency/money-context';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { formatNightDate } from '@/features/plans/format';
import { SummaryStrip } from '@/features/plans/plan-card';
import { LocalizationProvider, useI18n } from '@/i18n';
import ca from '@/i18n/locales/ca.json';
import en from '@/i18n/locales/en.json';
import es from '@/i18n/locales/es.json';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ status: 'ready', user: null, accessToken: null }),
}));
jest.mock('@/components/api-status', () => ({ ApiStatus: () => null }));
jest.mock('expo-location', () => ({ reverseGeocodeAsync: jest.fn().mockResolvedValue([]) }));

function device(...tags: unknown[]) {
  jest
    .mocked(getLocales)
    .mockReturnValue(tags.map((languageTag) => ({ languageTag })) as ReturnType<typeof getLocales>);
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each([
  ['en', 'en', 'Account'],
  ['en-US', 'en', 'Account'],
  ['en-GB', 'en', 'Account'],
  ['es', 'es', 'Cuenta'],
  ['es-ES', 'es', 'Cuenta'],
  ['es-MX', 'es', 'Cuenta'],
  ['ca', 'ca', 'Compte'],
  ['ca-ES', 'ca', 'Compte'],
  ['CA_es', 'ca', 'Compte'],
  ['ca-ES-valencia', 'ca', 'Compte'],
  ['fr-FR', 'en', 'Account'],
  ['es-1', 'en', 'Account'],
  ['ca-ES-ES', 'en', 'Account'],
  ['es--MX', 'en', 'Account'],
  ['', 'en', 'Account'],
  [42, 'en', 'Account'],
  [undefined, 'en', 'Account'],
])('uses the primary phone language for %p', async (tag, language, account) => {
  device(tag, 'es');
  const { result } = await renderHook(useI18n, { wrapper: LocalizationProvider });
  expect(result.current.locale).toBe(language);
  expect(result.current.t('navigation.account')).toBe(account);
});

it('still uses regional tags on mobile runtimes without Intl.getCanonicalLocales', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'getCanonicalLocales')!;
  try {
    Object.defineProperty(Intl, 'getCanonicalLocales', { value: undefined });
    device('ca-ES');
    const { result } = await renderHook(useI18n, { wrapper: LocalizationProvider });
    expect(result.current.t('navigation.account')).toBe('Compte');
  } finally {
    Object.defineProperty(Intl, 'getCanonicalLocales', descriptor);
  }
});

it('starts in English without locales or a functioning native locale reader', async () => {
  device();
  const first = await renderHook(useI18n, { wrapper: LocalizationProvider });
  expect(first.result.current.t('planner.generate')).toBe('Generate plans');
  jest.mocked(getLocales).mockImplementationOnce(() => {
    throw new Error('Unavailable');
  });
  const second = await renderHook(useI18n, { wrapper: LocalizationProvider });
  expect(second.result.current.t('planner.generate')).toBe('Generate plans');
});

it('falls back to English for a missing key and keeps unknown keys visible', async () => {
  device('ca');
  const { result } = await renderHook(useI18n, { wrapper: LocalizationProvider });
  result.current.store({ en: { example: 'Hello %{name}' } });
  expect(result.current.t('example', { name: 'Joan' })).toBe('Hello Joan');
  expect(result.current.t('unknown.key')).toContain('unknown.key');
});

it('ships the same keys and interpolation parameters in each bundle', () => {
  function shape(bundle: Record<string, unknown>): unknown {
    expect(Object.keys(bundle).length).toBeGreaterThan(0);
    if ('one' in bundle || 'other' in bundle) {
      expect(bundle).toMatchObject({ one: expect.any(String), other: expect.any(String) });
    }
    return Object.fromEntries(
      Object.entries(bundle).map(([key, value]) => {
        if (typeof value === 'string') {
          expect(value.trim()).not.toBe('');
          return [key, value.match(/%\{\w+\}/g)?.sort() ?? []];
        }
        expect(value).toBeInstanceOf(Object);
        expect(Array.isArray(value)).toBe(false);
        return [key, shape(value as Record<string, unknown>)];
      }),
    );
  }
  expect(shape(ca)).toEqual(shape(en));
  expect(shape(es)).toEqual(shape(en));
});

it('refreshes on resume and re-renders plural forms and distances without changing the plan', async () => {
  device('es-MX');
  let change!: (state: AppStateStatus) => void;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    change = listener as typeof change;
    return { remove };
  });
  const plan = { ...tapasPlan, totalDistanceKm: 1.5 };
  const view = await render(
    <LocalizationProvider>
      <SummaryStrip plan={plan} />
    </LocalizationProvider>,
  );
  expect(screen.getByText('2 paradas')).toBeVisible();
  expect(screen.getByText('3,3 horas')).toBeVisible();
  expect(screen.getByText('1,5 km en total')).toBeVisible();
  device('ca-ES');
  await act(() => change('background'));
  expect(getLocales).toHaveBeenCalledTimes(1);
  await act(() => change('active'));
  expect(screen.getByText('2 parades')).toBeVisible();
  expect(screen.getByText('3,3 hores')).toBeVisible();
  await view.rerender(
    <LocalizationProvider>
      <SummaryStrip plan={{ ...plan, items: [plan.items[0]] }} />
    </LocalizationProvider>,
  );
  expect(screen.getByText('1 parada')).toBeVisible();
  expect(getLocales).toHaveBeenCalledTimes(2);
  await act(() => change('active'));
  expect(screen.getByText('1 parada')).toBeVisible();
  device('de-DE');
  await act(() => change('active'));
  expect(screen.getByText('1 stop')).toBeVisible();
  expect(plan.totalDistanceKm).toBe(1.5);
  await view.unmount();
  expect(remove).toHaveBeenCalled();
});

it.each([
  ['es', 'precio desconocido'],
  ['ca', 'preu desconegut'],
])('formats dates and euros for %s without converting currencies', async (tag, unknown) => {
  device(tag);
  const { result } = await renderHook(() => ({ money: useMoney(), locale: useI18n().locale }), {
    wrapper: ({ children }) => (
      <LocalizationProvider>
        <MoneyProvider>{children}</MoneyProvider>
      </LocalizationProvider>
    ),
  });
  const { money, locale } = result.current;
  expect(money.currency).toBe('EUR');
  expect(money.format(12.5)).toMatch(/^12,50\s€$/);
  expect(money.format(null)).toBe(unknown);
  const date = '2026-10-30T12:00:00Z';
  expect(formatNightDate(date, locale)).toBe(
    new Intl.DateTimeFormat(tag, { weekday: 'short', day: 'numeric', month: 'short' }).format(
      new Date(date),
    ),
  );
});

it('submits the original activity identifier from the Spanish Plan tab', async () => {
  device('es-ES');
  const user = userEvent.setup();
  await render(
    <LocalizationProvider>
      <PreferencesScreen />
    </LocalizationProvider>,
  );
  expect(screen.getByText('Planifica tu noche')).toBeVisible();
  await user.press(screen.getByRole('button', { name: 'Generar planes' }));
  expect(screen.getByText('Elige al menos una actividad.')).toBeVisible();
  expect(router.push).not.toHaveBeenCalled();
  await user.press(screen.getByRole('checkbox', { name: 'Copas' }));
  await user.press(screen.getByRole('button', { name: 'Generar planes' }));
  const [href] = jest.mocked(router.push).mock.calls[0];
  expect(href).toMatchObject({ pathname: '/plans' });
  const preferences = typeof href === 'object' && href.params?.preferences;
  expect(JSON.parse(String(preferences)).activities).toEqual(['drinks']);
});
