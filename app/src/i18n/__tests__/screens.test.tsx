/// <reference types="node" />
import { render, screen, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Dimensions } from 'react-native';

import { ApiError, NetworkError } from '@/api/client';
import { describeApiError } from '@/api/errors';
import { getVenue } from '@/api/venues';
import AccountScreen from '@/app/(tabs)/account';
import LoginScreen from '@/app/login';
import RegisterScreen from '@/app/register';
import WelcomeScreen from '@/app/welcome';
import { describeAuthError } from '@/features/auth/errors';
import { describeGroupError } from '@/features/groups/errors';
import { memberCount, people, voteCount } from '@/features/groups/format';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { PlanCard } from '@/features/plans/plan-card';
import { weatherText } from '@/features/plans/weather-line';
import { DefaultPreferencesEditor } from '@/features/preferences/default-preferences-editor';
import {
  defaultsToForm,
  emptyDefaults,
  formToDefaults,
  validateDefaults,
} from '@/features/preferences/defaults-form';
import { pubLegend } from '@/features/venues/__tests__/fixtures/venues';
import { LocalizationProvider } from '@/i18n';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ user: null, status: 'ready' }),
}));
jest.mock('@/api/venues', () => ({ getVenue: jest.fn() }));

function device(languageTag: string) {
  jest.mocked(getLocales).mockReturnValue([{ ...getLocales()[0], languageTag }]);
}
afterEach(() => {
  jest.restoreAllMocks();
});

it.each(['en', 'es', 'ca'])('ships localized iOS permission prompts for %s', (locale) => {
  const root = join(__dirname, '../../..');
  const { expo } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
  const prompts = (tag: string) =>
    JSON.parse(readFileSync(join(root, expo.locales[tag]), 'utf8')).ios;
  const original = prompts('en');
  const translated = prompts(locale);
  expect(Object.keys(translated).sort()).toEqual(Object.keys(original).sort());
  for (const key of [
    'NSLocationWhenInUseUsageDescription',
    'NSCalendarsUsageDescription',
    'NSCalendarsFullAccessUsageDescription',
  ]) {
    expect(translated[key]).toContain('LinkUp');
    if (locale !== 'en') expect(translated[key]).not.toBe(original[key]);
  }
});

it.each(['en', 'es', 'ca'])('keeps every JSON key unique in %s', (lang) => {
  const raw = readFileSync(join(__dirname, '../locales', lang + '.json'), 'utf8');
  // Parsing silently drops duplicate keys. Compare the number of properties before and after.
  function count(obj: Record<string, unknown>): number {
    return (
      Object.keys(obj).length +
      Object.values(obj).reduce<number>(
        (n, v) => n + (v && typeof v === 'object' ? count(v as Record<string, unknown>) : 0),
        0,
      )
    );
  }
  expect(raw.match(/^\s*"[^"]+"\s*:/gm)).toHaveLength(count(JSON.parse(raw)));
  expect(raw).not.toMatch(/@\w|%\{undefined\}/);
});

it.each([
  [
    'es-ES',
    'Cuenta',
    'Preferencias predeterminadas',
    'Iniciar sesión',
    'Introduce tu correo.',
    'Introduce tu contraseña.',
    'Únete a LinkUp',
  ],
  [
    'ca-ES',
    'Compte',
    'Preferències predeterminades',
    'Inicia la sessió',
    'Introdueix el correu.',
    'Introdueix la contrasenya.',
    'Uneix-te a LinkUp',
  ],
])(
  'keeps the language through account, sign in, validation and registration in %s',
  async (tag, account, defaults, login, email, password, joinTitle) => {
    device(tag);
    const user = userEvent.setup();
    const view = await render(<AccountScreen />, { wrapper: LocalizationProvider });
    expect(screen.getByText(account)).toBeVisible();
    expect(screen.getByText(defaults)).toBeVisible();
    expect(screen.getByRole('button', { name: login })).toBeVisible();
    await view.rerender(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: login }));
    expect(screen.getByText(email)).toBeVisible();
    expect(screen.getByText(password)).toBeVisible();
    await view.rerender(<RegisterScreen />);
    expect(screen.getByText(joinTitle)).toBeVisible();
  },
);

it('renders Catalan onboarding and defaults on a narrow phone and keeps numeric inputs and identifiers intact', async () => {
  device('ca-ES');
  jest
    .spyOn(Dimensions, 'get')
    .mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1.3 });
  const view = await render(<WelcomeScreen />, { wrapper: LocalizationProvider });
  expect(screen.getByText('La teva nit, a mida')).toBeVisible();
  expect(screen.getByLabelText('Pàgina 1 de 3')).toBeOnTheScreen();
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: 'Següent' }));
  expect(screen.getByText('Millor amb amics')).toBeVisible();
  await user.press(screen.getByRole('button', { name: 'Següent' }));
  expect(screen.getByRole('button', { name: 'Comença' })).toBeVisible();
  await view.rerender(<DefaultPreferencesEditor accessToken={null} />);
  expect(await screen.findByText('Distància màxima')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Transport públic' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Desa les preferències' })).toBeVisible();
  const form = {
    ...defaultsToForm(emptyDefaults()),
    budget: '12,50',
    maxDistanceKm: '1,5',
    activities: ['drinks' as const],
    transport: ['walking' as const],
  };
  expect(formToDefaults(form)).toMatchObject({
    budgetPerPerson: 12.5,
    maxDistanceKm: 1.5,
    activities: ['drinks'],
    transport: ['walking'],
  });
  expect(validateDefaults({ ...form, maxDistanceKm: '0' }).maxDistanceKm).toContain('0,5');
  expect(defaultsToForm(formToDefaults(form))).toMatchObject({
    budget: '12,5',
    maxDistanceKm: '1,5',
  });
});

it.each([
  [
    'es',
    'Patrocinado',
    'Se prevé lluvia',
    '2 paradas',
    'Horario',
    'Martes',
    'Cerrado',
    'Accesible en silla de ruedas',
  ],
  [
    'ca',
    'Patrocinat',
    'Es preveu pluja',
    '2 parades',
    'Horari',
    'Dimarts',
    'Tancat',
    'Accessible amb cadira de rodes',
  ],
])(
  'shows weather, sponsor disclosure, accessible stops and venue hours in %s',
  async (tag, sponsor, rain, count, hours, day, closed, accessible) => {
    device(tag);
    jest.mocked(getVenue).mockResolvedValue(pubLegend);
    const user = userEvent.setup();
    const stop = tapasPlan.items[1];
    const plan = {
      ...tapasPlan,
      weatherSummary: 'Forecast at planning · 16°C · Rain expected',
      items: [tapasPlan.items[0], { ...stop, venue: { ...stop.venue, isPromoted: true } }],
    };
    await render(<PlanCard plan={plan} />, { wrapper: LocalizationProvider });
    expect(screen.getByText(plan.title)).toBeVisible();
    expect(screen.getByText(new RegExp('16°C · ' + rain))).toBeVisible();
    expect(screen.getByText(count)).toBeVisible();
    expect(screen.getAllByText(sponsor)).toHaveLength(1);
    await user.press(
      screen.getByRole('button', { name: new RegExp('Parada 2: Pub Legend .*' + sponsor) }),
    );
    expect(await screen.findByText(hours)).toBeVisible();
    expect(screen.getByLabelText(new RegExp(day + '.*: ' + closed))).toBeVisible();
    expect(screen.getByText(accessible)).toBeVisible();
    expect(plan.weatherSummary).toBe('Forecast at planning · 16°C · Rain expected');
    expect(getVenue).toHaveBeenCalledWith('6', expect.any(AbortSignal));
  },
);

it('distinguishes stale, missing and unfamiliar forecasts and preserves negative temperatures', async () => {
  device('ca');
  await render(<LoginScreen />, { wrapper: LocalizationProvider });
  expect(weatherText(null)).toBe('Previsió del temps no disponible');
  expect(weatherText('Forecast (may be outdated) · -1°C · Snow expected')).toBe(
    'Previsió (pot estar desactualitzada) · -1°C · Es preveu neu',
  );
  expect(weatherText('Forecast at planning · Partly cloudy')).toBe(
    'Previsió en planificar · Parcialment ennuvolat',
  );
  for (const raw of ['Forecast at planning · unknown · Clear', 'Custom · Clear', 'Custom'])
    expect(weatherText(raw)).toBe(raw);
  expect(people(1)).toBe('1 persona');
  expect(people(4)).toBe('4 persones');
  expect(memberCount(2)).toBe('2 membres');
  expect(voteCount(1)).toBe('1 vot');
});

it('uses codes and status for Spanish errors without displaying arbitrary English server details', async () => {
  device('es-MX');
  await render(<LoginScreen />, { wrapper: LocalizationProvider });
  expect(describeApiError(new NetworkError('offline'))).toMatch(/Comprueba tu conexión/);
  const problem = {
    title: 'Bad data',
    detail: 'English',
    suggestion: 'Try again',
    errors: { name: ['Invalid'] },
  };
  const error = (status: number, code?: string) =>
    new ApiError(status, JSON.stringify({ ...problem, code }));
  expect(describeApiError(error(422, 'no_candidates'))).toMatch(/Ningún lugar/);
  expect(describeApiError(error(422, 'insufficient_candidates'))).toMatch(/Hay pocos lugares/);
  expect(describeApiError(error(400))).toMatch(/Revisa el formulario/);
  expect(describeAuthError(error(400), 'register')).toMatch(/Revisa el formulario/);
  expect(describeGroupError(error(409))).toMatch(/Actualiza la página/);
});
