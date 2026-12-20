import { render, screen, fireEvent, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/client';
import { samplePlan } from '@/lib/__tests__/sample-plan';
import { getSharedPlan, savePlan, hasSavedPlan } from '@/lib/api';
import { getSession } from '@/lib/session';
import Home, { generateMetadata as homeMetadata } from '../page';
import Owners, { generateMetadata as ownersMetadata } from '../for-venue-owners/page';
import Login, { generateMetadata as loginMetadata } from '../login/page';
import Premium from '../premium/page';
import Shared, { generateMetadata } from '../plan/[token]/page';
import PlanError from '../plan/[token]/error';
import MissingPlan from '../plan/[token]/not-found';
import Missing from '../not-found';
import { GET } from '../plan/[token]/calendar/route';
import { saveSharedPlan } from '../actions/plans';
import { login } from '../actions/auth';

const request = vi.hoisted(() => ({ language: '' }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'Accept-Language': request.language }),
}));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getSession: vi.fn(),
}));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  getSharedPlan: vi.fn(),
  savePlan: vi.fn(),
  hasSavedPlan: vi.fn(),
}));
const params = Promise.resolve({ token: 'abc' });
const plan = {
  ...samplePlan,
  weatherSummary: 'Forecast at planning · 16°C · Partly cloudy',
  items: samplePlan.items.map((item, index) => ({
    ...item,
    venue: { ...item.venue, isPromoted: index === 0 },
  })),
};
beforeEach(() => {
  request.language = 'es-MX';
  vi.mocked(getSession).mockResolvedValue(null);
  vi.mocked(getSharedPlan).mockResolvedValue(plan);
});

it.each([
  {
    locale: 'es',
    home: 'Toda la noche organizada.',
    owners: 'Para propietarios de locales',
    heading: 'Forma parte de su noche.',
    cta: 'Ver un plan de ejemplo',
    limit: 'como máximo un local promocionado',
    guarantee: 'nunca garantiza',
    signIn: 'Iniciar sesión',
    email: 'Correo electrónico',
    required: 'Introduce tu correo electrónico y contraseña.',
    premium: 'Ya tienes Premium.',
    sponsor: 'Patrocinado',
    weather: 'Parcialmente nuboso',
    calendar: 'Añadir al calendario',
    dinner: 'Cena',
    save: 'Inicia sesión para guardar este plan',
    gone: 'Este plan no se comparte.',
    retry: 'Volver a intentarlo',
    missing: 'Esta página no existe.',
  },
  {
    locale: 'ca',
    home: 'Tota la nit planificada.',
    owners: 'Per a propietaris de locals',
    heading: 'Forma part de la seva nit.',
    cta: 'Veure un pla d’exemple',
    limit: 'com a màxim un local promocionat',
    guarantee: 'no garanteix mai',
    signIn: 'Inicia la sessió',
    email: 'Correu electrònic',
    required: 'Introdueix el correu electrònic i la contrasenya.',
    premium: 'Ja tens Premium.',
    sponsor: 'Patrocinat',
    weather: 'Parcialment ennuvolat',
    calendar: 'Afegeix al calendari',
    dinner: 'Sopar',
    save: 'Inicia la sessió per desar aquest pla',
    gone: 'Aquest pla no es comparteix.',
    retry: 'Torna-ho a provar',
    missing: 'Aquesta pàgina no existeix.',
  },
] as const)('uses $locale across direct pages, navigation and client controls', async (c) => {
  request.language = c.locale + '-ES,en;q=0.7';
  expect((await homeMetadata()).openGraph.images[0].alt).toContain(
    c.locale === 'es' ? 'Una noche' : 'Una nit',
  );
  const view = render(await Home(), {
    wrapper: ({ children }) => <LocaleProvider value={c.locale}>{children}</LocaleProvider>,
  });
  expect(screen.getByRole('heading', { name: c.home })).toBeVisible();
  expect(screen.getByRole('link', { name: c.owners })).toHaveAttribute('href', '/for-venue-owners');
  view.rerender(await Owners());
  expect(screen.getByRole('heading', { name: c.heading })).toBeVisible();
  expect(screen.getByText(c.limit, { exact: false })).toHaveTextContent(c.sponsor);
  expect(screen.getByText(c.guarantee, { exact: false })).toBeVisible();
  expect(screen.getByRole('link', { name: c.cta })).toHaveAttribute('href', '/#example-night');
  expect((await ownersMetadata()).description).toContain('Lleida');
  view.rerender(await Login({ searchParams: Promise.resolve({ next: '/plan/abc' }) }));
  expect((await loginMetadata()).title).toBe(c.signIn);
  expect(screen.getByLabelText(c.email)).toHaveAttribute('name', 'email');
  fireEvent.click(screen.getByRole('button', { name: c.signIn }));
  expect(await screen.findByText(c.required)).toBeVisible();
  view.rerender(await Premium({ searchParams: Promise.resolve({ status: 'paid' }) }));
  expect(screen.getByRole('heading', { name: c.premium })).toBeVisible();
  view.rerender(await Shared({ params }));
  expect(screen.getAllByText(c.sponsor)).toHaveLength(1);
  const first = within(screen.getAllByRole('article')[0]);
  expect(first.getByText(c.sponsor)).toBeVisible();
  expect(first.getByText(c.dinner + ',', { exact: false })).toBeVisible();
  expect(screen.getByText(c.weather, { exact: false })).toHaveTextContent('16°C');
  expect(screen.getByRole('link', { name: c.save })).toHaveAttribute(
    'href',
    '/login?next=%2Fplan%2Fabc',
  );
  expect(screen.getByRole('link', { name: c.calendar })).toHaveAttribute(
    'href',
    '/plan/abc/calendar',
  );
  expect((await generateMetadata({ params })).title).toBe(plan.title);
  const calendar = await GET(new Request('https://example.org/plan/abc/calendar'), { params });
  const ics = await calendar.text();
  expect(ics).toContain('DESCRIPTION:' + c.dinner);
  expect(ics).toContain('DTSTART:20261106T193000Z');
  view.rerender(<PlanError error={new Error()} reset={vi.fn()} />);
  expect(screen.getByRole('button', { name: c.retry })).toBeVisible();
  view.rerender(<MissingPlan />);
  expect(screen.getByRole('heading', { name: c.gone })).toBeVisible();
  view.rerender(<Missing />);
  expect(screen.getByRole('heading', { name: c.missing })).toBeVisible();
});

it('preserves the original saved payload and localizes the account and limit error', async () => {
  vi.mocked(getSession).mockResolvedValue({ accessToken: 'token', displayName: 'Marta' });
  vi.mocked(hasSavedPlan).mockResolvedValue(false);
  vi.mocked(savePlan).mockResolvedValue('limit');
  render(<LocaleProvider value="es">{await Shared({ params })}</LocaleProvider>);
  expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Guardar en Mis planes' })).toBeVisible();
  expect((await saveSharedPlan('abc')).error).toContain('límite de planes');
  expect(savePlan).toHaveBeenCalledWith('token', plan);
});
it('uses the HTTP status for authentication errors and preserves form data', async () => {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('English detail', { status: 401 }));
  const form = new FormData();
  form.set('email', 'test@example.org');
  form.set('password', 'example');
  try {
    expect(await login({}, form)).toEqual({
      email: 'test@example.org',
      error: 'El correo electrónico y la contraseña no coinciden con ninguna cuenta de LinkUp.',
    });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      email: 'test@example.org',
      password: 'example',
    });
  } finally {
    fetch.mockRestore();
  }
});
