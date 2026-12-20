import { act, within } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { it, expect, vi } from 'vitest';
import RootLayout from '../layout';
import Login from '../login/page';
import Home from '../page';
import Owners from '../for-venue-owners/page';
import Premium from '../premium/page';

const request = vi.hoisted(() => ({ language: '' }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'Accept-Language': request.language }),
  cookies: async () => new Map(),
}));
vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('next/font/google', () => ({
  Figtree: () => ({ variable: 'body' }),
  Big_Shoulders: () => ({ variable: 'display' }),
}));

it.each([
  ['en-GB', 'en', 'Log in', 'Password', 'No payment made.'],
  ['fr,es-MX;q=0.9,ca;q=0.3', 'es', 'Iniciar sesión', 'Contraseña', 'No se ha realizado el pago.'],
  ['ca-ES, en;q=0.2', 'ca', 'Inicia la sessió', 'Contrasenya', 'No s’ha fet el pagament.'],
  ['de-DE', 'en', 'Log in', 'Password', 'No payment made.'],
])(
  'keeps %s consistent through SSR, hydration and a second route',
  async (language, locale, title, password, cancel) => {
    request.language = language;
    const page = async () =>
      RootLayout({
        children: await Login({ searchParams: Promise.resolve({ next: '/plan/demo' }) }),
      });
    const frame = document.body.appendChild(document.createElement('iframe'));
    const doc = frame.contentDocument!;
    doc.open();
    doc.write('<!DOCTYPE html>' + renderToString(await page()));
    doc.close();
    const form = within(doc.body);
    expect(doc.documentElement.lang).toBe(locale);
    expect(form.getByRole('heading', { name: title })).toBeInTheDocument();
    const input = form.getByLabelText(password);
    expect(input).toHaveAttribute('type', 'password');
    const recovered = vi.fn();
    let root: Root | undefined;
    try {
      const client = await page();
      await act(() => {
        root = hydrateRoot(doc, client, { onRecoverableError: recovered });
      });
      expect(recovered).not.toHaveBeenCalled();
      expect(form.getByLabelText(password)).toBe(input);
      expect(form.getByRole('button', { name: title })).toHaveAttribute('type', 'submit');
      const next = await RootLayout({
        children: await Premium({ searchParams: Promise.resolve({ status: 'cancel' }) }),
      });
      await act(() => root?.render(next));
      expect(form.getByRole('heading', { name: cancel })).toBeInTheDocument();
      expect(doc.documentElement.lang).toBe(locale);
    } finally {
      await act(() => root?.unmount());
      frame.remove();
    }
  },
);

it.each([
  [
    'en',
    'For venue owners',
    'gives promoted venues preference',
    'never guarantees',
    'at most one',
    'Sponsored',
    'budget',
    'opening hours',
    'aren’t open yet',
  ],
  [
    'es',
    'Para propietarios de locales',
    'da preferencia a los promocionados',
    'nunca garantiza',
    'como máximo un local',
    'Patrocinado',
    'presupuesto',
    'horario de apertura',
    'aún no están abiertas',
  ],
  [
    'ca',
    'Per a propietaris de locals',
    'dona preferència als promocionats',
    'no garanteix mai',
    'com a màxim un local',
    'Patrocinat',
    'pressupost',
    'horari d’obertura',
    'encara no estan obertes',
  ],
])('links to accurate sponsorship conditions in %s', async (lang, link, ...rules) => {
  request.language = lang;
  const body = document.createElement('div');
  body.innerHTML = renderToString(await Home());
  expect(within(body).getByRole('link', { name: link })).toHaveAttribute(
    'href',
    '/for-venue-owners',
  );
  body.innerHTML = renderToString(await Owners());
  for (const rule of rules) expect(body).toHaveTextContent(rule);
  expect(body.querySelector('a[href="/#example-night"]')).toHaveAccessibleName();
  expect(body.textContent).not.toMatch(/\[missing |%\{\w+\}/);
});
